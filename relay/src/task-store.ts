import { z } from "zod";
import { Sources, Task, workflow } from "../../shared/tasks";
import { github, TaskError } from "./github";
import type { Env } from "./types";

export function sources(env: Env) {
  return Sources.parse(JSON.parse(env.TASK_SOURCES || "[]"));
}

const Issue = z.object({
  id: z.number().int().positive(), number: z.number().int().positive(),
  title: z.string(), body: z.string().nullable(), state: z.enum(["open", "closed"]),
  labels: z.array(z.object({ name: z.string() })), updated_at: z.iso.datetime(),
  pull_request: z.unknown().optional(),
});

export function snapshot(source: string, data: unknown) {
  const issue = Issue.parse(data);
  if (issue.pull_request) throw new TaskError(400, "Expected an issue");
  const labels = issue.labels.map(l => l.name);
  return Task.omit({ revision: true }).parse({
    id: String(issue.id), number: issue.number, source,
    title: issue.title, body: issue.body ?? "", closed: issue.state === "closed",
    labels, ...workflow(labels), updatedAt: issue.updated_at,
  });
}

export function upsert(env: Env, task: Omit<Task, "revision">) {
  return env.DB.prepare(`INSERT INTO tasks(id,source,updated_at,snapshot) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET source=excluded.source,updated_at=excluded.updated_at,
    snapshot=excluded.snapshot,revision=tasks.revision+1
    WHERE excluded.updated_at>=tasks.updated_at AND excluded.snapshot<>tasks.snapshot`)
    .bind(task.id, task.source, task.updatedAt, JSON.stringify(task));
}

export async function ensureSource(env: Env, source: string) {
  await env.DB.prepare("INSERT OR IGNORE INTO task_sources(source) VALUES(?)").bind(source).run();
}

export async function readTasks(env: Env, id?: string) {
  const allowed = sources(env);
  if (!allowed.length) return [];
  const rows = await env.DB.prepare(`SELECT snapshot,revision FROM tasks
    WHERE source IN (SELECT value FROM json_each(?)) AND (? IS NULL OR id=?)
    ORDER BY updated_at DESC,id DESC`).bind(JSON.stringify(allowed), id ?? null, id ?? null)
    .all<{snapshot: string; revision: number}>();
  return rows.results.map(row => Task.parse({ ...JSON.parse(row.snapshot), revision: row.revision }));
}

export async function syncTasks(env: Env) {
  const allowed = sources(env);
  if (!allowed.length) return;
  const request = await github(env);
  let failure;
  for (const source of allowed) {
    try {
      await ensureSource(env, source);
      const row = await env.DB.prepare("SELECT synced_at FROM task_sources WHERE source=?")
        .bind(source).first<{synced_at: string | null}>();
      const start = new Date(Date.now() - 60000).toISOString();
      const since = row?.synced_at ? "&since=" + encodeURIComponent(row.synced_at) : "";
      for (let page = 1; ; page++) {
        const response = await request(source, "?state=all&sort=updated&direction=asc&per_page=100&page=" + page + since);
        const issues = z.array(Issue).parse(await response.json());
        const statements = issues.filter(i => !i.pull_request).map(i => upsert(env, snapshot(source, i)));
        if (statements.length) await env.DB.batch(statements);
        if (!response.headers.get("link")?.includes('rel="next"')) break;
      }
      await env.DB.prepare("UPDATE task_sources SET synced_at=? WHERE source=? AND synced_at IS ?")
        .bind(start, source, row?.synced_at ?? null).run();
    } catch (error) { failure = error; }
  }
  if (failure) throw failure;
}
