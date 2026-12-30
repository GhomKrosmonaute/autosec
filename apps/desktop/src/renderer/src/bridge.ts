import type { AgentConfig } from "@autosec/agent";
import { createContext, useContext, useState } from "react";
import type { Bridge, Request, SafeConfig, View } from "../../shared/api";

export const bridge = (window as unknown as { autosec: Bridge }).autosec;

export async function call<T = unknown>(request: Request): Promise<T> {
  const reply = await bridge.call(request);
  if (!reply.ok) throw new Error(reply.error);
  return reply.value as T;
}
export const save = (patch: Partial<AgentConfig>) => call({ do: "settings", patch });

/** Runs a request and keeps its progress and error next to the control that started it. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await task();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export const Ctx = createContext<{ view: View; config: SafeConfig } | null>(null);
export function useApp() {
  const value = useContext(Ctx);
  if (!value) throw new Error("outside the app");
  return value;
}
