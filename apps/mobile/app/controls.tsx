import type { CommandAction } from "@autosec/protocol";
import * as Haptics from "expo-haptics";
import { Redirect } from "expo-router";
import { useState } from "react";
import { Platform, TextInput, View } from "react-native";
import { send, useDevice } from "../src/store";
import { Button, colors, fonts, Note, Screen, Section, useTask, Waiting } from "../src/ui";

export default function Controls() {
  const device = useDevice();
  const { busy, note, run } = useTask();
  const [asking, setAsking] = useState<"lost" | "shutdown" | null>(null);
  const [message, setMessage] = useState("");
  if (!device) return <Redirect href="/" />;

  const act = (command: CommandAction, done: string) =>
    run(command.action, async () => {
      if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const delivered = await send(device.id, command);
      setAsking(null);
      if (delivered) return done;
      throw new Waiting(
        command.action === "set_mode" && command.mode === "lost"
          ? "Le PC est hors ligne. Il passera en mode volé dès qu'il se connectera, pendant 90 jours."
          : "Le PC est hors ligne. L'ordre expire dans 2 minutes.",
      );
    });
  const button = (label: string, command: CommandAction, done: string) => (
    <Button label={label} busy={busy === command.action} onPress={() => void act(command, done)} />
  );

  return (
    <Screen>
      <Note note={note} />
      <Section title="Tout de suite">
        {button(
          "Verrouiller l'écran",
          { action: "lock" },
          "Ordre envoyé. La confirmation arrive dans l'historique.",
        )}
        {button(
          "Prendre une photo",
          { action: "photo" },
          "La photo arrive dans l'historique. Le voyant de la caméra s'allume sur le PC.",
        )}
        {button("Localiser le PC", { action: "locate" }, "La position arrive dans l'historique.")}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            {button("Sonner 30 s", { action: "siren", seconds: 30 }, "La sirène sonne au volume maximal.")}
          </View>
          <View style={{ flex: 1 }}>
            {button("Couper le son", { action: "siren_stop" }, "Sirène coupée.")}
          </View>
        </View>
        {asking === "shutdown" ? (
          <>
            <Note
              note={{
                tone: "warning",
                text: "Le travail non enregistré sera perdu, et vous ne pourrez plus agir tant que le PC reste éteint.",
              }}
            />
            <Button
              kind="danger"
              label="Oui, éteindre"
              busy={busy === "shutdown"}
              onPress={() => void act({ action: "shutdown" }, "Le PC s'éteint.")}
            />
            <Button label="Annuler" onPress={() => setAsking(null)} />
          </>
        ) : (
          <Button label="Éteindre le PC" onPress={() => setAsking("shutdown")} />
        )}
      </Section>
      <Section title="Écrire à la personne devant l'écran">
        <TextInput
          accessibilityLabel="Message"
          value={message}
          onChangeText={setMessage}
          maxLength={300}
          multiline
          placeholder="Ce PC est suivi. Rappelez-moi au 06…"
          placeholderTextColor={colors.inkSoft}
          style={{
            minHeight: 90,
            borderWidth: 1.5,
            borderColor: colors.steelDeep,
            borderRadius: 8,
            backgroundColor: "#fff",
            padding: 14,
            fontFamily: fonts.body,
            fontSize: 17,
            color: colors.ink,
            textAlignVertical: "top",
          }}
        />
        <Button
          label="Afficher en plein écran"
          disabled={!message.trim()}
          busy={busy === "message"}
          onPress={() => void act({ action: "message", text: message.trim() }, "Message affiché sur le PC.")}
        />
      </Section>
      {device.state?.mode !== "lost" && (
        <Section
          title="On m'a volé ce PC"
          about="L'écran se verrouille et affiche votre message. Chaque événement vous est notifié et la position part régulièrement. L'ordre attend le PC 90 jours s'il est éteint."
        >
          {asking === "lost" ? (
            <>
              <Button
                kind="danger"
                label="Oui, il a été volé"
                busy={busy === "set_mode"}
                onPress={() =>
                  void act(
                    { action: "set_mode", mode: "lost", ...(message.trim() && { message: message.trim() }) },
                    "Mode volé activé. Portez plainte et joignez l'historique, exportable dans Réglages.",
                  )
                }
              />
              <Button label="Annuler" onPress={() => setAsking(null)} />
            </>
          ) : (
            <Button kind="danger" label="Déclarer le PC volé" onPress={() => setAsking("lost")} />
          )}
        </Section>
      )}
    </Screen>
  );
}
