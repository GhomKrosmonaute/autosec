import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { randomBytes } from "@noble/ciphers/utils.js";
import { base64, base64urlnopad } from "@scure/base";

const NONCE_BYTES = 24;
export const KEY_BYTES = 32;

export const generateKey = (): string => base64urlnopad.encode(randomBytes(KEY_BYTES));
export const randomId = (bytes = 16): string => base64urlnopad.encode(randomBytes(bytes));

function decodeKey(key: string): Uint8Array {
  const bytes = base64urlnopad.decode(key);
  if (bytes.length !== KEY_BYTES) throw new Error("Invalid key length");
  return bytes;
}

/**
 * Encrypts JSON so only paired phones and the PC can read it. `context` is authenticated: a relay that
 * moves a box to another device, id, date or message kind makes decryption fail.
 */
export function seal(key: string, payload: unknown, context: string): string {
  const nonce = randomBytes(NONCE_BYTES);
  const encoder = new TextEncoder();
  const sealed = xchacha20poly1305(decodeKey(key), nonce, encoder.encode(context)).encrypt(
    encoder.encode(JSON.stringify(payload)),
  );
  const out = new Uint8Array(NONCE_BYTES + sealed.length);
  out.set(nonce);
  out.set(sealed, NONCE_BYTES);
  return base64.encode(out);
}

/** Throws when the key is wrong or anything was altered. */
export function open(key: string, box: string, context: string): unknown {
  const bytes = base64.decode(box);
  const plain = xchacha20poly1305(
    decodeKey(key),
    bytes.subarray(0, NONCE_BYTES),
    new TextEncoder().encode(context),
  ).decrypt(bytes.subarray(NONCE_BYTES));
  return JSON.parse(new TextDecoder().decode(plain));
}
