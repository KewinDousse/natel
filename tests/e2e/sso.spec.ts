import { type ChildProcess, execFile, spawn } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders, request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { freePort } from "./ports";

// The trust rule of ADR 071 lives in Caddy as much as in natel-session: Caddy
// names the connection's peer and strips the header and secret before the
// CardDAV server. Only the built image runs both.

const run = promisify(execFile);
const root = resolve(import.meta.dirname, "../..");
const containerName = `natel-sso-test-${process.pid}`;
const ssoHeader = "X-Authentik-Username";
const secret = "a".repeat(40);
let backend: Server | undefined;
let container: ChildProcess | undefined;
let accountsDir = "";
let port = 0;
let received: IncomingHttpHeaders[] = [];

type Answer = { status: number; headers: IncomingHttpHeaders; body: string };

/** A request to Caddy from the given loopback address, which Caddy sees as the peer. */
function send(
  from: string,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string,
): Promise<Answer> {
  return new Promise((done, fail) => {
    const req = request(
      { host: "127.0.0.1", port, localAddress: from, method, path, headers },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          text += chunk;
        });
        response.on("end", () =>
          done({ status: response.statusCode ?? 0, headers: response.headers, body: text }),
        );
      },
    );
    req.on("error", fail);
    req.end(body);
  });
}

const fromProxy = {
  [ssoHeader]: "alice",
  "Natel-Sso-Proxy-Secret": secret,
  "Sec-Fetch-Site": "same-origin",
};

test.skip(({ isMobile }) => isMobile, "the SSO trust rule doesn't depend on the viewport");
test.skip(process.env.E2E_EXTERNAL_APP !== "1", "the trust rule needs the image's Caddy");

test.beforeAll(async () => {
  backend = createServer((req, response) => {
    if (req.url !== "/.well-known/carddav") received.push(req.headers);
    response.statusCode = 207;
    response.end();
  });
  const server = backend;
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP port");

  accountsDir = await mkdtemp(join(tmpdir(), "natel-sso-"));
  // The image's user isn't this one.
  await chmod(accountsDir, 0o755);
  await writeFile(
    join(accountsDir, "accounts.json"),
    JSON.stringify({ alice: { username: "synthetic", password: "password" } }),
    { mode: 0o644 },
  );
  port = await freePort();
  container = spawn(
    "docker",
    [
      "run",
      "--rm",
      "--name",
      containerName,
      "--network",
      "host",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--read-only",
      "--no-healthcheck",
      "-v",
      `${root}/Caddyfile:/etc/caddy/Caddyfile:ro`,
      "-v",
      `${root}/natel.caddy:/etc/caddy/natel.caddy:ro`,
      "-v",
      `${accountsDir}:/run/natel:ro`,
      "-e",
      `NATEL_HEALTH_PORT=${await freePort()}`,
      "-e",
      `SITE_ADDRESS=:${port}`,
      "-e",
      `NATEL_SESSION_ADDR=127.0.0.1:${await freePort()}`,
      "-e",
      `CARDDAV_URL=http://127.0.0.1:${address.port}`,
      "-e",
      "NATEL_HTTPS_ONLY_COOKIE=true",
      "-e",
      "NATEL_AUTH_MODE=sso",
      "-e",
      `NATEL_SSO_HEADER=${ssoHeader}`,
      "-e",
      "NATEL_SSO_ACCOUNTS_FILE=/run/natel/accounts.json",
      "-e",
      "NATEL_SSO_PROXIES=127.0.0.1/32",
      "-e",
      `NATEL_SSO_PROXY_SECRET=${secret}`,
      process.env.E2E_PROXY_IMAGE ?? "natel:ci",
    ],
    { stdio: "ignore" },
  );
  let ready = false;
  for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
    ready = await send("127.0.0.1", "GET", "/", {}).then(
      (answer) => answer.status === 200,
      () => false,
    );
    if (!ready) await new Promise((done) => setTimeout(done, 100));
  }
  if (!ready) throw new Error("The SSO test Caddy did not start");
});

test.afterAll(async () => {
  if (container) await run("docker", ["rm", "-f", containerName]);
  if (accountsDir) await rm(accountsDir, { recursive: true, force: true });
  if (backend) {
    backend.closeAllConnections();
    await new Promise<void>((done) => backend?.close(() => done()));
  }
});

test("ignores the header from a peer outside NATEL_SSO_PROXIES, whatever it claims", async () => {
  const answer = await send("127.0.0.2", "GET", "/session", {
    ...fromProxy,
    "Natel-Peer": "127.0.0.1",
  });
  expect(answer.status).toBe(401);
  expect(JSON.parse(answer.body)).toEqual({ signIn: "provider" });
});

test("ignores the header without the proxy's secret", async () => {
  const answer = await send("127.0.0.1", "GET", "/session", {
    ...fromProxy,
    "Natel-Sso-Proxy-Secret": "b".repeat(40),
  });
  expect(answer.status).toBe(401);
  expect(JSON.parse(answer.body)).toEqual({ signIn: "provider" });
});

test("keeps the form closed in sso", async () => {
  const answer = await send(
    "127.0.0.1",
    "POST",
    "/session",
    { ...fromProxy, "Content-Type": "application/json" },
    JSON.stringify({ username: "synthetic", password: "password" }),
  );
  expect(answer.status).toBe(403);
});

test("opens a session from the proxy, and the CardDAV server never sees its header or secret", async () => {
  const signIn = await send("127.0.0.1", "GET", "/session", fromProxy);
  expect(signIn.status).toBe(200);
  const session = JSON.parse(signIn.body) as { username: string; id: string; provider?: object };
  expect(session.username).toBe("synthetic");
  expect(session.provider).toEqual({});
  const cookie = signIn.headers["set-cookie"]?.[0]?.split(";")[0];
  expect(cookie).toMatch(/^__Host-natel_session=/);

  received = [];
  const dav = await send("127.0.0.1", "PROPFIND", "/dav/books/", {
    ...fromProxy,
    Cookie: cookie ?? "",
    "Natel-Session-Id": session.id,
  });
  expect(dav.status).toBe(207);
  expect(received).toHaveLength(1);
  const headers = received[0] ?? {};
  expect(headers.authorization).toBe(
    `Basic ${Buffer.from("synthetic:password").toString("base64")}`,
  );
  expect(headers["natel-sso-proxy-secret"]).toBeUndefined();
  expect(headers[ssoHeader.toLowerCase()]).toBeUndefined();
});
