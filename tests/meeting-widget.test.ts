import { expect, it } from "vitest";
import { BotCard, MeetingBrief, WidgetInstanceWrite } from "../shared/schema";
import guide from "../docs/INTEGRATION.md?raw";
import readme from "../README.md?raw";

function example(markdown: string) {
  return JSON.parse(markdown.split("## Calendar and next meeting")[1].split("```json")[1].split("```")[0]);
}
const payload = example(guide);
const brief = MeetingBrief.parse(payload.data.meetingBrief);
it("accepts both documented posts, linked cards and ordinary fallback cards", () => {
  for (const doc of [readme, guide]) expect(WidgetInstanceWrite.parse(example(doc)).kind).toBe("botCard");
  expect(BotCard.parse(payload.data).pageId).toBe("review");
  expect(BotCard.parse({ ...payload.data, meetingBrief: undefined }).meetingBrief).toBeUndefined();
});
it("rejects invalid calendar fields and unbounded or unknown nested data", () => {
  const event = brief.events[0], next = brief.nextMeeting;
  for (const invalid of [
    { date: "2026-02-30" }, { dayLabel: " " }, { dayLabel: "x".repeat(33) },
    { allDayCount: -1 }, { allDayCount: 1000 }, { allDayCount: 0.5 }, { unknown: 1 },
    { events: Array(65).fill(event) }, { events: [{ ...event, color: "gray" }] },
    { events: [{ ...event, end: event.start }] }, { events: [{ ...event, extra: true }] },
    { nextMeeting: { ...next, start: next.end } }, { nextMeeting: { ...next, start: "tomorrow" } },
    { nextMeeting: { ...next, attendees: [{ name: "Host", extra: true }] } },
    { nextMeeting: { ...next, attendees: Array(65).fill({ name: "Host" }) } },
    { nextMeeting: { ...next, statusTags: ["x".repeat(41)] } },
    { coverToday: Array(17).fill("topic") }, { afterThis: ["x".repeat(301)] },
    { decisions: [""] }, { openPromises: [null] },
  ]) expect(MeetingBrief.safeParse({ ...brief, ...invalid }).success).toBe(false);
});
it("orders instants across UTC offsets", () => {
  const nextMeeting = { ...brief.nextMeeting, start: "2026-12-15T12:00:00+02:00", end: "2026-12-15T10:30:00Z" };
  expect(MeetingBrief.safeParse({ ...brief, nextMeeting }).success).toBe(true);
});
