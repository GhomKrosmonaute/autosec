import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseLsappinfo, parseSystemdApps, parseWindowsApps, parseWmctrl } from "../src/collectors/apps";
import { compareInventory, parseIoreg, parseWindowsUsb, readLinuxUsb } from "../src/collectors/devices";
import { formatDuration, readLinuxPower } from "../src/collectors/power";
import { parseLinuxAuth, parseLoginctl, parseQwinsta, parseWho } from "../src/collectors/session";
import { changes } from "../src/collectors/types";

describe("Linux", () => {
  it("names apps from their systemd units", () => {
    const apps = parseSystemdApps(
      [
        "  app-gnome-org.mozilla.firefox-4242.scope loaded active running Application launched by gnome-shell",
        "app-flatpak-com.spotify.Client-1234567.scope loaded active running x",
        "app-gnome\\x2dsession\\x2dmanager.slice loaded active active x",
        "app-org.gnome.SettingsDaemon.Power@autostart.service loaded active running x",
        "app-gnome-google\\x2dchrome-99.scope loaded active running x",
      ].join("\n"),
    );
    expect([...apps.values()].map((a) => a.name)).toEqual(["firefox", "Client", "google-chrome"]);
  });
  it("reads X11 windows", () => {
    const apps = parseWmctrl(
      "0x03a00003  0 Navigator.firefox     tour Ma banque - Firefox\n0x1 -1 desktop.Nemo tour Bureau\n",
    );
    expect([...apps.values()]).toEqual([
      { name: "firefox", title: "Ma banque - Firefox" },
      { name: "Nemo", title: "Bureau" },
    ]);
  });
  it("reads sessions", () => {
    const text =
      "Id=3\nName=lea\nClass=user\nRemote=no\nRemoteHost=\nType=wayland\nLockedHint=yes\n\nId=9\nName=lea\nClass=user\nRemote=yes\nRemoteHost=10.0.0.8\nType=tty\nLockedHint=no\n";
    expect(parseLoginctl(text)).toMatchObject([
      { session: "3", locked: true, remote: false },
      { session: "9", remote: true, remoteHost: "10.0.0.8" },
    ]);
  });
  it("recognises refused passwords only", () => {
    expect(
      parseLinuxAuth(
        "pam_unix(gdm-password:auth): authentication failure; logname= uid=0 euid=0 tty=/dev/tty1 ruser= rhost=  user=lea",
      ),
    ).toBe("lea, gdm-password");
    expect(parseLinuxAuth("Failed password for invalid user admin from 10.0.0.8 port 5022 ssh2")).toBe(
      "admin, SSH depuis 10.0.0.8",
    );
    expect(parseLinuxAuth("pam_unix(sudo:session): session opened for user root(uid=0)")).toBeNull();
  });
  it("reads USB devices and power from sysfs", () => {
    const root = mkdtempSync(join(tmpdir(), "autosec-test-"));
    const put = (dir: string, files: Record<string, string>) => {
      mkdirSync(join(root, dir), { recursive: true });
      for (const [f, v] of Object.entries(files)) writeFileSync(join(root, dir, f), `${v}\n`);
    };
    put("usb/1-2", {
      idVendor: "0781",
      idProduct: "5581",
      bDeviceClass: "00",
      manufacturer: "SanDisk",
      product: "Ultra",
      serial: "A1",
    });
    put("usb/usb1", { idVendor: "1d6b", idProduct: "0002", bDeviceClass: "09" });
    put("usb/1-2_1.0", { bInterfaceClass: "08" });
    expect([...readLinuxUsb(join(root, "usb")).values()]).toEqual(["SanDisk Ultra"]);
    put("power/AC", { type: "Mains", online: "0" });
    put("power/BAT0", { type: "Battery", capacity: "81" });
    put("power/mouse", { type: "Battery", capacity: "12", scope: "Device" });
    expect(readLinuxPower(join(root, "power"))).toEqual({ charging: false, battery: 81 });
    expect(readLinuxPower(join(root, "none"))).toEqual({ charging: null, battery: null });
  });
});

describe("Windows", () => {
  it("reads windows and USB from the PowerShell loops", () => {
    expect([...parseWindowsApps('[{"n":"chrome","t":"Boîte de réception"}]').values()]).toEqual([
      { name: "chrome", title: "Boîte de réception" },
    ]);
    expect(parseWindowsApps("[]").size).toBe(0);
    expect([
      ...parseWindowsUsb(
        '[{"i":"USB\\\\VID_0781&PID_5581\\\\A1","n":"Clé USB"},{"i":"USB\\\\VID_046D&PID_C52B&MI_00\\\\7","n":"x"}]',
      ).values(),
    ]).toEqual(["Clé USB"]);
  });
  it("sees Remote Desktop whatever the language", () => {
    const text =
      " SESSION           UTILISATEUR              ID  ÉTAT    TYPE\n services                                    0  Déco\n>console           lea                       1  Actif\n rdp-tcp#12        lea                       2  Actif\n rdp-tcp                                 65536  Écouter\n";
    expect([...parseQwinsta(text).values()]).toEqual(["lea (Bureau à distance)"]);
  });
});

describe("macOS", () => {
  it("reads visible apps", () => {
    const apps = parseLsappinfo('ASN:0x0-0x1d01d-"Visual_Studio_Code": ASN:0x0-0x2202-"Finder": \n');
    expect([...apps.values()].map((a) => a.name)).toEqual(["Visual Studio Code", "Finder"]);
  });
  it("reads USB devices", () => {
    const text = [
      "+-o Root  <class IORegistryEntry, id 0x100000100, retain 30>",
      "  +-o AppleT8112USBXHCI@00000000  <class AppleT8112USBXHCI, id 0x1, registered>",
      "    +-o USB2.0 Hub@00100000  <class IOUSBHostDevice, id 0x2, registered>",
      "      +-o Ultra USB 3.0@00110000  <class IOUSBHostDevice, id 0x3, registered>",
    ].join("\n");
    expect([...parseIoreg(text).values()]).toEqual(["Ultra USB 3.0"]);
  });
  it("sees remote logins", () => {
    const text = "lea  console  Dec 25 20:11 \nlea  ttys001  Dec 25 21:00 (192.168.1.20)\n";
    expect([...parseWho(text).values()]).toEqual(["lea depuis 192.168.1.20"]);
  });
});

it("reports only what changes after the first look", () => {
  const seen: string[] = [];
  const diff = changes<string>(
    (id) => seen.push(`+${id}`),
    (id) => seen.push(`-${id}`),
  );
  diff(new Map([["a", ""]]));
  diff(
    new Map([
      ["a", ""],
      ["b", ""],
    ]),
  );
  diff(new Map([["b", ""]]));
  expect(seen).toEqual(["+b", "-a"]);
});
it("describes hardware changes and durations", () => {
  expect(compareInventory(["Mémoire 32 Go"], ["Mémoire 16 Go"])).toBe(
    "Retiré : Mémoire 32 Go. Ajouté : Mémoire 16 Go",
  );
  expect(compareInventory(["a"], ["a"])).toBeNull();
  expect(formatDuration(65 * 60_000)).toBe("1 h 05");
});
