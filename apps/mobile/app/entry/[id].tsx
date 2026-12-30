import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Linking, Platform, View } from "react-native";
import { refresh, send, useDevice } from "../../src/store";
import { formatDay, formatTime } from "../../src/timeline";
import { Button, colors, Note, Screen, Section, Text, useTask, Waiting } from "../../src/ui";

export default function Entry() {
  const { id, device: deviceId } = useLocalSearchParams<{ id: string; device: string }>();
  const device = useDevice(deviceId);
  const { busy, note, run } = useTask();
  const [searched, setSearched] = useState(false);
  const [ratio, setRatio] = useState(4 / 3);
  const item = device?.items.find((i) => i.id === id);
  const known = !!device;
  useEffect(() => {
    // Opened from a notification, before the history was loaded.
    if (known && !item)
      void refresh(deviceId)
        .catch(() => {})
        .finally(() => setSearched(true));
  }, [known, item, deviceId]);

  if (!device || !item)
    return (
      <Screen>
        <Text>{!device || searched ? "Cet événement n'est plus dans l'historique." : "Chargement…"}</Text>
      </Screen>
    );
  const { event } = item;
  const data = event?.data ?? {};
  const { latitude, longitude } = data;
  const image = event?.image;
  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <Text variant="title" color={item.severity === "critical" ? colors.alarm : colors.ink}>
          {item.title}
        </Text>
        <Text color={colors.inkSoft}>
          {formatDay(item.at)} à {formatTime(item.at)}, sur {device.name}
        </Text>
      </View>
      {!!event?.detail && <Text>{event.detail}</Text>}
      {item.kind === "unreadable" && (
        <Text>
          Ce message n'a pas été chiffré avec la clé de votre PC, ou il a été modifié en route. Vérifiez votre
          relais.
        </Text>
      )}
      {item.title === "Connexion coupée sans prévenir" && (
        <Text>Le PC a perdu le réseau, le courant, ou quelqu'un a coupé Autosec de force.</Text>
      )}
      {image && (
        <Image
          accessibilityLabel="Photo prise par la caméra du PC"
          source={{ uri: `data:image/jpeg;base64,${image}` }}
          onLoad={(e) => {
            const s = e.nativeEvent.source;
            if (s?.width) setRatio(s.width / s.height);
          }}
          style={{ width: "100%", aspectRatio: ratio, borderRadius: 8, backgroundColor: colors.steel }}
        />
      )}
      {latitude !== undefined && longitude !== undefined && (
        <Section
          about={`Calculée depuis l'adresse IP ${data.ip} : c'est la ville ou le fournisseur d'accès, pas une adresse. La police peut identifier l'abonné avec cette IP.`}
        >
          <Button
            label="Voir sur la carte"
            onPress={() =>
              void Linking.openURL(
                Platform.OS === "ios"
                  ? `https://maps.apple.com/?ll=${latitude},${longitude}&z=11`
                  : `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=11/${latitude}/${longitude}`,
              )
            }
          />
        </Section>
      )}
      {event?.type === "habit.anomaly" && (
        <Section
          about={`Suspicion ${data.suspicion} sur 100, ${data.model ? `jugée par ${data.model}` : "d'après les statistiques seules"}.`}
        >
          <Button
            label="C'était moi"
            busy={busy === "trust"}
            disabled={note?.tone === "ok"}
            onPress={() =>
              void run("trust", async () => {
                const delivered = await send(device.id, {
                  action: "trust_activity",
                  windowId: String(data.windowId),
                });
                if (!delivered) throw new Waiting("Le PC est hors ligne. Réessayez quand il sera revenu.");
                return "Compris. Autosec l'ajoute à vos habitudes.";
              })
            }
          />
        </Section>
      )}
      <Note note={note} />
    </Screen>
  );
}
