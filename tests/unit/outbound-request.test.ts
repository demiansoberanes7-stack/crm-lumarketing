import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const dns = vi.hoisted(() => ({ answers: new Map<string, { address: string; family: number }[]>() }));
vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  return {
    ...actual,
    lookup: (host: string, _options: unknown, callback: (e: Error | null, a: unknown) => void) => {
      const answer = dns.answers.get(host);
      if (answer) callback(null, answer);
      else callback(Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }), []);
    },
  };
});

import { privateAddress, publicLookup } from "@/server/net/address";
import { outboundRequest } from "@/server/net/outbound-request";

let server: Server;
let base: string;
const hits: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    if (req.url === "/redirige") return void res.writeHead(302, { location: `${base}/interno` }).end();
    if (req.url === "/lento") return;
    if (req.url === "/error") return void res.writeHead(500).end("x".repeat(100_000));
    if (req.url === "/cuelga-tras-200") return void res.writeHead(200).write("a medias");
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ method: req.method, host: req.headers.host, body })));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.closeAllConnections(); server.close(); });

const call = (url: string, extra: Partial<Parameters<typeof outboundRequest>[1]> = {}) =>
  outboundRequest(new URL(url), { method: "POST", headers: {}, body: "hola", trusted: true, timeoutMs: 2_000, read: "all", ...extra });

describe("privateAddress", () => {
  it.each([
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.31.0.1", "192.0.0.8",
    "192.168.1.1", "198.18.0.1", "198.19.255.255", "224.0.0.1", "255.255.255.255",
    "::", "::1", "::127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "64:ff9b:1::1", "100::1",
    "2002:7f00:1::", "2001:0:1::1", "fc00::1", "fd12::1", "fe80::1", "fec0::1", "ff02::1", "no-es-ip",
  ])("rechaza %s", (ip) => expect(privateAddress(ip)).toBe(true));
  it.each(["8.8.8.8", "93.184.216.34", "100.128.0.1", "172.32.0.1", "192.0.1.1", "198.20.0.1", "2606:4700::1111", "2a00:1450:4003::200e"])(
    "acepta %s", (ip) => expect(privateAddress(ip)).toBe(false));
});

describe("outboundRequest", () => {
  it("envía método, cuerpo y host, y devuelve la respuesta", async () => {
    const res = await call(`${base}/ok`);
    expect(res.status).toBe(200);
    expect(res.contentType).toContain("application/json");
    expect(JSON.parse(res.body.toString())).toEqual({ method: "POST", host: new URL(base).host, body: "hola" });
  });
  it("no sigue redirecciones", async () => {
    expect((await call(`${base}/redirige`)).status).toBe(302);
    expect(hits).not.toContain("/interno");
  });
  it("corta por tiempo con TimeoutError", async () => {
    await expect(call(`${base}/lento`, { timeoutMs: 100 })).rejects.toMatchObject({ name: "TimeoutError" });
  });
  it("una entrega recibida no se vuelve fallo por lo que venga después", async () => {
    expect((await call(`${base}/cuelga-tras-200`, { read: "error", timeoutMs: 300 })).status).toBe(200);
  });
  it("de un error guarda solo el principio", async () => {
    const res = await call(`${base}/error`, { read: "error" });
    expect(res.status).toBe(500);
    expect(res.body.length).toBeLessThan(100_000);
  });
  it("sin autorización no llega a una IP interna, escrita o resuelta", async () => {
    hits.length = 0;
    await expect(call(`${base}/ok`, { trusted: false })).rejects.toThrow(/privada/);
    // El nombre pasó la validación previa y al conectar ya apunta adentro.
    dns.answers.set("cambia.example", [{ address: "127.0.0.1", family: 4 }]);
    await expect(call(`http://cambia.example:${new URL(base).port}/ok`, { trusted: false })).rejects.toThrow(/privada/);
    expect(hits).toEqual([]);
  });
  it("basta una dirección interna entre varias para rechazar", async () => {
    dns.answers.set("mixto.example", [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }]);
    const error = await new Promise((resolve) => publicLookup("mixto.example", {}, resolve));
    expect(String(error)).toMatch(/privada/);
  });
  it("conserva el código de un dominio inexistente", async () => {
    await expect(call("http://no-existe.example/", { trusted: false })).rejects.toMatchObject({ code: "ENOTFOUND" });
  });
});
