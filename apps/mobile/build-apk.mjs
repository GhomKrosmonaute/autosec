// Builds the Android app as one APK, signed with the release key given in the environment.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { ANDROID_HOME, ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD } = process.env;
if (!ANDROID_HOME) throw new Error("ANDROID_HOME is not set.");
if (!ANDROID_KEYSTORE_BASE64 || !ANDROID_KEYSTORE_PASSWORD)
  throw new Error("ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD are not set.");

const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: "inherit" });
run("pnpm", ["exec", "expo", "prebuild", "--platform", "android", "--no-install"]);
run(
  "./gradlew",
  ["assembleRelease", "--no-daemon", "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a"],
  "android",
);

// Expo signs with a debug key that everybody has: replace that signature with ours.
const tools = join(ANDROID_HOME, "build-tools");
const latest = readdirSync(tools)
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
  .at(-1);
const secret = mkdtempSync(join(tmpdir(), "autosec-"));
try {
  const keystore = join(secret, "release.p12");
  writeFileSync(keystore, Buffer.from(ANDROID_KEYSTORE_BASE64, "base64"), { mode: 0o600 });
  mkdirSync("build", { recursive: true });
  run(join(tools, latest, "apksigner"), [
    "sign",
    "--ks",
    keystore,
    "--ks-pass",
    "env:ANDROID_KEYSTORE_PASSWORD",
    "--out",
    "build/Autosec-android.apk",
    "android/app/build/outputs/apk/release/app-release.apk",
  ]);
} finally {
  rmSync(secret, { recursive: true, force: true });
}
