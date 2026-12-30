import { contextBridge, ipcRenderer } from "electron";
import type { Bridge, View, WorkerBridge } from "../shared/api";

const bridge: Bridge = {
  call: (request) => ipcRenderer.invoke("call", request),
  onView(listener) {
    const handler = (_: unknown, view: View) => listener(view);
    ipcRenderer.on("view", handler);
    return () => ipcRenderer.off("view", handler);
  },
};
const worker: WorkerBridge = {
  onSiren: (listener) => void ipcRenderer.on("siren", (_, seconds: number) => listener(seconds)),
  onPhoto: (listener) => void ipcRenderer.on("photo", () => listener()),
  photoDone: (result) => ipcRenderer.send("photo-done", result),
};
contextBridge.exposeInMainWorld("autosec", bridge);
contextBridge.exposeInMainWorld("autosecWorker", worker);
