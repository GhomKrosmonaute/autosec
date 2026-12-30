import {
  AtkinsonHyperlegibleNext_400Regular,
  AtkinsonHyperlegibleNext_600SemiBold,
} from "@expo-google-fonts/atkinson-hyperlegible-next";
import { FamiljenGrotesk_700Bold } from "@expo-google-fonts/familjen-grotesk";
import { useFonts } from "expo-font";
import * as LocalAuthentication from "expo-local-authentication";
import { router, Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { onNotificationOpened } from "../src/notifications";
import { connect, disconnect, load, useStore } from "../src/store";
import { Button, colors, fonts, Text, Tower } from "../src/ui";

void SplashScreen.preventAutoHideAsync();
/** Long enough to answer a message, short enough for a phone left on a table. */
const RELOCK_MS = 60_000;

export default function Layout() {
  const [fontsReady, fontError] = useFonts({
    AtkinsonHyperlegibleNext_400Regular,
    AtkinsonHyperlegibleNext_600SemiBold,
    FamiljenGrotesk_700Bold,
  });
  const { ready, settings } = useStore();
  const loaded = ready && (fontsReady || !!fontError);
  const [open, setOpen] = useState(false);
  const leftAt = useRef(0);
  const locked = settings.biometrics && !open && Platform.OS !== "web";

  const unlock = useCallback(async () => {
    const { success } = await LocalAuthentication.authenticateAsync({
      promptMessage: "Ouvrir Autosec",
      cancelLabel: "Annuler",
    });
    if (success) setOpen(true);
  }, []);

  useEffect(() => {
    void load();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        leftAt.current = Date.now();
        disconnect();
      }
      if (next === "active") {
        if (leftAt.current && Date.now() - leftAt.current > RELOCK_MS) setOpen(false);
        connect();
      }
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (loaded) void SplashScreen.hideAsync();
  }, [loaded]);
  useEffect(() => {
    if (loaded && locked) void unlock();
  }, [loaded, locked, unlock]);
  useEffect(() => {
    if (!loaded || locked) return;
    return onNotificationOpened((device, id) =>
      router.push({ pathname: "/entry/[id]", params: { id, device } }),
    );
  }, [loaded, locked]);

  if (!loaded) return null;
  if (locked)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.ink,
          justifyContent: "center",
          padding: 28,
          gap: 24,
          alignItems: "flex-start",
        }}
      >
        <StatusBar style="light" />
        <Tower light={colors.led} />
        <Text variant="title" color="#fff">
          Autosec est verrouillé
        </Text>
        <Button kind="light" label="Déverrouiller" onPress={() => void unlock()} />
      </View>
    );
  return (
    <>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.panel },
          headerShadowVisible: false,
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: fonts.display, fontSize: 19 },
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: colors.panel },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="pair" options={{ title: "Relier un PC" }} />
        <Stack.Screen name="controls" options={{ title: "Agir à distance" }} />
        <Stack.Screen name="rules" options={{ title: "Alertes" }} />
        <Stack.Screen name="settings" options={{ title: "Réglages" }} />
        <Stack.Screen name="entry/[id]" options={{ title: "" }} />
      </Stack>
    </>
  );
}
