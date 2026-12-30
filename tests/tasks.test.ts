import { env, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { beforeAll, beforeEach, afterEach, expect, it, vi } from "vitest";
import worker from "../relay/src/index";
import { taskWebhook } from "../relay/src/task-webhook";
import { github } from "../relay/src/github";
import { snapshot, upsert, syncTasks } from "../relay/src/task-store";
import { hex } from "../relay/src/security";
import { TaskAction } from "../shared/task-handoff";

const source = "sample/project";
const e = { ...env, DB: (env as any).DB, BOT_TOKEN: (env as any).BOT_TOKEN,
  TASK_SOURCES: JSON.stringify([source]), GITHUB_TOKEN: "fixture",
  GITHUB_WEBHOOK_SECRET: "fixture",
  TASK_AGENT_ROUTES: JSON.stringify([{ area: "Design", name: "Designer", agentId: "design" }]),
} as any;
const issue = {
  id: 42, number: 7, title: "Review changes", body: "## Notes", state: "open",
  updated_at: "2026-01-01T12:00:00Z", labels: [{ name: "area:Design" }, { name: "bug" }],
};
const bot = { authorization: "Bearer " + e.BOT_TOKEN };
async function call(path: string, data?: unknown, headers: Record<string, string> = bot, method = data ? "POST" : "GET") {
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request("https://relay.test" + path, {
    method, headers, body: JSON.stringify(data),
  }), e, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}
beforeAll(async () => {
  for (const sql of (env as any).TEST_MIGRATION.split(";").filter((s: string) => s.trim()))
    await e.DB.prepare(sql).run();
});
beforeEach(async () => {
  for (const table of ["tasks", "task_tombstones", "task_sources", "task_operations", "task_deliveries", "outbox", "actions", "rate_limits"])
    await e.DB.prepare("DELETE FROM " + table).run();
});
afterEach(() => {
  vi.unstubAllGlobals();
  e.TASK_SOURCES = JSON.stringify([source]);
  e.GITHUB_TOKEN = "fixture";
  delete e.WEBHOOK_URL;
  delete e.WEBHOOK_SECRET;
});
async function seed() {
  await e.DB.prepare("INSERT INTO task_sources(source) VALUES(?)").bind(source).run();
  await upsert(e, snapshot(source, issue)).run();
}

it("starts empty, checks authentication and paginates issues without following redirects or importing PRs", async () => {
  expect((await call("/tasks", undefined, {})).status).toBe(401);
  expect(await e.DB.prepare("SELECT * FROM task_sources").first()).toBeNull();
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.redirect).toBe("manual");
    expect(url.startsWith("https://api.github.com/repos/" + source)).toBe(true);
    return url.includes("page=2") ? Response.json([issue]) :
      Response.json([{ ...issue, id: 9, pull_request: {} }], { headers: { link: '<https://other.test/>; rel="next"' } });
  });
  vi.stubGlobal("fetch", fetcher);
  expect((await call("/tasks/sync", {})).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(2);
  const list = await (await call("/tasks")).json<any>();
  expect(list.tasks).toHaveLength(1);
  expect(list.tasks[0]).not.toHaveProperty("body");
  expect((await (await call("/tasks/42")).json<any>()).task.body).toBe(issue.body);
  expect(list.tasks[0]).toMatchObject({ id: "42", bucket: "Inbox", areas: ["Design"], revision: 1 });
  await syncTasks(e);
  expect(fetcher.mock.calls[2][0]).toContain("since=");
  await upsert(e, snapshot(source, { ...issue, updated_at: "2025-01-01T00:00:00Z", title: "old" })).run();
  expect((await (await call("/tasks/42")).json<any>()).task.revision).toBe(1);
  vi.stubGlobal("fetch", async () => new Response(null, {status: 301}));
  expect((await call("/tasks/sync", {})).status).toBe(502);
});

it("tracks create and versioned edits, preserves unrelated labels and rejects stale writes", async () => {
  let remote = { ...issue };
  const fetcher = vi.fn(async (_url, init) => {
    if (init.method === "PATCH") {
      const patch = JSON.parse(init.body);
      remote = { ...remote, ...patch, labels: patch.labels?.map((name: string) => ({ name })) ?? remote.labels };
    }
    return Response.json(remote);
  });
  vi.stubGlobal("fetch", fetcher);
  const create = { id: crypto.randomUUID(), source, title: issue.title };
  expect((await call("/tasks", { ...create, source: "other/repo" })).status).toBe(404);
  expect((await call("/tasks", create)).status).toBe(200);
  expect((await call("/tasks", create)).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await (await call("/tasks/operations/" + create.id)).json()).toMatchObject({ status: "completed" });
  let revision = 1;
  for (const [op, fields, expected] of [
    ["move", { bucket: "Next" }, { bucket: "Next", labels: ["area:Design", "bug", "bucket:Next"] }],
    ["areas", { areas: ["Docs"] }, { areas: ["Docs"], labels: ["bug", "bucket:Next", "area:Docs"] }],
    ["edit", { title: "Edited", body: "Details" }, { title: "Edited" }],
    ["close", {}, { closed: true }], ["reopen", {}, { closed: false }],
  ] as const) {
    const result = await call("/tasks/42/" + op, { id: crypto.randomUUID(), revision, ...fields });
    expect(await result.json()).toMatchObject({ task: { ...expected, revision: ++revision } });
  }
  expect((await call("/tasks/42/close", { id: crypto.randomUUID(), revision: 1 })).status).toBe(409);
  remote.title = "Edited on GitHub";
  expect((await call("/tasks/42/close", { id: crypto.randomUUID(), revision })).status).toBe(409);
  expect(remote.state).toBe("open");
});

