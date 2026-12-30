import { screenLayout } from "../app/src/layout";
import { expect, it } from "vitest";
import { startsSwipe, taskInsets, visibleTasks } from "../app/src/task-store";
import { taskMarkdown } from "../app/src/task-markdown";
import { Routes, taskAgent } from "../shared/task-agents";
import { Bucket, Sources, type Task } from "../shared/tasks";
import controls from "../app/src/TaskControls.tsx?raw";
import glass from "../app/src/Glass.tsx?raw";
import swift from "../app/modules/agent-native/ios/GlassMaterial.swift?raw";
import moduleSource from "../app/modules/agent-native/ios/AgentNativeModule.swift?raw";

const task: Task = { id: "1", title: "Review", source: "sample/project", body: "", bucket: "Now",
  number: 1, closed: false, areas: ["Docs"], revision: 1, labels: [], updatedAt: new Date().toISOString() };

it("task store filters by status, bucket, source and area together", () => {
  const rows = [task, { ...task, closed: true }, { ...task, source: "sample/other" }];
  expect(visibleTasks(rows, "Now", task.source, "Docs", false)).toEqual([task]);
  expect(visibleTasks(rows, "Now", "", "", true)).toEqual([rows[1]]);
  expect(visibleTasks(rows, "Next", "", "", false)).toEqual([]);
  expect(visibleTasks(rows, "Now", "", "Other", false)).toEqual([]);
});
it("task agents use the first matching configured recipient and a neutral fallback", () => {
  expect(taskAgent(task)).toEqual({ name: "Assistant" });
  const rules = Routes.parse([{ source: "sample/other", name: "Other" },
    { area: "Docs", name: "Writer", agentId: "writer" }, { name: "Default" }]);
  expect(taskAgent(task, rules)).toEqual({ name: "Writer", agentId: "writer" });
  expect(taskAgent({ ...task, areas: [] }, rules).name).toBe("Default");
  expect(Sources.safeParse(["sample/.."]).success).toBe(false);
  expect(Routes.safeParse([{ name: "Invalid", agentId: "../path" }]).success).toBe(false);
});
it("keeps four compact tabs in one row and distinguishes horizontal gestures", () => {
  expect(Bucket.options).toEqual(["Now", "Next", "Waiting", "Inbox"]);
  for (const width of [320, 360, 375, 430])
    expect((width - 2 * taskInsets(width) - 8) / Bucket.options.length).toBeGreaterThanOrEqual(70);
  expect(controls).toContain("adjustsFontSizeToFit");
  expect(controls).toContain('flexDirection: "row"');
  expect(startsSwipe(80, 3)).toBe(true);
  expect(startsSwipe(-80, 3)).toBe(false);
  expect(startsSwipe(20, 70)).toBe(false);
});
it("glass uses the existing module as a passive background", () => {
  expect(glass).toContain('requireNativeView<ViewProps>("AgentNative")');
  expect(glass).toContain('pointerEvents="none"');
  expect(swift).toContain("UIGlassEffect");
  expect(moduleSource).toContain("View(GlassMaterial.self)");
});
it("task Markdown normalizes checkboxes and quotes outside code only", () => {
  expect(taskMarkdown("## Title\r\n- [ ] New\n- [x] Done\n> Note\n~~~\n- [x] code\n~~~"))
    .toBe("## Title\n☐ New\n☑ Done\n│ Note\n```\n- [x] code\n```");
});

it("reflows controls at large text sizes and limits line width in wide windows", () => {
  expect(screenLayout(320, 1)).toMatchObject({ compact: true, wrapTabs: false, cameraHeight: 296 });
  expect(screenLayout(393, 1.6)).toMatchObject({ compact: true, wrapTabs: true });
  expect(screenLayout(430, 1).compact).toBe(false);
  expect(screenLayout(1000, 1).content.paddingHorizontal).toBe(160);
});
