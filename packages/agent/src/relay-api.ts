async function call<T>(
  url: string,
  method: string,
  auth?: { deviceId: string; deviceToken: string },
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      signal: AbortSignal.timeout(10_000),
      headers: auth ? { authorization: `Bearer ${auth.deviceId}:${auth.deviceToken}` } : {},
    });
  } catch {
    throw new Error("Relais injoignable. Vérifiez l'adresse et votre connexion.");
  }
  if (!res.ok) throw new Error(`Le relais a répondu ${res.status}.`);
  return (res.status === 204 ? null : await res.json()) as T;
}

interface Registered {
  relayUrl: string;
  deviceId: string;
  deviceToken: string;
}
export const registerDevice = (relayUrl: string) =>
  call<{ id: string; token: string }>(`${relayUrl}/v1/devices`, "POST");
export const requestPairing = (c: Registered) =>
  call<{ code: string; expiresAt: number }>(`${c.relayUrl}/v1/devices/${c.deviceId}/pairing`, "POST", c);
export const removeDevice = (c: Registered) =>
  call<null>(`${c.relayUrl}/v1/devices/${c.deviceId}`, "DELETE", c);
