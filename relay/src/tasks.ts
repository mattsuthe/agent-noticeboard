import { CreateTask, edits, taskLabels, type Task } from "../../shared/tasks";
import { Routes, taskAgent } from "../../shared/task-agents";
import { SendTask, TaskAction } from "../../shared/task-handoff";
import { github, GitHubRejection, TaskError } from "./github";
import { hash } from "./security";
import { ensureSource, readTask, readTasks, snapshot, sources, syncTasks, upsert } from "./task-store";
import type { Env } from "./types";

const conflict = () => new TaskError(409, "Task changed. Refresh and review before retrying.");
const routes = (env: Env) => Routes.parse(JSON.parse(env.TASK_AGENT_ROUTES || "[]"));

async function send(env: Env, deviceId: string, task: Task, data: unknown) {
  const input = SendTask.parse(data);
  const agent = taskAgent(task, routes(env));
  const event = TaskAction.parse({
    id: input.id, message: input.message, actionId: "task-send-to-agent", source: "app",
    deviceId, timestamp: new Date().toISOString(), task, agentId: agent.agentId, agentName: agent.name,
  });
  const payload = JSON.stringify(event);
  const statements = [env.DB.prepare(`INSERT OR IGNORE INTO actions(id,device_id,payload,created_at)
    SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND revision=?)
    AND NOT EXISTS(SELECT 1 FROM actions WHERE id=?)`)
    .bind(input.id, deviceId, payload, event.timestamp, task.id, input.revision, input.id)];
  const webhook = !!(env.WEBHOOK_URL && env.WEBHOOK_SECRET);
  if (webhook) statements.push(env.DB.prepare(`INSERT OR IGNORE INTO outbox(id,kind,device_id,payload,available_at,created_at)
    SELECT ?,'webhook',?,?,?,? WHERE EXISTS
      (SELECT 1 FROM actions WHERE id=? AND device_id=? AND payload=?)`)
    .bind(deviceId + ":" + input.id, deviceId, payload, Date.now(), Date.now(), input.id, deviceId, payload));
  await env.DB.batch(statements);
  const row = await env.DB.prepare("SELECT payload FROM actions WHERE id=?").bind(input.id).first<{payload: string}>();
  const saved = TaskAction.safeParse(row && JSON.parse(row.payload));
  if (!saved.success || saved.data.deviceId !== deviceId || saved.data.task.id !== task.id ||
      saved.data.task.revision !== input.revision || saved.data.message !== input.message) throw conflict();
  return { accepted: true, id: input.id, agentName: saved.data.agentName, delivery: webhook ? "webhook" : "polling" };
}

type Operation = { id: string; principal: string; request_hash: string; task_id: string | null; status: string };
async function operation(env: Env, principal: string, id: string) {
  const row = await env.DB.prepare("SELECT * FROM task_operations WHERE id=? AND principal=?")
    .bind(id, principal).first<Operation>();
  if (!row) throw new TaskError(404, "Operation not found");
  return row;
}

type WriteAction = keyof typeof edits | "create";
function parseWrite(action: WriteAction, data: unknown) {
  switch (action) {
    case "create": return { action, ...CreateTask.parse(data) };
    case "move": return { action, ...edits.move.parse(data) };
    case "areas": return { action, ...edits.areas.parse(data) };
    case "edit": return { action, ...edits.edit.parse(data) };
    case "close":
    case "reopen": return { action, ...edits[action].parse(data) };
  }
}

