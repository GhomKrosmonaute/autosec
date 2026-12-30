import type { CommandAction, Previews } from "@autosec/protocol";
import * as LocalAuthentication from "expo-local-authentication";
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { Linking, Platform } from "react-native";
import { requestExpoToken } from "../src/notifications";
import { shareReport } from "../src/share";
import {
  clearHistory,
  type PushChoice,
  saveSettings,
  send,
  setPush,
  unlink,
  useDevice,
  useStore,
} from "../src/store";
import { report } from "../src/timeline";
import { Button, Choice, Note, Screen, Section, Text, Toggle, useTask, Waiting } from "../src/ui";

const CHANNELS = [
  ["expo", "Notifications Autosec"],
  ["ntfy", "ntfy"],
  ["none", "Aucune"],
] as const satisfies readonly (readonly [PushChoice, string])[];
const PREVIEWS = [
  ["none", "Rien de précis"],
  ["type", "Le type"],
  ["full", "Le détail"],
] as const satisfies readonly (readonly [Previews, string])[];
const clock = (m: number) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;

export default function Settings() {
  const device = useDevice();
  const { settings } = useStore();
  const push = useTask();
  const pc = useTask();
  const danger = useTask();
  const [asking, setAsking] = useState<"clear" | "unlink" | null>(null);
  if (!device) return <Redirect href="/" />;
  const s = device.state;
  const options = (o: Omit<Extract<CommandAction, { action: "set_options" }>, "action">) =>
    pc.run("options", async () => {
      if (!(await send(device.id, { action: "set_options", ...o })))
        throw new Waiting(
          "Le PC est hors ligne : ce réglage est abandonné s'il ne revient pas dans les 2 minutes.",
        );
    });

  return (
    <Screen>
      <Section title="Recevoir les alertes">
        <Choice
          label="Canal des notifications"
          options={CHANNELS}
          value={settings.push}
          onChange={(choice) =>
            void push.run("push", async () =>
              setPush(choice, choice === "expo" ? await requestExpoToken() : undefined),
            )
          }
        />
        {settings.push === "ntfy" && (
          <>
            <Text variant="small">
              Installez l'application ntfy et abonnez-vous à ce sujet. Gardez-le secret : qui le connaît lit
              vos notifications.
            </Text>
            <Text variant="bold" selectable>
              {settings.ntfyTopic}
            </Text>
            <Button
              label="Ouvrir ntfy"
              onPress={() =>
                void Linking.openURL(`ntfy://ntfy.sh/${settings.ntfyTopic}`).catch(() =>
                  Linking.openURL("https://ntfy.sh"),
                )
              }
            />
          </>
        )}
        <Note note={push.note} />
        <Button label="Choisir ce qui me notifie" onPress={() => router.push("/rules")} />
      </Section>

      {Platform.OS !== "web" && (
        <Section title="Protéger cette application">
          <Toggle
            label="Demander mon visage, mon empreinte ou mon code"
            value={settings.biometrics}
            onChange={(on) =>
              void danger.run("lock", async () => {
                if (
                  on &&
                  (await LocalAuthentication.getEnrolledLevelAsync()) ===
                    LocalAuthentication.SecurityLevel.NONE
                )
                  throw new Error("Ce téléphone n'a pas de verrouillage. Ajoutez-en un dans ses réglages.");
                const { success } = await LocalAuthentication.authenticateAsync({
                  promptMessage: "Confirmez que c'est vous",
                });
                if (success) await saveSettings({ biometrics: on });
              })
            }
          />
        </Section>
      )}

      {s && (
        <Section title={`Sur ${device.name}`}>
          <Toggle
            label="Surveiller quand l'écran est verrouillé"
            value={s.armOnLock}
            onChange={(armOnLock) => void options({ armOnLock })}
          />
          <Toggle
            label="Surveiller à heures fixes"
            hint={`De ${clock(s.schedule.from)} à ${clock(s.schedule.to)}. Les heures se règlent sur le PC.`}
            value={s.schedule.enabled}
            onChange={(enabled) => void options({ schedule: { ...s.schedule, enabled } })}
          />
          <Toggle
            label="Analyser mes habitudes"
            hint={
              !s.habits.enabled
                ? "L'analyse reste sur le PC."
                : s.habits.days < s.habits.daysNeeded
                  ? `Apprentissage : ${s.habits.days} jour(s) sur ${s.habits.daysNeeded}.`
                  : s.habits.llmReady
                    ? `Avec le modèle ${s.habits.model}.`
                    : "Statistiques seules : Ollama ne répond pas."
            }
            value={s.habits.enabled}
            onChange={(habits) => void options({ habits })}
          />
          <Text>Texte des notifications</Text>
          <Choice
            label="Texte des notifications"
            options={PREVIEWS}
            value={s.previews}
            onChange={(previews) => void options({ previews })}
          />
          <Text variant="small">
            {s.os}.{" "}
            {s.sentinel
              ? "Surveillé dès l'allumage."
              : "Surveillé seulement après l'ouverture de session : installez le service sur le PC."}
          </Text>
          <Note note={pc.note} />
        </Section>
      )}

      <Section
        title="Historique"
        about="Le relais garde 30 jours par défaut. Exportez avant de porter plainte."
      >
        <Button
          label="Exporter en texte"
          disabled={!device.items.length}
          onPress={() =>
            void danger.run("export", () => shareReport(device.name, report(device.name, device.items)))
          }
        />
        {device.more && (
          <Text variant="small">
            L'export contient ce qui est chargé. Pour aller plus loin, touchez « Voir plus ancien » dans
            l'historique.
          </Text>
        )}
        {asking === "clear" ? (
          <>
            <Button
              kind="danger"
              label="Oui, effacer pour tous les téléphones"
              busy={danger.busy === "clear"}
              onPress={() =>
                void danger.run("clear", async () => {
                  await clearHistory(device.id);
                  setAsking(null);
                  return "Historique effacé.";
                })
              }
            />
            <Button label="Annuler" onPress={() => setAsking(null)} />
          </>
        ) : (
          <Button label="Effacer l'historique" onPress={() => setAsking("clear")} />
        )}
      </Section>

      <Section title="PC reliés">
        <Button label="Relier un autre PC" onPress={() => router.push("/pair")} />
        {asking === "unlink" ? (
          <>
            <Button
              kind="danger"
              label={`Oui, détacher ${device.name}`}
              busy={danger.busy === "unlink"}
              onPress={() =>
                void danger.run("unlink", async () => {
                  await unlink(device.id);
                  router.dismissTo("/");
                })
              }
            />
            <Button label="Annuler" onPress={() => setAsking(null)} />
          </>
        ) : (
          <Button label={`Détacher ${device.name}`} onPress={() => setAsking("unlink")} />
        )}
        <Note note={danger.note} />
      </Section>
    </Screen>
  );
}
