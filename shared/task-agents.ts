import { z } from "zod";
import { PageId } from "./schema";
import { Source, type Task } from "./tasks";

export const Agent = z.strictObject({
  agentId: PageId.optional(), name: z.string().trim().min(1).max(80),
});
export const Routes = z.array(Agent.extend({
  source: Source.optional(), area: z.string().trim().min(1).optional(),
})).max(100);

export function taskAgent(task: Pick<Task, "source" | "areas">, routes: z.infer<typeof Routes> = []) {
  const match = routes.find(rule => (!rule.source || rule.source === task.source) &&
    (!rule.area || task.areas.includes(rule.area)));
  return match ? { name: match.name, agentId: match.agentId } : { name: "Assistant" };
}
