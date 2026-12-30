import { z } from "zod";
import { Source } from "../../shared/tasks";
import { equal, hex, hash } from "./security";
import { ensureSource, sources, snapshot, upsert } from "./task-store";
import { TaskError } from "./github";
import type { Env } from "./types";

export async function taskWebhook(req: Request, env: Env) {
  if (!env.GITHUB_WEBHOOK_SECRET) throw new TaskError(404, "Webhook disabled");
  if (Number(req.headers.get("content-length")) > 2_000_000)
    throw new TaskError(413, "Payload too large");
  const raw = await req.arrayBuffer();
  if (raw.byteLength > 2_000_000) throw new TaskError(413, "Payload too large");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.GITHUB_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = "sha256=" + hex(await crypto.subtle.sign("HMAC", key, raw));
  if (!(await equal(signature, req.headers.get("x-hub-signature-256") ?? "")))
    throw new TaskError(401, "Invalid GitHub signature");
  if (req.headers.get("x-github-event") !== "issues") return { ignored: true };
  const text = new TextDecoder().decode(raw);
  let data;
  try { data = JSON.parse(text); } catch { throw new TaskError(400, "Invalid JSON"); }
  const event = z.object({
    repository: z.object({ full_name: Source }), action: z.string(), issue: z.unknown(),
  }).parse(data);
  const source = event.repository.full_name;
  if (!sources(env).includes(source)) return { ignored: true };
  const task = snapshot(source, event.issue);
  // Hash the signed body. Delivery headers alone are not authenticated.
  const id = await hash(text);
  if (await env.DB.prepare("SELECT 1 FROM task_deliveries WHERE id=?").bind(id).first())
    return { duplicate: true };
  await ensureSource(env, source);
  const changes = ["deleted", "transferred"].includes(event.action) ? [
    env.DB.prepare(`INSERT INTO task_tombstones(source,id,updated_at) VALUES(?,?,?)
      ON CONFLICT(source,id) DO UPDATE SET updated_at=max(updated_at,excluded.updated_at)`)
      .bind(source, task.id, task.updatedAt),
    env.DB.prepare("DELETE FROM tasks WHERE id=? AND source=? AND updated_at<=?")
      .bind(task.id, source, task.updatedAt),
  ] : [upsert(env, task)];
  await env.DB.batch([
    ...changes,
    env.DB.prepare("INSERT OR IGNORE INTO task_deliveries VALUES(?,?)").bind(id, Date.now()),
  ]);
  return { accepted: true };
}
