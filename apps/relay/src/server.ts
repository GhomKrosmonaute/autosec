import {
  AgentMessage,
  CLOSE_UNAUTHORIZED,
  CommandEnvelope,
  type DeviceSummary,
  Hello,
  MAX_BOX_LENGTH,
  PairRequest,
  type PairResponse,
  PushTarget,
} from "@autosec/protocol";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { z } from "zod";
import type { RelayConfig } from "./config";
import { Hub } from "./hub";
import { createPushSender, type PushSender } from "./push";
import { Store } from "./store";

const HELLO_TIMEOUT_MS = 10_000;
const MAX_MESSAGES_PER_MINUTE = 600;
const PRUNE_INTERVAL_MS = 3600_000;

const EntriesQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  beforeAt: z.coerce.number().int().optional(),
  beforeId: z.string().max(64).optional(),
});

class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export async function buildServer(config: RelayConfig, push: PushSender = createPushSender(config)) {
  const app = Fastify({ logger: config.logger, trustProxy: config.trustProxy, bodyLimit: MAX_BOX_LENGTH });
  const store = new Store(config.databasePath);
  const hub = new Hub(store, push, config.offlineGraceMs, app.log);

  await app.register(rateLimit, { max: 240, timeWindow: "1 minute" });
  await app.register(websocket, { options: { maxPayload: MAX_BOX_LENGTH + 4096 } });

