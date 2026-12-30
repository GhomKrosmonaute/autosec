import { join } from "node:path";
import {
  Agent,
  AgentConfig,
  ConfigStore,
  createDecoy,
  hashPin,
  installSentinel,
  isSentinelInstalled,
  listLocalModels,
  registerDevice,
  removeDevice,
  requestPairing,
  uninstallSentinel,
  verifyPin,
} from "@autosec/agent";
import { type EventType, encodePairing, generateKey, MODE_LABELS, type Mode } from "@autosec/protocol";
import { app, type BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerMonitor, Tray } from "electron";
import QRCode from "qrcode";
import { type Pairing, type Reply, Request, type View } from "../shared/api";
import { enableAutostart } from "./autostart";
import { relayAddress } from "./relay-address";
import { createHost, createMainWindow } from "./windows";

const UNLOCK_MS = 5 * 60_000;
const FREE_PIN_TRIES = 3;
/** What the window may change directly; everything else goes through a dedicated request. */
const Settings = AgentConfig.pick({
  name: true,
  policies: true,
  previews: true,
  schedule: true,
  armOnLock: true,
  camera: true,
  idleMinutes: true,
  windowTitles: true,
  decoys: true,
  watchedPaths: true,
  knownNetworks: true,
  lostMessage: true,
  habits: true,
})
  .partial()
  .strict();

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(start);

