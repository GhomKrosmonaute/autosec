import {
  CATEGORY_LABELS,
  type Category,
  EVENT_CATALOG,
  EVENT_TYPES,
  type NotifyPolicy,
} from "@autosec/protocol";
import { Redirect } from "expo-router";
import { View } from "react-native";
import { send, useDevice } from "../src/store";
import { Choice, Note, Screen, Section, Text, useTask, Waiting } from "../src/ui";

const POLICIES = [
  ["off", "Jamais"],
  ["armed", "Si active"],
  ["always", "Toujours"],
] as const satisfies readonly (readonly [NotifyPolicy, string])[];

export default function Rules() {
  const device = useDevice();
  const { note, run } = useTask();
  if (!device) return <Redirect href="/" />;
  if (!device.state)
    return (
      <Screen>
        <Text>Ces réglages s'afficheront quand le PC se sera connecté une première fois.</Text>
      </Screen>
    );
  const { policies } = device.state;
  return (
    <Screen>
      <Section about="« Si active » : seulement quand la surveillance est active. Tout reste enregistré dans l'historique.">
        <Note note={note} />
      </Section>
      {(Object.keys(CATEGORY_LABELS) as Category[]).map((category) => (
        <Section key={category} title={CATEGORY_LABELS[category]}>
          {EVENT_TYPES.filter((t) => EVENT_CATALOG[t].category === category).map((type) => (
            <View key={type} style={{ gap: 8, paddingBottom: 10 }}>
              <Text>{EVENT_CATALOG[type].label}</Text>
              <Choice
                label={EVENT_CATALOG[type].label}
                options={POLICIES}
                value={policies[type] ?? EVENT_CATALOG[type].notify}
                onChange={(notify) =>
                  void run(type, async () => {
                    if (!(await send(device.id, { action: "set_policy", type, notify })))
                      throw new Waiting(
                        "Le PC est hors ligne : ce réglage est abandonné s'il ne revient pas dans les 2 minutes.",
                      );
                  })
                }
              />
            </View>
          ))}
        </Section>
      ))}
    </Screen>
  );
}