it("authenticates raw webhook bytes, deduplicates deliveries and limits repositories", async () => {
  const data = { action: "opened", repository: { full_name: source }, issue };
  const path = "/tasks/webhook";
  expect((await call(path, data, {})).status).toBe(401);
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(e.GITHUB_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  async function deliver(payload: unknown) {
    const signature = hex(await crypto.subtle.sign("HMAC", key, encoder.encode(JSON.stringify(payload))));
    return (await call(path, payload, { "x-hub-signature-256": "sha256=" + signature, "x-github-event": "issues" })).json();
  }
  expect(await deliver({ ...data, repository: { full_name: "other/repo" } })).toEqual({ ignored: true });
  expect(await deliver(data)).toEqual({ accepted: true });
  expect(await deliver(data)).toEqual({ duplicate: true });
  expect((await call("/tasks/42")).status).toBe(200);
  await deliver({ ...data, action: "deleted" });
  expect((await call("/tasks/42")).status).toBe(404);
  await deliver({ ...data, action: "edited", issue: { ...issue, updated_at: "2025-12-31T23:00:00Z" } });
  expect((await call("/tasks/42")).status).toBe(404);
  await upsert(e, snapshot(source, issue)).run();
  expect((await call("/tasks/42")).status).toBe(404);
});

it("task-send uses a server snapshot and route, with one signed delivery and one poll event", async () => {
  await seed();
  const pairing = await (await call("/pairings", {})).json<any>();
  const phone = await (await call("/register", { pairingCode: pairing.code }, {})).json<any>();
  const headers = { authorization: "Bearer " + phone.secret, "x-device-id": phone.deviceId };
  const data = { id: crypto.randomUUID(), revision: 1, message: "Review" };
  const path = "/tasks/42/send";
  expect((await call(path, data)).status).toBe(403);
  expect((await call(path, { ...data, agentId: "wrong" }, headers)).status).toBe(400);
  expect((await call("/action", { id: data.id, source: "app", timestamp: new Date().toISOString(),
    actionId: "task-send-to-agent" }, headers)).status).toBe(400);
  e.WEBHOOK_URL = "https://receiver.test";
  e.WEBHOOK_SECRET = "fixture";
  const fetcher = vi.fn(async (_url, init) => {
    expect(init.headers["x-agent-signature"]).toBeTruthy();
    expect(init.redirect).toBe("manual");
    TaskAction.parse(JSON.parse(init.body));
    return new Response("ok");
  });
  vi.stubGlobal("fetch", fetcher);
  expect((await call(path, data, headers)).status).toBe(202);
  expect((await call(path, data, headers)).status).toBe(202);
  expect((await call(path, { ...data, message: "changed" }, headers)).status).toBe(409);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const result = await (await call("/actions")).json<any>();
  expect(result.actions).toHaveLength(1);
  expect(result.actions[0]).toMatchObject({ actionId: "task-send-to-agent", agentId: "design",
    task: { body: issue.body, id: "42" }, message: "Review" });
});

it("exchanges a short-lived GitHub App JWT using a generated signing key", async () => {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const bytes = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const fetcher = vi.fn(async (_url, init) => {
    expect(init.headers.authorization.split(".")).toHaveLength(3);
    return Response.json({ token: "fixture" });
  });
  vi.stubGlobal("fetch", fetcher);
  await github({ ...e, GITHUB_TOKEN: undefined, GITHUB_APP_ID: "1", GITHUB_INSTALLATION_ID: "2",
    GITHUB_PRIVATE_KEY: btoa(String.fromCharCode(...new Uint8Array(bytes))) });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("syncs on the five-minute schedule and stops exposing removed sources", async () => {
  const fetcher = vi.fn(async () => Response.json([issue]));
  vi.stubGlobal("fetch", fetcher);
  for (const minute of [1, 5]) {
    const ctx = createExecutionContext();
    await worker.scheduled({ cron: "* * * * *", scheduledTime: minute * 60000, noRetry() {} } as ScheduledController, e, ctx);
    await waitOnExecutionContext(ctx);
    expect(fetcher).toHaveBeenCalledTimes(minute === 5 ? 1 : 0);
  }
  expect((await call("/tasks/42")).status).toBe(200);
  const previous = e.TASK_SOURCES;
  try {
    e.TASK_SOURCES = "[]";
    expect((await call("/tasks/42")).status).toBe(404);
    expect(await (await call("/tasks")).json()).toMatchObject({ tasks: [], sources: [] });
  } finally { e.TASK_SOURCES = previous; }
});

it("keeps failed writes observable without replaying an ambiguous creation", async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetcher);
  const input = { id: crypto.randomUUID(), source, title: "Create once" };
  expect((await call("/tasks", input)).status).toBe(502);
  expect((await call("/tasks", input)).status).toBe(409);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await (await call("/tasks/operations/" + input.id)).json()).toMatchObject({ status: "failed" });
});

