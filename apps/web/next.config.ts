import type { NextConfig } from "next";

export default {
  // Plain files: any static host will do.
  output: "export",
  transpilePackages: ["@autosec/protocol", "@autosec/theme"],
} satisfies NextConfig;
