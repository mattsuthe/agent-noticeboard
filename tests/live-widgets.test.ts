import { reportLiveWidgets } from "../app/src/live-widgets";
import { AgentNative } from "../app/src/native";
import { createExecutionContext } from "cloudflare:test";
import { beforeAll, expect, it, vi } from "vitest";
import { testEnv } from "./helpers/test-env";
import worker from "../relay/src/index";
import { LiveWidgets } from "../shared/schema";

const e = testEnv();
beforeAll(async () => {
  for (const sql of e.TEST_MIGRATION.split(";").filter(s => s.trim())) await e.DB.prepare(sql).run();
});
const bot = { authorization: "Bearer " + e.BOT_TOKEN };
function call(path: string, headers: Record<string, string>, body?: unknown, method = body ? "POST" : "GET") {
  return worker.fetch(new Request("https://relay.test" + path, {
    headers, method, body: JSON.stringify(body),
  }), e, createExecutionContext());
}
const widget = { kind: "botCard", family: "systemLarge", widgetId: "brief" };
it("bounds reports and rejects unsupported selections", () => {
  for (const widgets of [[{ ...widget, kind: "unknown" }], [{ ...widget, widgetId: "/" }],
    [{ ...widget, family: "unknown" }], Array(257).fill(widget)])
    expect(LiveWidgets.safeParse({ widgets }).success).toBe(false);
});
it("replaces only the reporting device's placements, including duplicates and removals", async () => {
  const path = "/widgets/live";
  const read = async () => (await call(path, bot)).json<{devices: {deviceId:string; widgets:unknown[]}[]}>();
  const enroll = async () => {
    const { code } = await (await call("/pairings", bot, {})).json<{code:string}>();
    const { deviceId, secret } = await (await call("/register", {}, { pairingCode: code })).json<{deviceId:string;secret:string}>();
    return { authorization: "Bearer " + secret, "x-device-id": deviceId };
  };
  const a = await enroll(), b = await enroll();
  const report = { widgets: [widget, widget, { kind: "metric", family: "systemSmall" }] };
  expect((await call(path, bot, report)).status).toBe(401);
  expect((await call(path, a)).status).toBe(401);
  expect((await call(path, a, { ...report, deviceId: b["x-device-id"] })).status).toBe(400);
  for (const phone of [a, b]) expect((await call(path, phone, report)).status).toBe(200);
  await call(path, a, { widgets: [] });
  const { devices } = await read();
  expect(devices).toHaveLength(2);
  expect(devices.find(d => d.deviceId === a["x-device-id"])?.widgets).toEqual([]);
  await call("/devices/" + a["x-device-id"], bot, undefined, "DELETE");
  expect((await read()).devices).toEqual([{ ...report, deviceId: b["x-device-id"], reportedAt: expect.any(String) }]);
});

vi.mock("../app/src/native", () => ({ AgentNative: { widgetSelections: vi.fn() } }));

it("never clears placements when the native query fails or returns invalid data", async () => {
  const post = vi.fn();
  vi.mocked(AgentNative.widgetSelections).mockRejectedValueOnce(new Error("unavailable"))
    .mockResolvedValueOnce([{}]).mockResolvedValueOnce([]);
  await expect(reportLiveWidgets(post)).rejects.toThrow("unavailable");
  await expect(reportLiveWidgets(post)).rejects.toThrow();
  expect(post).not.toHaveBeenCalled();
  await reportLiveWidgets(post);
  expect(post).toHaveBeenCalledWith({ widgets: [] });
});
