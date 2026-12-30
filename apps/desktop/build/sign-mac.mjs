import { execFileSync } from "node:child_process";
import { join } from "node:path";

const UNIVERSAL = 4;

/** Apple chips refuse to start an app without a signature. Without a certificate, an ad-hoc one is enough. */
export default function signMac({ electronPlatformName, arch, appOutDir, packager }) {
  if (electronPlatformName !== "darwin" || arch !== UNIVERSAL) return;
  const app = join(appOutDir, `${packager.appInfo.productFilename}.app`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
}
