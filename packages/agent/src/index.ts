export { Agent, type Host } from "./agent";
export { createDecoy } from "./collectors/decoys";
export { AgentConfig, ConfigStore, dataDir } from "./config";
export { listLocalModels } from "./ollama";
export { hashPin, verifyPin } from "./pin";
export { registerDevice, removeDevice, requestPairing } from "./relay-api";
export { installSentinel, isSentinelInstalled, uninstallSentinel } from "./service";
