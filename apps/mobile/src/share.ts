import { File, Paths } from "expo-file-system";
import { shareAsync } from "expo-sharing";

export async function shareReport(name: string, text: string) {
  const file = new File(Paths.cache, `autosec-${name.replace(/[^\p{L}\p{N}-]+/gu, "-")}.txt`);
  file.create({ overwrite: true });
  file.write(text);
  try {
    await shareAsync(file.uri, {
      mimeType: "text/plain",
      UTI: "public.plain-text",
      dialogTitle: "Partager l'historique",
    });
  } finally {
    // The report is in clear: do not leave it behind.
    if (file.exists) file.delete();
  }
}
