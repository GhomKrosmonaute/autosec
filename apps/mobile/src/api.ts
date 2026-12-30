import type { CommandEnvelope, DeviceSummary, LogEntry, PairResponse, PushTarget } from "@autosec/protocol";

export interface Phone {
  id: string;
  token: string;
}
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  relay: string,
  path: string,
  init: { method?: string; body?: unknown; phone?: Phone } = {},
): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 12_000);
  let res: Response;
  try {
    res = await fetch(relay + path, {
      method: init.method ?? "GET",
      signal: abort.signal,
      headers: {
        ...(init.body !== undefined && { "content-type": "application/json" }),
        ...(init.phone && { authorization: `Bearer ${init.phone.id}:${init.phone.token}` }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "Le relais ne répond pas. Vérifiez votre connexion.");
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.error ?? `Le relais a refusé (${res.status}).`);
  return body as T;
}

export const api = {
  pair: (relay: string, code: string, phone?: Phone) =>
    request<PairResponse>(relay, "/v1/pair", { method: "POST", body: { code, phone } }),
  devices: (relay: string, phone: Phone) => request<DeviceSummary[]>(relay, "/v1/devices", { phone }),
  entries: (relay: string, phone: Phone, id: string, before?: { at: number; id: string }) =>
    request<LogEntry[]>(
      relay,
      `/v1/devices/${id}/entries?limit=100${before ? `&beforeAt=${before.at}&beforeId=${encodeURIComponent(before.id)}` : ""}`,
      { phone },
    ),
  clear: (relay: string, phone: Phone, id: string) =>
    request<void>(relay, `/v1/devices/${id}/entries`, { method: "DELETE", phone }),
  command: (relay: string, phone: Phone, id: string, command: CommandEnvelope) =>
    request<{ delivered: boolean }>(relay, `/v1/devices/${id}/commands`, {
      method: "POST",
      body: command,
      phone,
    }),
  unlink: (relay: string, phone: Phone, id: string) =>
    request<void>(relay, `/v1/devices/${id}/link`, { method: "DELETE", phone }),
  push: (relay: string, phone: Phone, target: PushTarget) =>
    request<void>(relay, "/v1/push", { method: "PUT", body: target, phone }),
};