  app.setErrorHandler((error: Error & { statusCode?: number }, _req, reply) => {
    if (error instanceof z.ZodError) return reply.code(400).send({ error: "Requête invalide" });
    const status = error.statusCode ?? 500;
    if (status >= 500) app.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? "Erreur interne" : error.message });
  });

  /** `Authorization: Bearer <id>:<token>` */
  const credentials = (req: FastifyRequest): [string, string] => {
    const match = /^Bearer ([^:\s]+):(\S+)$/.exec(req.headers.authorization ?? "");
    if (!match) throw new HttpError(401, "Identifiants manquants");
    return [match[1] as string, match[2] as string];
  };
  const requirePhone = (req: FastifyRequest): string => {
    const [id, token] = credentials(req);
    if (!store.authPhone(id, token)) throw new HttpError(401, "Téléphone inconnu");
    return id;
  };
  type DeviceRequest = FastifyRequest<{ Params: { id: string } }>;
  const requireDevice = (req: DeviceRequest): string => {
    const [id, token] = credentials(req);
    if (id !== req.params.id || !store.authDevice(id, token)) throw new HttpError(401, "PC inconnu");
    return id;
  };
  const requireLinked = (req: DeviceRequest) => {
    const phoneId = requirePhone(req);
    if (!store.isLinked(req.params.id, phoneId)) throw new HttpError(404, "PC introuvable");
    return { phoneId, deviceId: req.params.id };
  };
  const noContent = (reply: FastifyReply) => reply.code(204).send();
  const strict = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.get("/health", async () => ({ ok: true }));

  // ---- PC side
  app.post("/v1/devices", strict, async () => store.createDevice());
  app.delete("/v1/devices/:id", async (req: DeviceRequest, reply) => {
    const id = requireDevice(req);
    hub.forgetDevice(id);
    store.deleteDevice(id);
    return noContent(reply);
  });
  app.post("/v1/devices/:id/pairing", async (req: DeviceRequest) => store.createPairing(requireDevice(req)));

  // ---- phone side
  app.post("/v1/pair", strict, async (req): Promise<PairResponse> => {
    const body = PairRequest.parse(req.body);
    if (body.phone && !store.authPhone(body.phone.id, body.phone.token))
      throw new HttpError(401, "Téléphone inconnu");
    const deviceId = store.claimPairing(body.code);
    if (!deviceId) throw new HttpError(404, "Code expiré ou déjà utilisé");
    const phone = body.phone ?? store.createPhone();
    store.link(deviceId, phone.id);
    hub.phonesChanged(deviceId);
    return { deviceId, phone };
  });
  app.get(
    "/v1/devices",
    async (req): Promise<DeviceSummary[]> =>
      store.devicesOf(requirePhone(req)).map((d) => ({ ...d, online: hub.isOnline(d.id) })),
  );
  app.get("/v1/devices/:id/entries", async (req: DeviceRequest) => {
    const { deviceId } = requireLinked(req);
    const q = EntriesQuery.parse(req.query);
    const before = q.beforeAt === undefined ? undefined : { at: q.beforeAt, id: q.beforeId ?? "" };
    return store.entries(deviceId, q.limit, before);
  });
  app.delete("/v1/devices/:id/entries", async (req: DeviceRequest, reply) => {
    store.clearEntries(requireLinked(req).deviceId);
    return noContent(reply);
  });
  app.post("/v1/devices/:id/commands", async (req: DeviceRequest, reply) => {
    const { deviceId } = requireLinked(req);
    const command = CommandEnvelope.parse(req.body);
    if (!store.addCommand(deviceId, command)) throw new HttpError(429, "Trop de commandes en attente");
    hub.deliver(deviceId, command);
    return reply.code(202).send({ delivered: hub.isOnline(deviceId) });
  });
  app.delete("/v1/devices/:id/link", async (req: DeviceRequest, reply) => {
    const { deviceId, phoneId } = requireLinked(req);
    store.unlink(deviceId, phoneId);
    hub.phonesChanged(deviceId);
    return noContent(reply);
  });
  app.put("/v1/push", async (req, reply) => {
    store.setPush(requirePhone(req), PushTarget.parse(req.body));
    return noContent(reply);
  });

  // ---- live connection
  app.get("/v1/live", { websocket: true }, (socket: WebSocket) => {
    let handle: ((data: unknown) => void) | null = null;
    let missedPongs = 0;
    let budget = MAX_MESSAGES_PER_MINUTE;

    const helloTimer = setTimeout(() => socket.close(CLOSE_UNAUTHORIZED, "No hello"), HELLO_TIMEOUT_MS);
    const pingTimer = setInterval(() => {
      if (missedPongs >= 2) return socket.terminate();
      missedPongs++;
      socket.ping();
    }, config.pingIntervalMs);
    const budgetTimer = setInterval(() => {
      budget = MAX_MESSAGES_PER_MINUTE;
    }, 60_000);

    socket.on("pong", () => {
      missedPongs = 0;
    });
    socket.on("error", (error) => app.log.warn({ err: error }, "socket error"));
    socket.on("close", () => {
      clearTimeout(helloTimer);
      clearInterval(pingTimer);
      clearInterval(budgetTimer);
    });

    socket.on("message", (raw) => {
      if (--budget < 0) return socket.close(1008, "Too many messages");
      try {
        const data: unknown = JSON.parse(raw.toString());
        if (handle) return handle(data);

        const hello = Hello.parse(data);
        clearTimeout(helloTimer);
        if (hello.role === "agent") {
          const { deviceId, source } = hello;
          if (!store.authDevice(deviceId, hello.token)) return socket.close(CLOSE_UNAUTHORIZED);
          handle = (d) => hub.onAgentMessage(deviceId, source, AgentMessage.parse(d));
          socket.on("close", () => hub.detachAgent(deviceId, source, socket));
          hub.attachAgent(deviceId, source, socket);
        } else {
          const { phoneId } = hello;
          if (!store.authPhone(phoneId, hello.token)) return socket.close(CLOSE_UNAUTHORIZED);
          handle = () => {};
          socket.on("close", () => hub.detachPhone(phoneId, socket));
          hub.attachPhone(phoneId, socket);
        }
      } catch (error) {
        if (!(error instanceof z.ZodError || error instanceof SyntaxError)) app.log.error(error);
        socket.close(1008, "Invalid message");
      }
    });
  });

  store.prune(config.retentionMs);
  const pruneTimer = setInterval(() => store.prune(config.retentionMs), PRUNE_INTERVAL_MS);
  app.addHook("onClose", async () => {
    clearInterval(pruneTimer);
    hub.close();
    store.close();
  });
  return app;
}
