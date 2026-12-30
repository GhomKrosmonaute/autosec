#!/usr/bin/env node
import { networkInterfaces } from "node:os";
import { loadConfig } from "./config";
import { buildServer } from "./server";

// A function and not top-level await: the standalone executable is built from CommonJS.
async function main() {
  const config = loadConfig();
  const app = await buildServer(config);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void app.close().then(() => process.exit(0)));
  }
  await app.listen({ port: config.port, host: config.host });
  if (process.stdout.isTTY) {
    const addresses = Object.values(networkInterfaces())
      .flatMap((list) => list ?? [])
      .filter((a) => a.family === "IPv4" && !a.internal)
      .map((a) => `  http://${a.address}:${config.port}`);
    console.log(
      `\nLe relais fonctionne. Laissez cette fenêtre ouverte.\nAdresse à saisir dans Autosec, sur votre réseau :\n${addresses.join("\n")}\n`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
