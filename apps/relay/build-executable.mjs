// Builds the relay as one executable for the current system, Node included. Needs Node 26 or later.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildSync } from "esbuild";

const os = { win32: "win", darwin: "mac" }[process.platform] ?? process.platform;
const output = `dist/bin/Autosec-relais-${os}${os === "mac" ? `-${process.arch}` : ""}${os === "win" ? ".exe" : ""}`;

mkdirSync("dist/bin", { recursive: true });
buildSync({
  entryPoints: ["src/main.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  outfile: "dist/bin/relay.cjs",
});
writeFileSync(
  "dist/bin/sea.json",
  JSON.stringify({ main: "dist/bin/relay.cjs", output, disableExperimentalSEAWarning: true }),
);
execFileSync(process.execPath, ["--build-sea", "dist/bin/sea.json"], { stdio: "inherit" });
if (os === "mac") execFileSync("codesign", ["--force", "--sign", "-", output], { stdio: "inherit" });
console.log(output);
