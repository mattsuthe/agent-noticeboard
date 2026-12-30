import { z } from "zod";
import { Sources, Task, TaskSummary, type TaskSync, workflow } from "../../shared/tasks";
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
  return env.DB.prepare(`INSERT INTO tasks(id,source,updated_at,snapshot) SELECT ?,?,?,?
    WHERE NOT EXISTS (SELECT 1 FROM task_tombstones WHERE source=? AND id=? AND updated_at>=?)
    ON CONFLICT(id) DO UPDATE SET source=excluded.source,updated_at=excluded.updated_at,
    snapshot=excluded.snapshot,revision=tasks.revision+
      (json_remove(tasks.snapshot,'$.updatedAt','$.source','$.number') <>
       json_remove(excluded.snapshot,'$.updatedAt','$.source','$.number'))
    WHERE excluded.updated_at>=tasks.updated_at AND excluded.snapshot<>tasks.snapshot`)
    .bind(task.id, task.source, task.updatedAt, JSON.stringify(task), task.source, task.id, task.updatedAt);
}

export async function ensureSource(env: Env, source: string) {
  await env.DB.prepare("INSERT OR IGNORE INTO task_sources(source) VALUES(?)").bind(source).run();
}

export async function readTask(env: Env, id: string) {
  const row = await env.DB.prepare("SELECT source,snapshot,revision FROM tasks WHERE id=?")
    .bind(id).first<{source: string; snapshot: string; revision: number}>();
  if (row && sources(env).includes(row.source))
    return Task.parse({ ...JSON.parse(row.snapshot), revision: row.revision });
}

export async function readTasks(env: Env) {
  const allowed = sources(env);
  if (!allowed.length) return [];
  const rows = await env.DB.prepare(`SELECT json_remove(snapshot,'$.body') AS summary,revision FROM tasks
    WHERE source IN (SELECT value FROM json_each(?))
    ORDER BY updated_at DESC,id DESC`).bind(JSON.stringify(allowed))
    .all<{summary: string; revision: number}>();
  return rows.results.map(row => TaskSummary.parse({ ...JSON.parse(row.summary), revision: row.revision }));
}

type Cursor = { synced_at: string | null; next_page: number; sync_started_at: string | null };

async function syncSource(env: Env, source: string, request: Awaited<ReturnType<typeof github>>, limit: number) {
  await ensureSource(env, source);
  const cursor = await env.DB.prepare("SELECT synced_at,next_page,sync_started_at FROM task_sources WHERE source=?")
    .bind(source).first<Cursor>();
  if (!cursor) throw new TaskError(503, "Sync cursor unavailable");
  // Keep the original window across passes so edits to earlier pages are picked up next time.
  const start = cursor.sync_started_at ?? new Date(Date.now() - 60000).toISOString();
  const since = cursor.synced_at ? "&since=" + encodeURIComponent(cursor.synced_at) : "";
  for (let page = cursor.next_page; page < cursor.next_page + limit; page++) {
    const response = await request(source, "?state=all&sort=created&direction=asc&per_page=100&page=" + page + since);
    const issues = z.array(Issue).parse(await response.json());
    const statements = issues.filter(i => !i.pull_request).map(i => upsert(env, snapshot(source, i)));
    const more = !!response.headers.get("link")?.includes('rel="next"');
    // Checkpoint with the page writes. A concurrent refresh must not rewind the cursor.
    statements.push(env.DB.prepare(`UPDATE task_sources SET synced_at=?,next_page=?,sync_started_at=?
      WHERE source=? AND synced_at IS ? AND next_page=? AND sync_started_at IS ?`)
      .bind(more ? cursor.synced_at : start, more ? page + 1 : 1, more ? start : null,
        source, cursor.synced_at, page, cursor.sync_started_at));
    const batch = await env.DB.batch(statements);
    if (!batch.at(-1)?.meta.changes) return true;
    if (!more) return false;
    cursor.sync_started_at = start;
  }
  return true;
}

export async function syncTasks(env: Env): Promise<z.infer<typeof TaskSync>> {
  const allowed = sources(env);
  const results = [];
  if (!allowed.length) return { synced: true, results: [] };
  // Share at most 30 GitHub page requests across repositories in a pass.
  const limit = Math.min(5, Math.floor(30 / allowed.length));
  let client: ReturnType<typeof github> | undefined;
  for (const source of allowed) {
    try {
      client ??= github(env);
      const more = await syncSource(env, source, await client, limit);
      results.push({ source, status: 200, more });
    } catch (error) {
      const failure = error instanceof TaskError ? error : new TaskError(502, "Could not sync issues");
      results.push({ source, status: failure.status, error: failure.message });
    }
  }
  return { synced: results.every(r => !r.error && !r.more), results };
}
