import { networkGatewayDefault, wifiConnections } from "systeminformation";
import { poll } from "../exec";
import type { Collector } from "./types";

async function currentNetwork(): Promise<string | null> {
  const wifi = await wifiConnections().catch(() => []);
  const ssid = wifi.find((w) => w.ssid)?.ssid;
  if (ssid) return ssid;
  const gateway = await networkGatewayDefault().catch(() => "");
  return gateway ? `Réseau ${gateway}` : null;
}

export const network: Collector = {
  name: "network",
  shared: true,
  start(ctx) {
    let last: string | null = null;
    return poll(10_000, async () => {
      const now = await currentNetwork();
      if (!now || now === last) return;
      const first = last === null;
      last = now;
      ctx.setNetwork(now);
      const { knownNetworks, mode } = ctx.config.get();
      if (knownNetworks.includes(now)) {
        if (!first) ctx.report("network.changed", { detail: now, data: { network: now } });
        return;
      }
      if (knownNetworks.length > 0) ctx.report("network.unknown", { detail: now, data: { network: now } });
      // While you are away, a new network never becomes a trusted one.
      if (mode === "disarmed") ctx.config.update({ knownNetworks: [...knownNetworks, now].slice(-100) });
    });
  },
};
