import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

/** Vite's development server needs inline scripts; the installed app does not. */
const strictScripts = {
  name: "strict-scripts",
  apply: "build" as const,
  transformIndexHtml: (html: string) =>
    html.replace("script-src 'self' 'unsafe-inline'; connect-src 'self' ws:", "script-src 'self'"),
};

export default defineConfig({
  main: {
    build: {
      // Everything is bundled: the installed app ships no node_modules.
      externalizeDeps: false,
      rollupOptions: { external: ["electron", "bufferutil", "utf-8-validate"] },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: { external: ["electron"], output: { format: "cjs", entryFileNames: "index.cjs" } },
    },
  },
  renderer: {
    plugins: [react(), strictScripts],
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, "src/renderer/index.html"),
          worker: resolve(import.meta.dirname, "src/renderer/worker.html"),
          message: resolve(import.meta.dirname, "src/renderer/message.html"),
        },
      },
    },
  },
});
