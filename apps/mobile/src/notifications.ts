import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    // The live connection already shows new events; only a serious one deserves a sound while the app is open.
    handleNotification: async (n) => {
      const channel = (n.request.trigger as { channelId?: string } | null)?.channelId;
      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: channel !== "activity",
        shouldSetBadge: false,
      };
    },
  });
}

/** Asks for permission and returns the address the relay sends notifications to. */
export async function requestExpoToken(): Promise<string> {
  if (Platform.OS === "web" || !Device.isDevice)
    throw new Error("Les notifications demandent un vrai téléphone.");
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("critical", {
      name: "Intrusions",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400, 200, 400],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
    await Notifications.setNotificationChannelAsync("activity", {
      name: "Activité",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) throw new Error("Autorisez les notifications d'Autosec dans les réglages du téléphone.");
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId)
    throw new Error("Cette version n'est pas reliée à un projet Expo. Choisissez ntfy, ou voyez le README.");
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

export function onNotificationOpened(open: (deviceId: string, entryId: string) => void) {
  if (Platform.OS === "web") return () => {};
  const handle = (response: Notifications.NotificationResponse | null) => {
    const data = response?.notification.request.content.data as
      | { deviceId?: string; entryId?: string }
      | undefined;
    if (data?.deviceId && data.entryId) open(data.deviceId, data.entryId);
  };
  handle(Notifications.getLastNotificationResponse());
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
