import { readFileSync } from "node:fs";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";

export function parseRadminConfig(config, interfaces) {
  const { host, clients } = config ?? {};
  const vpnAddress = (address) => typeof address === "string" && address.startsWith("26.") && isIPv4(address);
  if (!vpnAddress(host) || !Array.isArray(clients) || !clients.length ||
      clients.some((address) => address === host || !vpnAddress(address)))
    throw new Error("Indica la IPv4 de Radmin de recepción y las IPv4 de las computadoras autorizadas.");
  const attached = Object.entries(interfaces).some(([name, addresses]) =>
    /^Radmin VPN(?: \d+)?$/i.test(name) &&
    addresses.some((address) => address.family === "IPv4" && address.address === host));
  if (!attached) throw new Error("La IPv4 de recepción debe estar activa en el adaptador Radmin VPN.");
  return { host, clients: new Set(clients) };
}

export function readRadminConfig() {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) return null;
  const path = join(process.env.LOCALAPPDATA, "HostelAtatau", "radmin.json");
  let contents;
  try {
    contents = readFileSync(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  return parseRadminConfig(JSON.parse(contents.replace(/^\uFEFF/, "")), networkInterfaces());
}
