import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().int().default(8787),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_PATH: z.string().default("./data/relay.sqlite"),
  TRUST_PROXY: z.stringbool().default(false),
  OFFLINE_GRACE_SECONDS: z.coerce.number().min(0).default(45),
  RETENTION_DAYS: z.coerce.number().positive().default(30),
  NTFY_URL: z.url().default("https://ntfy.sh"),
  EXPO_ACCESS_TOKEN: z.string().optional(),
});

export interface RelayConfig {
  port: number;
  host: string;
  databasePath: string;
  trustProxy: boolean;
  offlineGraceMs: number;
  retentionMs: number;
  ntfyUrl: string;
  expoAccessToken?: string;
  /** How often connections are probed. A dead one is closed after two missed probes. */
  pingIntervalMs: number;
  logger: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): RelayConfig {
  const e = Env.parse(env);
  return {
    port: e.PORT,
    host: e.HOST,
    databasePath: e.DATABASE_PATH,
    trustProxy: e.TRUST_PROXY,
    offlineGraceMs: e.OFFLINE_GRACE_SECONDS * 1000,
    retentionMs: e.RETENTION_DAYS * 86_400_000,
    ntfyUrl: e.NTFY_URL.replace(/\/$/, ""),
    expoAccessToken: e.EXPO_ACCESS_TOKEN || undefined,
    pingIntervalMs: 15_000,
    logger: true,
  };
}
