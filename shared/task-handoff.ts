import { z } from "zod";
import { Agent } from "./task-agents";
import { Task, Version } from "./tasks";

export const SendTask = Version.extend({ message: z.string().trim().max(4000).default("") });
export const TaskAction = z.strictObject({
  id: z.uuid(), actionId: z.literal("task-send-to-agent"), source: z.literal("app"),
  deviceId: z.string().min(1), timestamp: z.iso.datetime(),
  agentId: Agent.shape.agentId, agentName: Agent.shape.name,
  task: Task, message: SendTask.shape.message,
});
