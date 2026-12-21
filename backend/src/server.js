import { createApp } from "./app.js";
import { openDatabase } from "./core/database.js";
import { closeOpenTurns } from "./modules/users.js";
import { closeExpiredStays, markNoShows } from "./modules/reservations.js";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { readRadminConfig } from "./core/radmin.js";

const host = "127.0.0.1";
const port = 3001;
const server = createServer();
server.on("error", (error) => {
  console.error(`No se puede iniciar Hostel Atatau en http://${host}:${port} (${error.code}).`);
  if (error.code === "EADDRINUSE")
    console.error("Si Hostel Atatau ya está abierto, úsalo en esa dirección. Para reiniciar, detén la instancia anterior con Ctrl+C en su terminal.");
  process.exitCode = 1;
});

// Reserve the port before opening or migrating the database.
server.listen(port, host);
await new Promise((resolve) => {
  server.once("listening", resolve);
  server.once("error", resolve);
});
if (!server.listening) process.exit(1);
const db = openDatabase();
let radmin = null;
try {
  radmin = readRadminConfig();
} catch (error) {
  console.error(`Radmin VPN desactivado. Revisa radmin.json y el adaptador de red. ${error instanceof SyntaxError ? "JSON inválido." : error.message}`);
}
function updateReservationStatuses() {
  try {
    const now = new Date();
    closeExpiredStays(db, now);
    markNoShows(db, now);
  } catch (error) { console.error("No se pudieron actualizar las salidas y los no shows.", error); }
}
updateReservationStatuses();
const statusTimer = setInterval(updateReservationStatuses, 30_000);
const app = createApp(db, radmin);
server.on("request", app);
const vpnServer = radmin && createServer(app);
if (vpnServer) {
  vpnServer.on("error", (error) => {
    console.error(`Radmin VPN no está disponible en ${radmin.host}:${port} (${error.code}). Atatau sigue disponible en recepción.`);
  });
  vpnServer.listen(port, radmin.host, () => console.log(`Atatau por Radmin VPN · http://${radmin.host}:${port}`));
}
const address = `http://${host}:${port}`;
console.log(`Hostel Atatau · ${address}`);
if (process.platform === "win32" && process.argv.includes("--open"))
  execFile("explorer.exe", [address]);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(statusTimer);
  await Promise.all([server, vpnServer].filter(Boolean).map((listener) =>
    new Promise((resolve) => listener.close(resolve))));
  closeOpenTurns(db);
  db.close();
  process.exit();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// El ejecutable de Windows controla solo su propio proceso mediante una tubería privada.
if (process.argv.includes("--desktop")) {
  process.stdin.setEncoding("utf8");
  let command = "";
  process.stdin.on("data", (chunk) => {
    command += chunk;
    if (command.includes("\n")) {
      if (command.split("\n")[0].trim() === "shutdown") stop();
      command = "";
    }
  });
  process.stdin.on("end", stop);
  process.stdin.on("error", stop);
  process.stdin.resume();
}
