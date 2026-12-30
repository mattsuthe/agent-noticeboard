import { expect, it } from "vitest";
import { releasePlan, submissionConfirmed } from "../scripts/release-policy.mjs";

const now = Date.parse("2026-12-01T00:00:00Z");
const build = (id: string, hours: number, status?: string) => ({
  id, status: "FINISHED", gitCommitHash: "source", distribution: "STORE",
  buildProfile: "production", fingerprint: { hash: "runtime" },
  createdAt: new Date(now - hours * 3600000).toISOString(),
  submissions: status ? [{ status }] : [],
});
const plan = (builds: ReturnType<typeof build>[], force = false) =>
  releasePlan(builds, "runtime", "source", force, now);

it("recovers only recent, unsuperseded builds in either API order", () => {
  const old = build("old", 25), recent = build("recent", 2), latest = build("latest", 1);
  expect(plan([old], true).kind).toBe("build");
  for (const rows of [[recent, latest], [latest, recent]])
    expect(plan(rows)).toEqual({ kind: "submit", build: latest });
  const submitted = build("done", 1, "FINISHED");
  expect(plan([recent, submitted])).toEqual({ kind: "update", build: submitted });
  expect(plan([submitted, build("busy", 0, "IN_PROGRESS")]).kind).toBe("wait");
});
it("requires the intended submission, even with an older successful baseline", () => {
  const rows = [build("previous", 10, "FINISHED"), build("target", 1, "ERRORED")];
  expect(submissionConfirmed(rows, "runtime", "target", now)).toBe(false);
  expect(submissionConfirmed(rows, "runtime", "previous", now)).toBe(true);
  expect(submissionConfirmed(rows, "other", "previous", now)).toBe(false);
});
