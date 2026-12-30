import { EVENT_CATALOG, MODE_LABELS } from "@autosec/protocol";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { memo, useMemo, useState } from "react";
import { Pressable, RefreshControl, SectionList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type Device, loadMore, refresh, select, send, useDevice, useStore } from "../src/store";
import { countMissing, formatDay, formatTime, type Item } from "../src/timeline";
import { Button, Choice, colors, Note, Text, Tower, useTask, Waiting } from "../src/ui";

const FILTERS = [
  ["alerts", "Alertes"],
  ["all", "Tout"],
  ["apps", "Applications"],
  ["devices", "Matériel"],
  ["session", "Session"],
] as const;
type Filter = (typeof FILTERS)[number][0];

export default function Home() {
  const device = useDevice();
  return device ? <DeviceHome key={device.id} device={device} /> : <Welcome />;
}

function Welcome() {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.ink,
        padding: 28,
        paddingTop: top + 28,
        paddingBottom: bottom + 28,
        justifyContent: "flex-end",
        gap: 20,
      }}
    >
      <StatusBar style="light" />
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <Tower light={colors.led} width={210} />
      </View>
      <Text variant="title" color="#fff">
        Sachez quand on touche à votre PC
      </Text>
      <Text color={colors.steelDeep}>
        Installez Autosec sur le PC à surveiller, puis scannez le code qu'il affiche.
      </Text>
      <Button kind="light" label="Scanner le code" onPress={() => router.push("/pair")} />
    </View>
  );
}

const matches = (item: Item, filter: Filter) => {
  if (filter === "all") return true;
  if (filter === "alerts") return item.severity !== "info";
  return !!item.event && EVENT_CATALOG[item.event.type].category === filter;
};

function DeviceHome({ device }: { device: Device }) {
  const { connected, devices } = useStore();
  const [filter, setFilter] = useState<Filter>("alerts");
  const [pulling, setPulling] = useState(false);
  const more = useTask();
  const { bottom } = useSafeAreaInsets();
  const missing = useMemo(() => countMissing(device.items), [device.items]);
  const sections = useMemo(() => {
    const days: { title: string; data: Item[] }[] = [];
    for (const item of device.items) {
      if (!matches(item, filter)) continue;
      const title = formatDay(item.at);
      if (days.at(-1)?.title !== title) days.push({ title, data: [] });
      days.at(-1)?.data.push(item);
    }
    return days;
  }, [device.items, filter]);

  return (
    <SectionList
      style={{ backgroundColor: colors.panel }}
      contentContainerStyle={{ paddingBottom: bottom + 32 }}
      sections={sections}
      keyExtractor={(i) => i.id}
      stickySectionHeadersEnabled={false}
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            setPulling(true);
            void refresh(device.id)
              .catch(() => {})
              .finally(() => setPulling(false));
          }}
        />
      }
      ListHeaderComponent={
        <>
          <Status device={device} />
          <View style={styles.body}>
            {!connected && (
              <Note
                note={{
                  tone: "warning",
                  text: "Le relais ne répond pas. Ce que vous voyez peut être dépassé.",
                }}
              />
            )}
            {missing > 0 && (
              <Note
                note={{
                  tone: "error",
                  text:
                    missing === 1
                      ? "Il manque un événement dans cet historique : il a été perdu ou retiré en route."
                      : `Il manque ${missing} événements dans cet historique : ils ont été perdus ou retirés en route.`,
                }}
              />
            )}
            {devices.length > 1 && (
              <Choice
                label="PC affiché"
                options={devices.map((d) => [d.id, d.name] as const)}
                value={device.id}
                onChange={select}
              />
            )}
            <View style={styles.actions}>
              <View style={{ flex: 1 }}>
                <Button label="Agir à distance" onPress={() => router.push("/controls")} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Réglages" onPress={() => router.push("/settings")} />
              </View>
            </View>
            <Choice
              scroll
              label="Filtrer l'historique"
              options={FILTERS}
              value={filter}
              onChange={setFilter}
            />
          </View>
        </>
      }
      renderSectionHeader={({ section }) => (
        <Text variant="heading" style={styles.day}>
          {section.title}
        </Text>
      )}
      renderItem={({ item }) => <Row item={item} deviceId={device.id} />}
      ListEmptyComponent={
        <Text color={colors.inkSoft} style={styles.padded}>
          {filter === "alerts"
            ? "Aucune alerte. Tant mieux."
            : "Rien pour l'instant. Les événements s'afficheront ici en direct."}
        </Text>
      }
      ListFooterComponent={
        device.more && device.items.length > 0 ? (
          <View style={[styles.padded, { gap: 12 }]}>
            <Button
              label="Voir plus ancien"
              busy={!!more.busy}
              onPress={() => void more.run("more", () => loadMore(device.id))}
            />
            <Note note={more.note} />
          </View>
        ) : undefined
      }
    />
  );
}

