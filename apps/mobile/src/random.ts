import { getRandomValues } from "expo-crypto";

// Hermes has no crypto.getRandomValues, and the encryption library refuses to work without it.
const g = globalThis as { crypto?: { getRandomValues?: unknown } };
g.crypto ??= {};
g.crypto.getRandomValues ??= getRandomValues;
