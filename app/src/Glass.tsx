import { requireNativeView } from "expo";
import { Platform, StyleSheet, View, type ViewProps } from "react-native";
import { colors } from "./theme";

const Material = Platform.OS === "ios" ? requireNativeView<ViewProps>("AgentNative") : null;

export function Glass({ children, style }: ViewProps) {
  return (
    <View style={[{ borderRadius: 32, backgroundColor: Material ? undefined : colors.surface }, style]}>
      {Material && <Material pointerEvents="none" style={StyleSheet.absoluteFill} />}
      {children}
    </View>
  );
}
