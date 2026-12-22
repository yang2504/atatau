import { readFileSync } from "node:fs";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";

const vpnAddress = (address) => typeof address === "string" && address.startsWith("26.") && isIPv4(address);

export function radminAdapters(interfaces = networkInterfaces()) {
  return Object.entries(interfaces).flatMap(([name, addresses]) =>
    /^Radmin VPN(?: \d+)?$/i.test(name) ? addresses
      .filter((a) => a.family === "IPv4" && !a.internal && vpnAddress(a.address))
      .map((a) => ({ name, host: a.address })) : []);
}

export function parseRadminConfig(config, interfaces) {
  const { host, clients, mode } = config ?? {};
  if (!vpnAddress(host)) throw new Error("Indica la IPv4 de Radmin de recepción.");
  if (!radminAdapters(interfaces).some((a) => a.host === host))
    throw new Error("La IPv4 de recepción debe estar activa en el adaptador Radmin VPN.");
  if (mode === "network") {
    if (clients !== undefined) throw new Error("El modo de red no admite una lista de clientes.");
    return { host, mode };
  }
  if (mode !== undefined) throw new Error("Modo de Radmin desconocido.");
  if (!Array.isArray(clients) || !clients.length || clients.some((address) => address === host || !vpnAddress(address)))
    throw new Error("Indica las IPv4 de las computadoras autorizadas.");
  return { host, clients: new Set(clients) };
}

export function allowsRadminClient(config, address) {
  return config.mode === "network"
    ? vpnAddress(address) && address !== config.host
    : config.clients.has(address);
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
