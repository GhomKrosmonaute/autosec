import { isIP } from "node:net";

/** Plain http is accepted only at home: device tokens travel in the headers. */
export function relayAddress(input: string): string {
  let url: URL;
  try {
    url = new URL(input.includes("://") ? input : `https://${input}`);
  } catch {
    throw new Error("Cette adresse n'est pas valide. Exemple : https://relais.exemple.fr");
  }
  const host = url.hostname;
  const isPrivate =
    host === "localhost" ||
    host.endsWith(".local") ||
    (isIP(host) === 4 &&
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(
        host,
      ));
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isPrivate))
    throw new Error("Utilisez une adresse en https, sauf sur votre réseau local.");
  return url.origin;
}
