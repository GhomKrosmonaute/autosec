import { apps } from "./apps";
import { decoys } from "./decoys";
import { caseSwitch, hardware, usb } from "./devices";
import { integrity } from "./integrity";
import { network } from "./network";
import { boot, charger } from "./power";
import { authFailures, sessions } from "./session";
import type { Collector } from "./types";

export const COLLECTORS: Collector[] = [
  boot,
  charger,
  sessions,
  authFailures,
  usb,
  hardware,
  caseSwitch,
  network,
  integrity,
  apps,
  decoys,
];
