import type { z } from "zod";
import { LiveWidgets } from "../../shared/schema";
import { AgentNative } from "./native";

// Preserve duplicate placements. Only a successful empty query clears the report.
export async function reportLiveWidgets(post: (report: z.infer<typeof LiveWidgets>) => Promise<unknown>) {
  const widgets = await AgentNative.widgetSelections();
  await post(LiveWidgets.parse({ widgets }));
}
