import { useRef, useState } from "react";
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { Bucket, type TaskSummary } from "../../shared/tasks";
import { Glass } from "./Glass";
import { colors, useScreenLayout, styles as s } from "./theme";
import { request } from "./relay";

export const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const;
const control = { minHeight: 44, justifyContent: "center", alignItems: "center" } as const;

export function Tabs({ value, change, disabled }: {
  value: Bucket; change: (bucket: Bucket) => void; disabled?: boolean;
}) {
  const { wrapTabs } = useScreenLayout();
  return <Glass style={[row, { padding: 4, gap: 0, flexWrap: "wrap" }]}>
    {Bucket.options.map(bucket => {
      const selected = value === bucket;
      return <Pressable key={bucket} accessibilityRole="tab" accessibilityState={{ selected }}
        disabled={disabled} onPress={() => change(bucket)}
        style={[control, wrapTabs ? { width: "50%" } : { flex: 1 }, { borderRadius: 24, backgroundColor: selected ? colors.label : undefined }]}>
        <Text numberOfLines={wrapTabs ? undefined : 1} adjustsFontSizeToFit minimumFontScale={0.65}
          style={{ fontSize: 15, fontWeight: "600", color: selected ? colors.background : colors.label }}>
          {bucket}
        </Text>
      </Pressable>;
    })}
  </Glass>;
}

export function Picker({ label, values, value, change, required = false }: {
  label: string; values: string[]; value: string; change: (value: string) => void; required?: boolean;
}) {
  const { content, compact } = useScreenLayout();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const options = values.filter(item => item.toLowerCase().includes(search.toLowerCase()));
  return <View style={compact ? { flexGrow: 1, minWidth: 0, flexShrink: 1 } : { flex: 1 }}>
    <Glass>
      <Pressable accessibilityRole="button" accessibilityLabel={label + ", " + (value || "All")}
        onPress={() => { setSearch(""); setOpen(true); }}
        style={[row, { minHeight: 44, paddingHorizontal: 14 }]}>
        <Text numberOfLines={compact ? undefined : 1} ellipsizeMode="middle" style={{ flex: 1, color: value ? colors.accent : colors.label }}>
          {value || label}
        </Text>
        <Text style={s.muted}>⌄</Text>
      </Pressable>
    </Glass>
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
      <View style={[s.page, s.content, content]}>
        <View style={row}>
          <Text style={[s.title, { flex: 1 }]}>{label}</Text>
          <Pressable style={control} onPress={() => setOpen(false)}><Text style={{ color: colors.accent }}>Cancel</Text></Pressable>
        </View>
        <TextInput value={search} onChangeText={setSearch} placeholder={"Search " + label.toLowerCase()}
          autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" style={s.input} />
        <FlatList keyboardShouldPersistTaps="handled" data={required || search ? options : ["", ...options]}
          keyExtractor={item => item} ListEmptyComponent={<Text style={s.muted}>No matches</Text>}
          renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityState={{ selected: value === item }}
            onPress={() => { change(item); setOpen(false); }}
            style={[row, { minHeight: 52, borderBottomColor: colors.separator, borderBottomWidth: StyleSheet.hairlineWidth }]}>
            <Text style={[s.text, { flex: 1 }]}>{item || (label === "Area" ? "All areas" : "All sources")}</Text>
            {item === value && <Text style={{ color: colors.accent }}>✓</Text>}
          </Pressable>} />
      </View>
    </Modal>
  </View>;
}

// Keep the UUID on transport failure. A retry cannot create a second handoff.
export function useTaskSend() {
  const attempts = useRef(new Map<string, string>());
  return (task: TaskSummary, name: string) => {
    const key = task.id + ":" + task.revision;
    Alert.alert("Send to " + name + "?", task.title, [
      { text: "Cancel", style: "cancel" },
      { text: "Send", onPress: async () => {
        const id = attempts.current.get(key) ?? randomUUID();
        attempts.current.set(key, id);
        try {
          const result = await request("/tasks/" + task.id + "/send", "POST", { id, revision: task.revision });
          attempts.current.delete(key);
          Alert.alert("Queued for " + result.agentName, "The relay accepted this task.");
        } catch (error) { Alert.alert("Couldn’t send task", (error as Error).message); }
      } },
    ]);
  };
}
