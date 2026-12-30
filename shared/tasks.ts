import { z } from "zod";

export const Source = z.string().regex(/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i)
  .refine(value => ![".", ".."].includes(value.split("/")[1]))
  .transform(value => value.toLowerCase());
export const Sources = z.array(Source).max(30).transform(values => [...new Set(values)]);
export const Bucket = z.enum(["Now", "Next", "Waiting", "Inbox"]);
export type Bucket = z.infer<typeof Bucket>;
export const Areas = z.array(z.string().trim().min(1).max(45).regex(/^[^,\r\n]+$/)).max(20)
  .transform(values => [...new Set(values)]);
const title = z.string().trim().min(1).max(256);
const body = z.string().max(65536);
export const Task = z.object({
  id: z.string().regex(/^\d+$/), source: Source, number: z.number().int().positive(),
  title: z.string().min(1), body: z.string(), labels: z.array(z.string()),
  bucket: Bucket, areas: z.array(z.string()), closed: z.boolean(),
  updatedAt: z.iso.datetime(), revision: z.number().int().positive(),
});
export type Task = z.infer<typeof Task>;
export const TaskSummary = Task.omit({ body: true });
export type TaskSummary = z.infer<typeof TaskSummary>;
export const TaskList = z.object({ sources: Sources, tasks: z.array(TaskSummary) });
export const TaskSync = z.object({
  synced: z.boolean(),
  results: z.array(z.object({
    source: Source, status: z.number(), more: z.boolean().optional(), error: z.string().optional(),
  })),
});
export const CreateTask = z.strictObject({
  id: z.uuid(), source: Source, title, body: body.default(""),
  bucket: Bucket.default("Inbox"), areas: Areas.default([]),
});
export const Version = z.strictObject({ id: z.uuid(), revision: Task.shape.revision });
export const edits = {
  move: Version.extend({ bucket: Bucket }),
  areas: Version.extend({ areas: Areas }),
  edit: Version.extend({ title, body }),
  close: Version, reopen: Version,
};
export function workflow(labels: string[]) {
  const bucket = Bucket.options.find(b => labels.some(l => l.toLowerCase() === "bucket:" + b.toLowerCase())) ?? "Inbox";
  const areas = labels.filter(l => /^area:.+/i.test(l)).map(l => l.slice(5).trim()).filter(Boolean);
  return { bucket, areas };
}
export function taskLabels(labels: string[], bucket?: Bucket, areas?: string[]) {
  return [
    ...labels.filter(l => !(bucket && /^bucket:/i.test(l)) && !(areas && /^area:/i.test(l))),
    ...(bucket ? ["bucket:" + bucket] : []),
    ...(areas ?? []).map(a => "area:" + a),
  ];
}
