import "@fontsource-variable/familjen-grotesk";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@autosec/theme/theme.css";
import "./site.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

const title = "Autosec : sachez quand on touche à votre PC";
const description =
  "Votre téléphone sonne dès que quelqu'un allume votre PC, y branche une clé USB ou le débranche. Pour Windows, macOS et Linux, chiffré de bout en bout.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3100"),
  title,
  description,
  openGraph: { title, description, type: "website", locale: "fr_FR" },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#14183d" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