function start() {
  const config = new ConfigStore();
  const host = createHost();
  let window: BrowserWindow | null = null;
  let tray: Tray | null = null;
  let quitting = false;
  let unlockedUntil = 0;
  let failedPins = 0;
  let nextPinAt = 0;
  let sentinelInstalled = false;

  const agent = new Agent({ source: "session", config, host, onUpdate: () => refresh() });

  /** On Linux the background service also sees sleep and shutdown: do not say it twice. */
  const systemReport = (type: EventType) =>
    process.platform === "linux" ? agent.signals.report(type) : agent.report(type);

  // ---- view

  const isLocked = () => !!config.get().pinHash && Date.now() > unlockedUntil;
  const view = (): View => {
    const { key: _key, deviceToken: _token, pinHash, ...safe } = config.get();
    const locked = isLocked();
    return {
      locked,
      hasPin: !!pinHash,
      registered: !!safe.deviceId,
      mode: safe.mode,
      config: locked ? null : safe,
      status: agent.status,
      phones: agent.phones,
      sentinelConnected: agent.sentinelConnected,
      sentinelInstalled,
      habits: agent.habits.status(),
      platform: process.platform,
    };
  };
  const trayIcon = (mode: Mode) =>
    nativeImage.createFromPath(join(import.meta.dirname, `../../resources/tray-${mode}.png`));

  function refresh() {
    window?.webContents.send("view", view());
    if (!tray) return;
    const { mode } = config.get();
    tray.setImage(trayIcon(mode));
    tray.setToolTip(`Autosec : ${MODE_LABELS[mode].toLowerCase()}`);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: MODE_LABELS[mode], enabled: false },
        { type: "separator" },
        mode === "disarmed"
          ? { label: "Activer la surveillance", click: () => agent.setMode("armed") }
          : { label: "Mettre en pause", click: () => (isLocked() ? show() : agent.setMode("disarmed")) },
        { label: "Ouvrir Autosec", click: show },
        { label: "Quitter", click: () => (isLocked() ? show() : void quit()) },
      ]),
    );
  }

  function show() {
    if (!window) {
      window = createMainWindow();
      // Not "ready-to-show": on Wayland a hidden window is never painted, so it never fires.
      window.webContents.once("did-finish-load", () => window?.show());
      window.on("close", (e) => {
        if (quitting) return;
        e.preventDefault();
        unlockedUntil = 0;
        window?.hide();
      });
      window.on("session-end", () => void leave("power.shutdown"));
    } else {
      window.show();
      window.focus();
      refresh();
    }
  }

  async function quit() {
    agent.report("tamper.quit", { detail: "Fermé depuis le PC" });
    await leave();
    app.quit();
  }
  async function leave(type?: "power.shutdown") {
    if (quitting) return;
    quitting = true;
    if (type) systemReport(type);
    await agent.stop({ goodbye: true });
  }

  // ---- requests from the window

  function unlock(pin: string) {
    const { pinHash } = config.get();
    if (!pinHash) return;
    const wait = Math.ceil((nextPinAt - Date.now()) / 1000);
    if (wait > 0) throw new Error(`Trop d'essais. Réessayez dans ${wait} s.`);
    if (verifyPin(pin, pinHash)) {
      failedPins = 0;
      unlockedUntil = Date.now() + UNLOCK_MS;
      return;
    }
    failedPins++;
    if (failedPins >= FREE_PIN_TRIES)
      nextPinAt = Date.now() + Math.min(300, 5 * 2 ** (failedPins - FREE_PIN_TRIES)) * 1000;
    agent.report("tamper.pin", { detail: `Essai n° ${failedPins}` });
    throw new Error("Code PIN incorrect.");
  }

  async function pair(): Promise<Pairing> {
    const c = config.get();
    const { code, expiresAt } = await requestPairing(c);
    const link = encodePairing({ relay: c.relayUrl, code, key: c.key, name: c.name });
    const image = await QRCode.toDataURL(link, {
      margin: 1,
      width: 560,
      color: { dark: "#14183D", light: "#FFFFFF" },
    });
    return { image, link, expiresAt };
  }

  async function handle(r: Request): Promise<unknown> {
    if (r.do === "view") return view();
    if (r.do === "unlock") return unlock(r.pin);
    // Arming is always allowed; anything that reveals or weakens needs the PIN.
    if (r.do === "mode" && r.mode === "armed" && config.get().mode !== "lost") return agent.setMode("armed");
    if (isLocked()) throw new Error("Saisissez d'abord votre code PIN.");
    if (config.get().pinHash) unlockedUntil = Date.now() + UNLOCK_MS;

    switch (r.do) {
      case "lock":
        unlockedUntil = 0;
        return;
      case "setup": {
        const relayUrl = relayAddress(r.relayUrl);
        const device = await registerDevice(relayUrl);
        config.update({
          relayUrl,
          name: r.name,
          deviceId: device.id,
          deviceToken: device.token,
          key: generateKey(),
        });
        enableAutostart();
        return;
      }
      case "pair":
        return pair();
      case "mode":
        return agent.setMode(r.mode);
      case "settings":
        return config.update(Settings.parse(r.patch));
      case "pin":
        config.update({ pinHash: r.pin ? hashPin(r.pin) : null });
        unlockedUntil = Date.now() + UNLOCK_MS;
        return;
      case "sentinel":
        if (r.install) {
          await installSentinel({
            runtime: process.execPath,
            script: app.isPackaged
              ? join(process.resourcesPath, "sentinel.mjs")
              : join(app.getAppPath(), "../../packages/agent/dist/sentinel.mjs"),
            configDir: config.dir,
          });
        } else await uninstallSentinel();
        sentinelInstalled = await isSentinelInstalled();
        return;
      case "models":
        return listLocalModels(config.get().habits.ollamaUrl);
      case "test":
        if (r.what === "siren") return host.siren(3);
        if (r.what === "photo") return host.photo();
        return agent.report("system.test", { detail: "Vos alertes arrivent bien." });
      case "decoy_create": {
        const picked = await dialog.showSaveDialog({
          title: "Où placer le fichier piège ?",
          defaultPath: join(app.getPath("documents"), "mots de passe.txt"),
        });
        if (picked.canceled) return;
        createDecoy(picked.filePath);
        return config.update({ decoys: [...config.get().decoys, picked.filePath] });
      }
      case "decoy_pick":
      case "watch_pick": {
        const field = r.do === "decoy_pick" ? "decoys" : "watchedPaths";
        const picked = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] });
        if (picked.canceled) return;
        return config.update({ [field]: [...new Set([...config.get()[field], ...picked.filePaths])] });
      }
      case "reset":
        await removeDevice(config.get()).catch(() => {});
        return config.update({ deviceId: "", deviceToken: "", key: "", mode: "disarmed" });
      case "quit":
        return quit();
    }
  }

  ipcMain.handle("call", async (event, raw): Promise<Reply> => {
    if (event.sender !== window?.webContents) return { ok: false, error: "Refusé." };
    try {
      const value = await handle(Request.parse(raw));
      refresh();
      return { ok: true, value };
    } catch (error) {
      refresh();
      const known = error instanceof Error && error.name === "Error";
      const exists = (error as { code?: string }).code === "EEXIST";
      return {
        ok: false,
        error: exists
          ? "Ce fichier existe déjà. Choisissez un autre nom."
          : known
            ? (error as Error).message
            : "Valeur invalide.",
      };
    }
  });

  // ---- signals from the system

  powerMonitor.on("on-ac", () => agent.signals.setPower(true, null));
  powerMonitor.on("on-battery", () => agent.signals.setPower(false, null));
  if (process.platform !== "linux") {
    agent.signals.setLocked(false);
    powerMonitor.on("lock-screen", () => agent.signals.setLocked(true));
    powerMonitor.on("unlock-screen", () => agent.signals.setLocked(false));
  }
  powerMonitor.on("suspend", () => {
    systemReport("power.suspend");
    void agent.goodbye();
  });
  powerMonitor.on("shutdown", () => void leave("power.shutdown").then(() => app.quit()));

  let wasIdle = 0;
  setInterval(() => {
    const idle = powerMonitor.getSystemIdleTime();
    if (idle < 10 && wasIdle >= config.get().idleMinutes * 60)
      agent.report("activity.resumed", { detail: `Après ${Math.round(wasIdle / 60)} min sans activité` });
    wasIdle = idle;
  }, 5_000);

  // ---- go

  app.on("second-instance", show);
  app.on("activate", show);
  app.on("window-all-closed", () => {});
  app.on("before-quit", (e) => {
    // Cmd+Q and similar shortcuts must not get around the PIN.
    if (quitting) return;
    e.preventDefault();
    if (isLocked()) show();
    else void quit();
  });
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => void quit());

  tray = new Tray(trayIcon(config.get().mode));
  tray.on("click", show);
  agent.start();
  refresh();
  void isSentinelInstalled().then((installed) => {
    sentinelInstalled = installed;
    refresh();
  });
  if (!process.argv.includes("--hidden") || !config.get().deviceId) show();
}
