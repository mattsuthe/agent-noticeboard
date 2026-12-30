import type { Bucket, TaskSummary } from "../../shared/tasks";

export function visibleTasks(tasks: TaskSummary[], bucket: Bucket, source: string, area: string, closed: boolean) {
  return tasks.filter(t => t.bucket === bucket && t.closed === closed &&
    (!source || t.source === source) && (!area || t.areas.includes(area)));
}

export function startsSwipe(dx: number, dy: number) {
  return dx > 12 && dx > Math.abs(dy) * 2;
}

export function taskInsets(width: number) {
  return width < 375 ? 12 : 20;
}
