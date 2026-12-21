import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { parseRadminConfig } from "../src/core/radmin.js";
import { localDay } from "../src/core/charges.js";

test("Radmin solo acepta una IP del adaptador VPN y clientes individuales", () => {
  const config = { host: "26.1.2.3", clients: ["26.4.5.6", "26.7.8.9"] };
  const interfaces = { "Radmin VPN": [{ family: "IPv4", address: config.host }] };
  assert.deepEqual(parseRadminConfig(config, interfaces), { ...config, clients: new Set(config.clients) });
  assert.throws(() => parseRadminConfig(config, { "Wi-Fi": interfaces["Radmin VPN"] }), /adaptador/);
  for (const clients of [[], ["26.0.0.0/8"], ["127.0.0.1"], [config.host]])
    assert.throws(() => parseRadminConfig({ ...config, clients }, interfaces), /IPv4/);
});

test("por Radmin se autentica y opera con los roles normales desde los equipos autorizados", async () => {
  const db = openDatabase(":memory:");
  const host = "127.0.0.2";
  const authority = `${host}:3001`;
  const origin = `http://${authority}`;
  const app = createApp(db, { host, clients: new Set(["127.0.0.1"]) });
  const servers = await Promise.all(["127.0.0.1", host].map((hostname) =>
    new Promise((resolve, reject) => {
      const server = createServer(app);
      server.once("error", reject).listen(0, hostname, () => resolve(server));
    })));
  const [local, vpn] = servers;
  function send(server, path, { body, method = body ? "POST" : "GET", source, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const { address, port } = server.address();
      const req = request({ hostname: address, port, path: `/api${path}`, method, localAddress: source,
        headers: { ...(server === vpn ? { Host: authority, Origin: origin } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}), ...headers } }, (res) => {
        let output = "";
        res.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(output),
          cookie: res.headers["set-cookie"]?.[0].split(";")[0] }));
      });
      req.on("error", reject).end(body ? JSON.stringify(body) : undefined);
    });
  }
  try {
    const password = "clave-ficticia-radmin";
    const setup = { name: "Titular", username: "titular", password };
    assert.equal((await send(vpn, "/auth/setup", { body: setup })).status, 403);
    const owner = await send(local, "/auth/setup", { body: setup });
    assert.equal(owner.status, 200);
    for (const [username, role] of [["administradora", "admin"], ["recepcion", "receptionist"]]) {
      const created = await send(local, "/users", {
        body: { name: username, username, password, role }, headers: { Cookie: owner.cookie },
      });
      assert.equal(created.status, 201);
    }
    assert.equal((await send(vpn, "/health", {
      source: host, headers: { "X-Forwarded-For": "127.0.0.1" },
    })).status, 403);
    assert.equal((await send(vpn, "/health", { headers: { Host: "localhost:3001" } })).status, 403);
    assert.equal((await send(local, "/health", { headers: { Host: authority } })).status, 403);
    assert.equal((await send(vpn, "/cash/daily")).status, 401);
    const login = { username: "administradora", password };
    for (const invalid of ["", "http://localhost:3001", "https://ajeno.invalid"])
      assert.equal((await send(vpn, "/auth/login", { body: login, headers: { Origin: invalid } })).status, 403);
    const admin = await send(vpn, "/auth/login", { body: login });
    assert.equal(admin.body.role, "admin");
    const headers = { Cookie: admin.cookie };
    assert.equal((await send(vpn, "/audit", { headers })).status, 200);
    assert.equal((await send(vpn, "/rooms", { headers,
      body: { name: "Privada QA", type: "private", capacity: 2 },
    })).status, 201);
    const expense = await send(vpn, "/cash", { headers,
      body: { day: localDay(), detail: "Luz QA", base_cents: 5000, method: "Efectivo", kind: "expense" },
    });
    assert.equal(expense.status, 201, expense.body.error);
    const localCash = await send(local, "/cash/daily", { headers: { Cookie: owner.cookie } });
    assert(localCash.body.some((row) => row.detail === "Luz QA"));
    const receptionist = await send(vpn, "/auth/login", { body: { username: "recepcion", password } });
    assert.equal((await send(vpn, "/audit", { headers: { Cookie: receptionist.cookie } })).status, 403);
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    db.close();
  }
});