function Status({ device }: { device: Device }) {
  const { top } = useSafeAreaInsets();
  const task = useTask();
  const mode = device.state?.mode ?? "disarmed";
  const dark = mode !== "disarmed";
  const text = dark ? "#fff" : colors.ink;
  const lamp = !device.online
    ? colors.steelDeep
    : mode === "lost"
      ? colors.alarm
      : mode === "armed"
        ? colors.led
        : colors.safe;
  const { battery, charging, network } = device.state ?? {};
  const facts = [
    device.online
      ? "En ligne"
      : device.lastSeen
        ? `Hors ligne depuis ${formatDay(device.lastSeen).toLowerCase()} ${formatTime(device.lastSeen)}`
        : "Jamais connecté",
    device.online && network ? `Réseau ${network}` : null,
    battery !== null && battery !== undefined
      ? `Batterie ${Math.round(battery)} %${charging ? ", en charge" : ""}`
      : null,
  ].filter(Boolean);
  return (
    <View
      style={[
        styles.status,
        {
          paddingTop: top + 24,
          backgroundColor: mode === "lost" ? colors.alarm : dark ? colors.ink : colors.steel,
        },
      ]}
    >
      <StatusBar style={dark ? "light" : "dark"} />
      <View style={styles.statusTop}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text variant="bold" color={text}>
            {device.name}
          </Text>
          <Text variant="title" color={text}>
            {MODE_LABELS[mode].replace(/ (?=\S+$)/, "\u00a0")}
          </Text>
          {facts.map((f) => (
            <Text key={f} variant="small" color={text}>
              {f}
            </Text>
          ))}
        </View>
        <Tower light={lamp} width={68} />
      </View>
      <Button
        kind={dark ? "light" : "primary"}
        label={
          mode === "disarmed"
            ? "Activer la surveillance"
            : mode === "lost"
              ? "J'ai retrouvé mon PC"
              : "Mettre en pause"
        }
        busy={!!task.busy}
        onPress={() =>
          void task.run("mode", async () => {
            const delivered = await send(device.id, {
              action: "set_mode",
              mode: mode === "disarmed" ? "armed" : "disarmed",
            });
            if (!delivered)
              throw new Waiting(
                "Le PC est hors ligne. L'ordre lui parviendra s'il revient dans les 2 minutes.",
              );
          })
        }
      />
      <Note note={task.note} />
    </View>
  );
}

const Row = memo(function Row({ item, deviceId }: { item: Item; deviceId: string }) {
  const serious = item.severity === "critical";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/entry/[id]", params: { id: item.id, device: deviceId } })}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.steel }]}
    >
      <Text variant="small" style={styles.time}>
        {formatTime(item.at)}
      </Text>
      <View style={{ flex: 1 }}>
        <Text
          variant={item.severity === "info" ? "body" : "bold"}
          color={serious ? colors.alarm : colors.ink}
        >
          {item.title}
        </Text>
        {!!item.event?.detail && (
          <Text variant="small" numberOfLines={2}>
            {item.event.detail}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  status: { padding: 20, paddingBottom: 24, gap: 22 },
  statusTop: { flexDirection: "row", alignItems: "center", gap: 16 },
  body: { padding: 20, gap: 16 },
  actions: { flexDirection: "row", gap: 10 },
  day: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 6 },
  padded: { padding: 20 },
  row: { flexDirection: "row", gap: 14, paddingHorizontal: 20, paddingVertical: 10, minHeight: 48 },
  time: { width: 46, lineHeight: 24, fontVariant: ["tabular-nums"] },
});
