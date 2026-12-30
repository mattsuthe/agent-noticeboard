import { useCallback, useMemo, useRef, useState } from "react";
import {
  Animated, FlatList, PanResponder, Pressable, StyleSheet, Text, TextInput, View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { randomUUID } from "expo-crypto";
import { Bucket, TaskList, TaskSync, type TaskSummary } from "../../../shared/tasks";
import { Routes, taskAgent } from "../../../shared/task-agents";
import { request } from "../relay";
import { colors, useScreenLayout, styles as s } from "../theme";
import { startsSwipe, visibleTasks } from "../task-store";
import { Picker, row, Tabs, useTaskSend } from "../TaskControls";

const Board = TaskList.extend({ routes: Routes });

function TaskRow({ task, send }: { task: TaskSummary; send: () => void }) {
  const [offset] = useState(() => new Animated.Value(0));
  const gesture = useMemo(() => {
    const reset = () => Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => startsSwipe(g.dx, g.dy),
      onPanResponderMove: (_, g) => offset.setValue(Math.max(0, Math.min(g.dx, 110))),
      onPanResponderRelease: (_, g) => {
        reset();
        if (g.dx >= 76 && startsSwipe(g.dx, g.dy)) send();
      },
      onPanResponderTerminate: reset,
    });
  }, [offset, send]);
  return <View {...gesture.panHandlers} style={{ overflow: "hidden", backgroundColor: colors.accent }}>
    <Text accessible={false} style={[s.buttonText, { position: "absolute", top: 22, left: 14 }]}>Send</Text>
    <Animated.View style={{ backgroundColor: colors.surface, transform: [{ translateX: offset }] }}>
      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/task", params: { id: task.id } })}
        style={[row, { padding: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.separator }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[s.text, { fontWeight: "500" }]}>{task.title}</Text>
          <Text style={s.muted}>{task.source} #{task.number}{task.areas.map(a => "  ·  " + a).join("")}</Text>
        </View>
        <Text style={s.muted}>›</Text>
      </Pressable>
    </Animated.View>
  </View>;
}

export default function Tasks() {
  const { content, compact } = useScreenLayout();
  const [board, setBoard] = useState<ReturnType<typeof Board.parse>>();
  const [bucket, setBucket] = useState<Bucket>("Now");
  const [source, setSource] = useState("");
  const [area, setArea] = useState("");
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const capture = useRef({ draft: "", id: "" });
  const send = useTaskSend();
  const refresh = useCallback(async (sync = false) => {
    setBusy(true);
    setError("");
    try {
      if (sync) {
        try {
          const { results } = TaskSync.parse(await request("/tasks/sync", "POST"));
          setError(results.filter(r => r.error || r.more).map(r =>
            r.source + " — " + (r.error ?? "More issues will load on the next sync.")).join("\n"));
        } catch (e) {
          setError("Sync failed. " + (e as Error).message);
        }
      }
      const next = Board.parse(await request("/tasks"));
      setBoard(next);
      setSource(old => next.sources.includes(old) ? old : "");
      setTarget(old => next.sources.includes(old) ? old : next.sources[0] ?? "");
      setArea(old => next.tasks.some(t => t.areas.includes(old)) ? old : "");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const create = async () => {
    if (busy || !title.trim() || !target) return;
    const data = { source: target, title: title.trim(), bucket, areas: area ? [area] : [] };
    // Retry the same draft with its original UUID. Only the relay knows if GitHub wrote it.
    setError("");
    const draft = JSON.stringify(data);
    if (capture.current.draft !== draft) capture.current = { draft, id: randomUUID() };
    setBusy(true);
    try {
      const result = await request("/tasks", "POST", { ...data, id: capture.current.id });
      capture.current.draft = "";
      setTitle("");
      setClosed(false);
      setSource(old => old && old !== target ? target : old);
      setBucket(result.task.bucket);
      await refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const tasks = board?.tasks ?? [];
  const areas = [...new Set(tasks.flatMap(t => t.areas))].sort();
  const sources = board?.sources ?? [];
  const visible = visibleTasks(tasks, bucket, source, area, closed);
  return <View style={s.page}>
    <FlatList data={visible} keyExtractor={t => t.id} refreshing={busy} onRefresh={() => refresh(true)}
      automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ ...content, paddingBottom: 64 }}
      ListHeaderComponent={<View style={{ gap: 8 }}>
        <View style={{ gap: 12, paddingBottom: 12 }}>
          <Tabs value={bucket} change={setBucket} />
          <View style={compact ? { gap: 8 } : row}>
            <Picker label="Sources" value={source} values={sources} change={value => {
              setSource(value);
              if (value) setTarget(value);
            }} />
            <Picker label="Area" value={area} values={areas} change={setArea} />
          </View>
        </View>
        {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
        {sources.length > 0 && <>
          <View style={row}>
            <TextInput style={[s.input, { flex: 1 }]} value={title} editable={!busy} maxLength={256}
              placeholder={"Add to " + bucket} onChangeText={setTitle} onSubmitEditing={create} returnKeyType="done" />
            <Pressable accessibilityRole="button" disabled={busy || !title.trim()}
              style={[s.button, { opacity: busy || !title.trim() ? 0.5 : 1 }]} onPress={create}>
              <Text style={s.buttonText}>Add</Text>
            </Pressable>
          </View>
          {title.length > 0 && <View style={row}>
            <Text style={s.muted}>Create in</Text>
            <Picker label="Repository" values={sources} value={target} change={setTarget} required />
          </View>}
          <View style={[row, { flexWrap: "wrap", justifyContent: "space-between" }]}>
            <Text style={s.muted}>{visible.length} {closed ? "closed" : "open"}</Text>
            <Pressable onPress={() => setClosed(!closed)} accessibilityRole="button">
              <Text style={{ color: colors.accent, lineHeight: 44 }}>{closed ? "Show open" : "Show closed"}</Text>
            </Pressable>
          </View>
        </>}
      </View>}
      ListEmptyComponent={!busy && !error ? <View style={s.card}>
        <Text style={s.title}>{sources.length ? "No tasks here" : "Connect a repository"}</Text>
        <Text style={s.text}>{!sources.length ? "Configure GitHub and TASK_SOURCES on your relay, then pull to refresh."
          : area || source ? "Try another source or area." : "Pull to refresh issues from GitHub."}</Text>
      </View> : undefined}
      renderItem={({ item }) => <TaskRow task={item} send={() => send(item, taskAgent(item, board?.routes).name)} />}
    />
  </View>;
}
