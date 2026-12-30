import { screenLayout } from "./layout";
import { useWindowDimensions, DynamicColorIOS, Platform, StyleSheet } from "react-native";
const adaptive = (light: string, dark: string) => Platform.OS === "ios" ? DynamicColorIOS({ light, dark }) : light;
export function useScreenLayout() {
  const { width, fontScale } = useWindowDimensions();
  return screenLayout(width, fontScale);
}

export const colors = {
  background: adaptive("#F4F4F3", "#101011"),
  surface: adaptive("#FFFFFF", "#202021"),
  label: adaptive("#202021", "#F4F4F3"),
  secondary: adaptive("#59595B", "#BDBDBF"),
  accent: adaptive("#303032", "#EBEBEC"),
  separator: adaptive("#DEDEDE", "#404042"),
  danger: adaptive("#C62828", "#FF6961"),
};
export const styles = StyleSheet.create({
 page: { flex: 1, backgroundColor: colors.background },
 content: { padding: 20, gap: 16, paddingBottom: 56 },
 card: { backgroundColor: colors.surface, borderRadius: 22, padding: 20, gap: 10 },
 largeTitle: { fontSize: 34, fontWeight: "700", letterSpacing: -0.8, color: colors.label },
 title: { fontSize: 22, fontWeight: "600", letterSpacing: -0.5, color: colors.label },
 text: { fontSize: 17, lineHeight: 25, color: colors.label },
 muted: { fontSize: 13, lineHeight: 19, color: colors.secondary },
 section: { fontSize: 13, fontWeight: "500", letterSpacing: 0.7, color: colors.secondary, marginLeft: 4, marginTop: 12 },
 button: { backgroundColor: colors.accent, padding: 16, minHeight: 52, borderRadius: 16, alignItems: "center" },
 buttonText: { fontWeight: "600", fontSize: 17, textAlign: "center", color: colors.surface },
 input: { backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.separator, padding: 16, color: colors.label, fontSize: 17, borderRadius: 12 },
 error: { color: colors.danger, fontSize: 14, lineHeight: 21 },
});
