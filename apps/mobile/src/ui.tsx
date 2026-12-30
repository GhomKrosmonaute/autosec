import { colors } from "@autosec/theme";
import { type ReactNode, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text as RNText,
  ScrollView,
  StyleSheet,
  Switch,
  type TextProps,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Rect } from "react-native-svg";

export { colors };
export const fonts = {
  display: "FamiljenGrotesk_700Bold",
  body: "AtkinsonHyperlegibleNext_400Regular",
  bold: "AtkinsonHyperlegibleNext_600SemiBold",
};

const variants = StyleSheet.create({
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34 },
  heading: { fontFamily: fonts.display, fontSize: 21, lineHeight: 26 },
  body: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24 },
  bold: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 24 },
  small: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.inkSoft },
});
export function Text({
  variant = "body",
  color,
  style,
  ...rest
}: TextProps & { variant?: keyof typeof variants; color?: string }) {
  return (
    <RNText
      accessibilityRole={variant === "title" || variant === "heading" ? "header" : undefined}
      {...rest}
      style={[{ color: colors.ink }, variants[variant], color ? { color } : null, style]}
    />
  );
}

export function Screen({ children }: { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.panel }}
      contentContainerStyle={{
        padding: 20,
        paddingBottom: bottom + 40,
        gap: 36,
        width: "100%",
        maxWidth: 640,
        alignSelf: "center",
      }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function Section({ title, about, children }: { title?: string; about?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      {title && <Text variant="heading">{title}</Text>}
      {about && <Text color={colors.inkSoft}>{about}</Text>}
      {children}
    </View>
  );
}

type Kind = "primary" | "plain" | "danger" | "light";
const looks: Record<Kind, { bg: string; border: string; text: string }> = {
  primary: { bg: colors.cobalt, border: colors.cobalt, text: "#fff" },
  plain: { bg: "#fff", border: colors.steelDeep, text: colors.ink },
  danger: { bg: colors.alarm, border: colors.alarm, text: "#fff" },
  light: { bg: "#fff", border: "#fff", text: colors.ink },
};
export function Button({
  label,
  kind = "plain",
  busy,
  disabled,
  onPress,
}: {
  label: string;
  kind?: Kind;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const look = looks[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: look.bg, borderColor: look.border, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 },
      ]}
    >
      {/* The label keeps its place so the button does not change size. */}
      <Text variant="bold" color={look.text} style={{ textAlign: "center", opacity: busy ? 0 : 1 }}>
        {label}
      </Text>
      {busy && <ActivityIndicator style={StyleSheet.absoluteFill} color={look.text} />}
    </Pressable>
  );
}

/** The order left, but the PC is not there to receive it. */
export class Waiting extends Error {}
type Notice = { text: string; tone: "ok" | "warning" | "error" };
const tones = { ok: colors.safeSoft, warning: colors.ledSoft, error: colors.alarmSoft };

/** Runs a request and shows its outcome where it was asked. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Notice | null>(null);
  return {
    busy,
    note,
    async run(name: string, task: () => Promise<unknown>) {
      setBusy(name);
      setNote(null);
      try {
        const text = await task();
        if (typeof text === "string" && text) setNote({ text, tone: "ok" });
      } catch (e) {
        setNote({ text: (e as Error).message, tone: e instanceof Waiting ? "warning" : "error" });
      } finally {
        setBusy(null);
      }
    },
  };
}
export function Note({ note }: { note: Notice | null }) {
  if (!note) return null;
  return (
    <View accessibilityLiveRegion="polite" style={[styles.note, { backgroundColor: tones[note.tone] }]}>
      <Text>{note.text}</Text>
    </View>
  );
}

export function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text>{label}</Text>
        {hint && <Text variant="small">{hint}</Text>}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.cobalt, false: colors.steelDeep }}
        thumbColor="#fff"
        {...({ activeThumbColor: "#fff" } as object)}
      />
    </View>
  );
}

export function Choice<T extends string>({
  options,
  value,
  onChange,
  label,
  scroll,
}: {
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  /** One line that slides, instead of wrapping. */
  scroll?: boolean;
}) {
  const row = (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.choice, scroll && { flexWrap: "nowrap", paddingHorizontal: 20 }]}
    >
      {options.map(([id, text]) => {
        const on = id === value;
        return (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(id)}
            style={[styles.option, on && { backgroundColor: colors.ink, borderColor: colors.ink }]}
          >
            <Text variant="small" color={on ? "#fff" : colors.ink}>
              {text}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
  if (!scroll) return row;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }}>
      {row}
    </ScrollView>
  );
}

export function Tower({ light, width = 64 }: { light: string; width?: number }) {
  return (
    <Svg
      width={width}
      height={width * 1.58}
      viewBox="0 0 120 190"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Rect width="120" height="184" rx="9" fill={colors.panel} />
      <Rect x="14" y="16" width="92" height="17" rx="3" fill={colors.steelDeep} />
      <Rect x="14" y="40" width="92" height="17" rx="3" fill={colors.steelDeep} />
      <Rect x="18" y="182" width="20" height="7" rx="2" fill={colors.inkSoft} />
      <Rect x="82" y="182" width="20" height="7" rx="2" fill={colors.inkSoft} />
      {[0, 1, 2, 3].map((i) => (
        <Rect key={i} x="40" y={156 + i * 6} width="40" height="2.5" rx="1" fill={colors.steelDeep} />
      ))}
      <Circle cx="60" cy="118" r="28" fill={colors.steel} />
      <Circle cx="60" cy="118" r="18" fill={light} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 50,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderWidth: 1.5,
    borderRadius: 8,
    justifyContent: "center",
  },
  note: { padding: 14, borderRadius: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: 48 },
  choice: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.steelDeep,
    backgroundColor: "#fff",
  },
});
