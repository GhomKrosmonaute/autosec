import { join } from "node:path";
import type { Host } from "@autosec/agent";
import { BrowserWindow, ipcMain, screen, session, shell } from "electron";

const DEV_URL = process.env.ELECTRON_RENDERER_URL;
const PHOTO_TIMEOUT_MS = 15_000;
const icon = join(import.meta.dirname, "../../resources/icon.png");

function load(window: BrowserWindow, page: string, hash = "") {
  if (DEV_URL) void window.loadURL(`${DEV_URL}/${page}.html${hash && `#${hash}`}`);
  else void window.loadFile(join(import.meta.dirname, `../renderer/${page}.html`), { hash });
}
const webPreferences = {
  preload: join(import.meta.dirname, "../preload/index.cjs"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
};

export function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 960,
    height: 700,
    minWidth: 720,
    minHeight: 560,
    show: false,
    title: "Autosec",
    backgroundColor: "#DDE4EC",
    autoHideMenuBar: true,
    icon,
    webPreferences,
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (e) => e.preventDefault());
  load(window, "index");
  return window;
}

/** A hidden page plays the siren and takes photos: both need browser features. */
export function createHost(): Host {
  let worker: BrowserWindow | null = null;
  let messageWindow: BrowserWindow | null = null;
  let photo: Promise<string> | null = null;

  session.defaultSession.setPermissionRequestHandler((contents, permission, allow) =>
    allow(permission === "media" && contents === worker?.webContents),
  );
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission) => permission === "media" && contents === worker?.webContents,
  );

  const getWorker = async () => {
    if (worker && !worker.isDestroyed()) return worker;
    const created = new BrowserWindow({
      show: false,
      webPreferences: {
        ...webPreferences,
        backgroundThrottling: false,
        autoplayPolicy: "no-user-gesture-required",
      },
    });
    worker = created;
    const loaded = new Promise<void>((r) => created.webContents.once("did-finish-load", () => r()));
    load(created, "worker");
    await loaded;
    return created;
  };

  const takePhoto = async () => {
    const window = await getWorker();
    return new Promise<string>((resolve, reject) => {
      const done = (event: Electron.IpcMainEvent, result: { image?: string; error?: string }) => {
        if (event.sender !== window.webContents) return;
        cleanup();
        if (result.image) resolve(result.image);
        else reject(new Error(result.error ?? "caméra indisponible"));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("la caméra ne répond pas"));
      }, PHOTO_TIMEOUT_MS);
      const cleanup = () => {
        clearTimeout(timer);
        ipcMain.off("photo-done", done);
      };
      ipcMain.on("photo-done", done);
      window.webContents.send("photo");
    });
  };

  return {
    siren: (seconds) => void getWorker().then((w) => w.webContents.send("siren", seconds)),
    sirenStop: () => worker?.webContents.send("siren", 0),
    photo() {
      photo ??= takePhoto().finally(() => {
        photo = null;
      });
      return photo;
    },
    message(text) {
      messageWindow?.destroy();
      messageWindow = new BrowserWindow({
        ...screen.getPrimaryDisplay().bounds,
        fullscreen: true,
        alwaysOnTop: true,
        frame: false,
        skipTaskbar: true,
        backgroundColor: "#14183D",
        icon,
        webPreferences,
      });
      messageWindow.setAlwaysOnTop(true, "screen-saver");
      messageWindow.on("closed", () => {
        messageWindow = null;
      });
      load(messageWindow, "message", encodeURIComponent(text));
    },
  };
}