async function write(env: Env, principal: string, task: Task | undefined, action: WriteAction, data: unknown) {
  const input = parseWrite(action, data);
  const source = "source" in input ? input.source : task!.source;
  if (!sources(env).includes(source)) throw new TaskError(404, "Unknown source");
  const digest = await hash(JSON.stringify([task?.id, input]));
  const claim = await env.DB.prepare(`INSERT OR IGNORE INTO task_operations
    (id,principal,request_hash,task_id,status,created_at) VALUES(?,?,?,?,'pending',?)
    ON CONFLICT(id) DO UPDATE SET status='pending',created_at=excluded.created_at
    WHERE task_operations.status='retryable' AND task_operations.principal=excluded.principal
      AND task_operations.request_hash=excluded.request_hash
      AND NOT EXISTS (SELECT 1 FROM task_operations WHERE task_id=excluded.task_id AND status='pending')`)
    .bind(input.id, principal, digest, task?.id ?? null, Date.now()).run();
  if (!claim.meta.changes) {
    const previous = await env.DB.prepare("SELECT * FROM task_operations WHERE id=?").bind(input.id).first<Operation>();
    if (previous?.principal !== principal || previous.request_hash !== digest || previous.status !== "completed")
      throw new TaskError(409, "Operation pending, failed or conflicting. Refresh before retrying.");
    return { operationId: input.id, task: await readTask(env, previous.task_id!) };
  }
  let writeAttempted = false;
  try {
    const request = await github(env);
    let result: Response;
    if ("source" in input) {
      await ensureSource(env, source);
      writeAttempted = true;
      result = await request(source, "", "POST", {
        title: input.title, body: input.body, labels: taskLabels([], input.bucket, input.areas),
      });
    } else {
      if (!task || task.revision !== input.revision) throw conflict();
      const suffix = "/" + task.number;
      // Refresh first so unrelated label edits from GitHub are never blindly replaced.
      const remote = snapshot(source, await (await request(source, suffix)).json());
      if (remote.id !== task.id || remote.updatedAt < task.updatedAt) throw conflict();
      await upsert(env, remote).run();
      if ((await readTask(env, task.id))?.revision !== input.revision) throw conflict();
      const patch = input.action === "move" ? { labels: taskLabels(remote.labels, input.bucket) }
        : input.action === "areas" ? { labels: taskLabels(remote.labels, undefined, input.areas) }
        : input.action === "edit" ? { title: input.title, body: input.body }
        : { state: action === "close" ? "closed" : "open" };
      writeAttempted = true;
      result = await request(source, suffix, "PATCH", patch);
    }
    const updated = snapshot(source, await result.json());
    if (task && updated.id !== task.id) throw conflict();
    await env.DB.batch([
      upsert(env, updated),
      env.DB.prepare("UPDATE task_operations SET status='completed',task_id=? WHERE id=?").bind(updated.id, input.id),
    ]);
    return { operationId: input.id, task: await readTask(env, updated.id) };
  } catch (error) {
    const retryable = !writeAttempted || error instanceof GitHubRejection;
    await env.DB.prepare("UPDATE task_operations SET status=? WHERE id=? AND status='pending'")
      .bind(retryable ? "retryable" : "failed", input.id).run();
    throw error;
  }
}

export async function taskRequest(env: Env, principal: string, method: string, path: string, data: unknown) {
  if (path === "/tasks/sync" && method === "POST") {
    return syncTasks(env);
  }
  if (path === "/tasks") {
    if (method === "GET") return { sources: sources(env), tasks: await readTasks(env), routes: routes(env) };
    if (method === "POST") return write(env, principal, undefined, "create", data);
  }
  const op = path.match(/^\/tasks\/operations\/([a-f0-9-]+)$/i);
  if (op && method === "GET") {
    const row = await operation(env, principal, op[1]);
    return { id: row.id, taskId: row.task_id, status: row.status };
  }
  const match = path.match(/^\/tasks\/(\d+)(?:\/(move|areas|close|reopen|edit|send))?$/);
  if (!match) throw new TaskError(404, "Unknown task route");
  const task = await readTask(env, match[1]);
  if (!task) throw new TaskError(404, "Task not found");
  if (method === "GET" && !match[2]) return { task, agent: taskAgent(task, routes(env)) };
  if (method === "POST" && match[2] === "send") {
    if (principal === "bot") throw new TaskError(403, "Send from a paired device");
    return send(env, principal, task, data);
  }
  if (method === "POST" && match[2]) return write(env, principal, task, match[2] as keyof typeof edits, data);
  if (!match[2] && (method === "PATCH" || method === "DELETE"))
    return write(env, principal, task, method === "DELETE" ? "close" : "edit", data);
  throw new TaskError(405, "Unsupported task method");
}
