import { useCallback, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useFocusEffect } from "expo-router";
import { randomUUID } from "expo-crypto";
import { Task } from "../../../shared/tasks";
import { Agent } from "../../../shared/task-agents";
import { request } from "../relay";
import { RelayError } from "../http";
import { colors, useScreenLayout, styles as s } from "../theme";
import { Tabs, useTaskSend } from "../TaskControls";
import Markdown from "../Markdown";
import { taskMarkdown } from "../task-markdown";

export default function TaskDetail() {
  const layout = useScreenLayout();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [task, setTask] = useState<Task>();
  const [agent, setAgent] = useState("Assistant");
  const [areas, setAreas] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = useTaskSend();
  const load = useCallback(async () => {
    if (!/^\d+$/.test(id)) throw new Error("Invalid task.");
    const result = await request("/tasks/" + id);
    const next = Task.parse(result.task);
    setTask(next);
    setError("");
    setAgent(Agent.parse(result.agent).name);
    setAreas(next.areas.join(", "));
  }, [id]);
  useFocusEffect(useCallback(() => { void load().catch(e => setError(e.message)); }, [load]));
  const update = async (action: string, fields = {}) => {
    if (!task || busy) return;
    setBusy(true);
    setError("");
    try {
      await request("/tasks/" + task.id + "/" + action, "POST", {
        ...fields, revision: task.revision, id: randomUUID(),
      });
      await load();
    } catch (e) {
      if (e instanceof RelayError && e.status === 409) {
        await load().catch(() => setTask(undefined));
      }
      setError((e as Error).message);
    } finally { setBusy(false); }
  };
  return <ScrollView style={s.page} contentContainerStyle={[s.content, layout.content]}
    automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
    {(!task && !error || busy) && <ActivityIndicator />}
    {!!error && <View>
      <Text accessibilityRole="alert" style={s.error}>{error}</Text>
      <Pressable onPress={() => load().catch(e => setError(e.message))}>
        <Text style={{ color: colors.accent, lineHeight: 44 }}>Reload task</Text>
      </Pressable>
    </View>}
    {task && <>
      <Pressable accessibilityRole="link" onPress={() =>
        Linking.openURL("https://github.com/" + task.source + "/issues/" + task.number)}>
        <Text style={{ color: colors.accent }}>{task.source} #{task.number} ↗</Text>
      </Pressable>
      <Text selectable style={s.title}>{task.title}</Text>
      <Tabs disabled={busy} value={task.bucket} change={bucket => {
        if (bucket !== task.bucket) void update("move", { bucket });
      }} />
      <View style={{ gap: 6 }}>
        <Text style={s.muted}>Areas, separated by commas</Text>
        <TextInput style={s.input} value={areas} onChangeText={setAreas} editable={!busy} placeholder="No areas" />
        {areas !== task.areas.join(", ") && <Pressable disabled={busy} onPress={() =>
          update("areas", { areas: areas.split(",").map(a => a.trim()).filter(Boolean) })}>
          <Text style={{ color: colors.accent, lineHeight: 44 }}>Save areas</Text>
        </Pressable>}
      </View>
      <Pressable disabled={busy} style={s.button} onPress={() => send(task, agent)}>
        <Text style={s.buttonText}>Send to {agent}</Text>
      </Pressable>
      <Pressable disabled={busy} onPress={() => update(task.closed ? "reopen" : "close")}>
        <Text style={{ color: task.closed ? colors.accent : colors.danger, textAlign: "center", lineHeight: 44 }}>
          {task.closed ? "Reopen issue" : "Close issue"}
        </Text>
      </Pressable>
      <View style={s.card}>
        {task.body ? <Markdown>{taskMarkdown(task.body)}</Markdown> : <Text style={s.muted}>No description</Text>}
      </View>
    </>}
  </ScrollView>;
}
