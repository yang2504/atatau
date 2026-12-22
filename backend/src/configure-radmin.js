import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { radminAdapters } from "./core/radmin.js";

// Solo se eleva la regla de Windows. El respaldo y radmin.json siempre
// pertenecen a la cuenta de recepción, incluso si otra persona acepta el UAC.
function configureFirewall(adapter) {
  const powershell = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  // El alias y la IP proceden de radminAdapters, nunca del texto de la consola.
  const action = adapter ? `
    $vpn = Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias '${adapter.name}' -IPAddress '${adapter.host}' -AddressState Preferred
    if (!$vpn) { exit 1 }
    $scope = @{Direction='Inbound'; Action='Allow'; Enabled='True'; Protocol='TCP'; LocalPort=3001; InterfaceAlias='${adapter.name}'; LocalAddress='${adapter.host}'; RemoteAddress='26.0.0.0/8'}
    if ($rule) { Set-NetFirewallRule -Name $name @scope | Out-Null }
    else { New-NetFirewallRule -Name $name -DisplayName 'Hostel Atatau - Red Radmin VPN' @scope | Out-Null }
  ` : "if ($rule) { Remove-NetFirewallRule -Name $name }";
  const script = `
    $ErrorActionPreference = 'Stop'
    $firewall = {
      $ErrorActionPreference = 'Stop'
      $name = 'HostelAtatau-Radmin-Network-3001'
      $rule = Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
      ${action}
    }
    $process = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList ('-NoProfile -NonInteractive -Command ' + $firewall.ToString())
    exit $process.ExitCode
  `;
  const result = spawnSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
  if (result.status !== 0) throw new Error("No se pudo configurar el firewall. Revisa Radmin y acepta el permiso de Windows.");
}

export function configureAccess(root, enable, interfaces, firewall = configureFirewall) {
  const data = join(root, "data");
  const config = join(root, "radmin.json");
  if (!existsSync(join(data, "atatau.sqlite")))
    throw new Error("No se encontró la base. Ejecuta este archivo con la cuenta de Windows que usa Atatau en recepción.");
  const adapters = enable ? radminAdapters(interfaces) : [];
  if (enable && adapters.length !== 1)
    throw new Error("Conecta Radmin VPN en recepción. Debe haber una sola dirección IPv4 activa en su adaptador.");
  const [adapter] = adapters;
  const backup = mkdtempSync(join(root, `respaldo-radmin-${new Date().toISOString().slice(0, 10)}-`));
  cpSync(data, join(backup, "data"), { recursive: true });
  const previous = join(backup, "radmin.json");
  if (enable && existsSync(config)) copyFileSync(config, previous);
  console.log("Respaldo guardado en", backup);
  if (enable) {
    const staged = join(backup, "nueva-configuracion.tmp");
    writeFileSync(staged, JSON.stringify({ host: adapter.host, mode: "network" }, null, 2));
    firewall(adapter);
    renameSync(staged, config);
    return `http://${adapter.host}:3001`;
  }
  // Al desactivar se cierra el acceso incluso si Windows deniega el cambio.
  if (existsSync(config)) renameSync(config, previous);
  firewall(null);
  return null;
}

async function main() {
  const root = join(process.env.LOCALAPPDATA, "HostelAtatau");
  if (process.env.ATATAU_DB && resolve(process.env.ATATAU_DB) !== join(root, "data", "atatau.sqlite"))
    throw new Error("Este configurador requiere la carpeta de datos habitual del paquete de Windows.");
  const input = createInterface({ input: process.stdin, output: process.stdout });
  // Reservar el puerto local impide el arranque de Atatau durante la copia.
  const lock = createServer((socket) => socket.destroy());
  try {
    console.log("Hostel Atatau · Acceso por Radmin VPN\n");
    console.log("1. Permitir el acceso por Radmin sin registrar las IP de los equipos.");
    console.log("2. Desactivar el acceso remoto y usar Atatau solo en recepción.\n");
    console.log("Cualquier equipo que alcance recepción por Radmin podrá ver el inicio de sesión.");
    console.log("Usa solo la red privada del hostel. Cada persona necesita su cuenta de Atatau.");
    console.log("Se creará un respaldo y Windows pedirá permiso para el firewall.\n");
    const option = (await input.question("Elige 1 o 2, o pulsa Enter para cancelar. ")).trim();
    if (!["1", "2"].includes(option)) return console.log("Cancelado. Sin cambios.");
    await new Promise((ok, fail) => {
      lock.once("error", () => fail(new Error("Cierra Atatau desde el icono junto al reloj y vuelve a intentarlo. El puerto 3001 está ocupado.")));
      lock.listen(3001, "127.0.0.1", ok);
    });
    const url = configureAccess(root, option === "1");
    console.log("\nListo. Abre Atatau.exe en recepción.");
    console.log(url ? `Desde los equipos conectados a Radmin, abre ${url}` : "Acceso remoto desactivado.");
  } finally {
    if (lock.listening) lock.close();
    input.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("No se completó la configuración.", error.message);
    process.exitCode = 1;
  });
}
