/** For developing in a browser only: localStorage is not a safe place for keys. */
export const read = async (key: string) => localStorage.getItem(key);
export const write = async (key: string, value: string) => localStorage.setItem(key, value);
export const erase = async (key: string) => localStorage.removeItem(key);