it("retries an identical create after pre-write failure and definitive rejection", async () => {
  const input = { id: crypto.randomUUID(), source, title: issue.title };
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 422 }))
    .mockResolvedValueOnce(Response.json(issue));
  vi.stubGlobal("fetch", fetcher);
  delete e.GITHUB_TOKEN;
  expect((await call("/tasks", input)).status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await (await call("/tasks/operations/" + input.id)).json()).toMatchObject({ status: "retryable" });
  e.GITHUB_TOKEN = "fixture";
  expect((await call("/tasks", { ...input, title: "Different" })).status).toBe(409);
  expect((await call("/tasks", input)).status).toBe(422);
  expect((await call("/tasks", input)).status).toBe(200);
  expect((await call("/tasks", input)).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("returns per-source errors and keeps healthy updates after a sync failure", async () => {
  const other = "sample/other";
  e.TASK_SOURCES = JSON.stringify([other, source]);
  vi.stubGlobal("fetch", async (url: string) => url.includes(other)
    ? new Response("upstream details", { status: 403 }) : Response.json([issue]));
  const response = await call("/tasks/sync", {});
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result).toMatchObject({ synced: false, results: [
    { source: other, status: 403, error: expect.stringContaining("GitHub") },
    { source, status: 200, more: false },
  ] });
  expect(JSON.stringify(result)).not.toContain("upstream details");
  expect(await (await call("/tasks")).json()).toMatchObject({ tasks: [{ id: "42" }] });
});

it("resumes bounded pages in creation order before advancing the sync window", async () => {
  const pages: number[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const query = new URL(url).searchParams;
    expect(query.get("sort")).toBe("created");
    expect(query.get("direction")).toBe("asc");
    expect(query.has("since")).toBe(false);
    const page = Number(query.get("page"));
    pages.push(page);
    return Response.json([{ ...issue, id: page }], page < 6 ? { headers: { link: '<next>; rel="next"' } } : {});
  });
  expect(await syncTasks(e)).toMatchObject({ synced: false, results: [{ more: true }] });
  const cursor = await e.DB.prepare("SELECT * FROM task_sources").first();
  expect(cursor).toMatchObject({ synced_at: null, next_page: 6, sync_started_at: expect.any(String) });
  expect(await syncTasks(e)).toMatchObject({ synced: true });
  expect(pages).toEqual([1, 2, 3, 4, 5, 6]);
  expect(await e.DB.prepare("SELECT * FROM task_sources").first()).toMatchObject({
    synced_at: cursor.sync_started_at, next_page: 1, sync_started_at: null,
  });
});

it("updates the timestamp without invalidating a revision after a comment", async () => {
  await seed();
  const updated_at = "2026-01-02T00:00:00Z";
  await upsert(e, snapshot(source, { ...issue, updated_at })).run();
  expect(await (await call("/tasks/42")).json()).toMatchObject({ task: { revision: 1, updatedAt: updated_at } });
  await upsert(e, snapshot(source, { ...issue, updated_at, body: "Changed" })).run();
  expect(await (await call("/tasks/42")).json()).toMatchObject({ task: { revision: 2 } });
});

it("reports invalid signing configuration without exposing key material", async () => {
  await expect(github({ ...e, GITHUB_TOKEN: undefined, GITHUB_APP_ID: "1", GITHUB_INSTALLATION_ID: "2",
    GITHUB_PRIVATE_KEY: "invalid" })).rejects.toMatchObject({ status: 503, message: expect.stringContaining("PKCS#8") });
});

it("rejects oversized declared webhook payloads before buffering", async () => {
  const arrayBuffer = vi.fn();
  const request = { headers: new Headers({ "content-length": "2000001" }), arrayBuffer } as unknown as Request;
  await expect(taskWebhook(request, e)).rejects.toMatchObject({ status: 413 });
  expect(arrayBuffer).not.toHaveBeenCalled();
});

it.each([[401, 424], [403, 403], [404, 404], [422, 422]])(
  "reports GitHub HTTP %i without forwarding upstream content", async (upstream, status) => {
    vi.stubGlobal("fetch", async () => new Response("upstream details", { status: upstream }));
    const response = await call("/tasks", { id: crypto.randomUUID(), source, title: issue.title });
    expect(response.status).toBe(status);
    const result = await response.json<any>();
    expect(result.error).toContain("GitHub");
    expect(result.error).not.toContain("upstream details");
  },
);
