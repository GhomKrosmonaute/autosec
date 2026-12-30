import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { requestExpoToken } from "../src/notifications";
import { pair, setPush, useStore } from "../src/store";
import { Button, colors, fonts, Note, Screen, Section, Text, useTask } from "../src/ui";

/** Also opened by an autosec://pair link, which arrives as r, c, k and n. */
export default function Pair() {
  const params = useLocalSearchParams<{ r?: string; c?: string; k?: string; n?: string }>();
  const fromLink =
    params.r && params.c && params.k && params.n
      ? `autosec://pair?${(["r", "c", "k", "n"] as const).map((p) => `${p}=${encodeURIComponent(params[p] as string)}`).join("&")}`
      : "";
  const [permission, ask] = useCameraPermissions();
  const [text, setText] = useState(fromLink);
  const { busy, note, run } = useTask();
  const { settings } = useStore();
  const scanning = useRef(false);

  const link = (code: string) =>
    run("pair", async () => {
      await pair(code);
      // Keeps the chosen channel, and registers it on a relay this phone did not know yet.
      const choice = settings.push === "none" ? "expo" : settings.push;
      await setPush(
        choice,
        choice === "expo" ? await requestExpoToken().catch(() => undefined) : undefined,
      ).catch(() => {});
      router.dismissTo("/");
    });

  return (
    <Screen>
      <Section about="Sur le PC, ouvrez Autosec, puis Téléphones, et affichez le code.">
        {permission?.granted ? (
          <View style={styles.camera}>
            <CameraView
              style={StyleSheet.absoluteFill}
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={({ data }) => {
                if (scanning.current) return;
                scanning.current = true;
                // A short pause after a failure, or the same wrong code would be retried on every frame.
                void link(data).finally(() =>
                  setTimeout(() => {
                    scanning.current = false;
                  }, 2000),
                );
              }}
            />
          </View>
        ) : (
          <Button
            kind="primary"
            label="Scanner avec la caméra"
            onPress={() =>
              void run("camera", async () => {
                if (!(await ask()).granted)
                  throw new Error(
                    "La caméra est bloquée. Autorisez-la dans les réglages du téléphone, ou collez le lien ci-dessous.",
                  );
              })
            }
          />
        )}
        <Note note={note} />
      </Section>
      <Section title="Ou collez le lien">
        <TextInput
          accessibilityLabel="Lien de liaison"
          value={text}
          onChangeText={setText}
          placeholder="autosec://pair…"
          placeholderTextColor={colors.inkSoft}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
        />
        <Button
          label="Relier ce PC"
          busy={busy === "pair"}
          disabled={!text.trim()}
          onPress={() => void link(text)}
        />
      </Section>
      <Text variant="small">Le lien contient la clé de vos alertes. Ne l'envoyez pas par messagerie.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  camera: { aspectRatio: 1, borderRadius: 8, overflow: "hidden", backgroundColor: colors.ink },
  input: {
    minHeight: 50,
    borderWidth: 1.5,
    borderColor: colors.steelDeep,
    borderRadius: 8,
    backgroundColor: "#fff",
    paddingHorizontal: 14,
    fontFamily: fonts.body,
    fontSize: 17,
    color: colors.ink,
  },
});
