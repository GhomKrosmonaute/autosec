import * as SecureStore from "expo-secure-store";

/** Keychain / Keystore. Readable after the first unlock, never copied to another phone. */
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
export const read = (key: string) => SecureStore.getItemAsync(key, options);
export const write = (key: string, value: string) => SecureStore.setItemAsync(key, value, options);
export const erase = (key: string) => SecureStore.deleteItemAsync(key, options);
