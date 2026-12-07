import http from "node:http";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";

const require = createRequire(import.meta.url);
const root = path.dirname(fileURLToPath(import.meta.url));
const dirOf = (specifier) => path.dirname(require.resolve(specifier));
const app = express();
const trustProxy = process.env.ORBIT_TRUST_PROXY === "1";
if (trustProxy) app.set("trust proxy", 1);
const port = Number(process.env.PORT || 3000);
const startedAt = Date.now();
const adminAuthFile = path.join(root, "data", "admin-auth.json");
const wispServersFile = path.join(root, "data", "wisp-servers.json");
const supabaseSettings = (() => {
  const projectUrl = String(process.env.SUPABASE_URL || "").trim();
  const secretKey = String(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!projectUrl && !secretKey) return null;
  if (!projectUrl || !secretKey) throw new Error("Configure both SUPABASE_URL and SUPABASE_SECRET_KEY to enable Supabase provider storage.");
  const url = new URL(projectUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error("SUPABASE_URL must be an HTTPS project URL without credentials or query parameters.");
  return { url: url.origin, secretKey };
})();
const adminSessions = new Map();
const loginAttempts = new Map();
const sessionLifetimeMs = 12 * 60 * 60 * 1000;
const posterHosts = new Set([
  "images.metahub.space",
  "image.tmdb.org",
  "cdn.myanimelist.net"
]);
const jikanCache = new Map();

const scryptAsync = (password, salt) => new Promise((resolve, reject) => {
  scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key));
});
async function readAdminCredential() {
  try { return JSON.parse(await readFile(adminAuthFile, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}
async function readWispServers() {
  try {
    const value = JSON.parse(await readFile(wispServersFile, "utf8"));
    return Array.isArray(value) ? value.filter((entry) => entry && /^[a-f0-9]{24}$/i.test(entry.id || "") && typeof entry.name === "string" && typeof entry.url === "string") : [];
  } catch (error) { if (error.code === "ENOENT") return []; throw error; }
}
async function saveWispServersCache(servers) {
  const folder = path.dirname(wispServersFile);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const temporaryFile = path.join(folder, `.wisp-servers-${randomBytes(8).toString("hex")}.tmp`);
  await writeFile(temporaryFile, JSON.stringify(servers), { mode: 0o600, flag: "wx" });
  await rename(temporaryFile, wispServersFile);
}
async function supabaseSettingsRequest(method, body) {
  const response = await fetch(`${supabaseSettings.url}/rest/v1/orbit_settings?id=eq.global&select=wisp_providers`, {
    method,
    signal: AbortSignal.timeout(8000),
    headers: {
      apikey: supabaseSettings.secretKey,
      ...(supabaseSettings.secretKey.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${supabaseSettings.secretKey}` }),
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json", Prefer: "return=representation" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  if (!response.ok) throw new Error(`Supabase provider storage returned HTTP ${response.status}.`);
  return response.json();
}
async function readSharedWispServers(seedFromLocalCache = false) {
  if (!supabaseSettings) return configuredWispServers;
  const rows = await supabaseSettingsRequest("GET");
  if (!Array.isArray(rows) || !rows.length) throw new Error("Supabase is missing the Orbit settings row; run the SQL setup file.");
  const providers = validateWispServers(rows[0].wisp_providers);
  if (seedFromLocalCache && !providers.length && configuredWispServers.length) {
    const seeded = await supabaseSettingsRequest("PATCH", { wisp_providers: configuredWispServers, updated_at: new Date().toISOString() });
    if (!Array.isArray(seeded) || !seeded.length) throw new Error("Supabase could not initialize the existing Wisp provider list.");
    return validateWispServers(seeded[0].wisp_providers);
  }
  return providers;
}
async function saveSharedWispServers(servers) {
  if (supabaseSettings) {
    const rows = await supabaseSettingsRequest("PATCH", { wisp_providers: servers, updated_at: new Date().toISOString() });
    if (!Array.isArray(rows) || !rows.length) throw new Error("Supabase could not update the Orbit settings row.");
    const saved = validateWispServers(rows[0].wisp_providers);
    try { await saveWispServersCache(saved); }
    catch (error) { console.error(`Supabase saved Wisp providers, but the local backup could not be updated. ${error.message}`); }
    return saved;
  }
  await saveWispServersCache(servers);
  return servers;
}
function validateWispServers(value) {
  if (!Array.isArray(value) || value.length > 25) throw new Error("Add no more than 25 Wisp endpoints.");
  const names = new Set(["orbit wisp"]);
  const ids = new Set();
  return value.map((item) => {
    const name = String(item?.name || "").trim();
    const rawUrl = String(item?.url || "").trim();
    if (!name || name.length > 40) throw new Error("Each Wisp needs a name between 1 and 40 characters.");
    const normalizedName = name.toLowerCase();
    if (names.has(normalizedName)) throw new Error("Wisp names must be unique.");
    names.add(normalizedName);
    if (rawUrl.length > 500) throw new Error("Wisp endpoint URLs must be 500 characters or fewer.");
    let endpoint;
    try { endpoint = new URL(rawUrl); } catch { throw new Error(`Enter a valid secure Wisp URL for ${name}.`); }
    if (!endpoint.hostname || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !["wss:", "ws:"].includes(endpoint.protocol)) throw new Error(`Enter a WSS URL (or a local WS URL) for ${name}.`);
    if (endpoint.protocol === "ws:" && !["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname)) throw new Error("Use WSS for remote Wisp endpoints; WS is allowed only on localhost.");
    let id = /^[a-f0-9]{24}$/i.test(item?.id || "") ? item.id : randomBytes(12).toString("hex");
    while (ids.has(id)) id = randomBytes(12).toString("hex");
    ids.add(id);
    return { id, name, url: endpoint.href };
  });
}
async function saveAdminCredential(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt);
  const value = JSON.stringify({ salt: salt.toString("hex"), hash: Buffer.from(hash).toString("hex") });
  const folder = path.dirname(adminAuthFile);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const temporaryFile = path.join(folder, `.admin-auth-${randomBytes(8).toString("hex")}.tmp`);
  await writeFile(temporaryFile, value, { mode: 0o600, flag: "wx" });
  await rename(temporaryFile, adminAuthFile);
  return { salt: salt.toString("hex"), hash: Buffer.from(hash).toString("hex") };
}
function isLoopback(req) {
  const address = (trustProxy ? req.ip : req.socket.remoteAddress) || "";
  return address === "::1" || address === "127.0.0.1" || address.startsWith("::ffff:127.");
}
function adminTransportAllowed(req) {
  return isLoopback(req) || req.secure;
}
function sameOrigin(req) {
  try { return new URL(req.get("origin") || "").host.toLowerCase() === String(req.get("host") || "").toLowerCase(); }
  catch { return false; }
}
function sessionToken(req) {
  const cookies = String(req.headers.cookie || "").split(";");
  const cookie = cookies.map((part) => part.trim()).find((part) => part.startsWith("orbit_admin="));
  return cookie ? decodeURIComponent(cookie.slice("orbit_admin=".length)) : "";
}
function hasAdminSession(req) {
  const token = sessionToken(req);
  const expires = adminSessions.get(token);
  if (!expires) return false;
  if (expires <= Date.now()) { adminSessions.delete(token); return false; }
  return true;
}
function setAdminSession(req, res) {
  const token = randomBytes(32).toString("base64url");
  adminSessions.set(token, Date.now() + sessionLifetimeMs);
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `orbit_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(sessionLifetimeMs / 1000)}${secure}`);
}
function clearAdminSession(req, res) {
  adminSessions.delete(sessionToken(req));
  res.setHeader("Set-Cookie", "orbit_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
}
function throttle(req, res) {
  const key = (trustProxy ? req.ip : req.socket.remoteAddress) || "unknown";
  const now = Date.now();
  let entry = loginAttempts.get(key);
  if (!entry || entry.until <= now) entry = { count: 0, until: now + 15 * 60 * 1000 };
  if (entry.count >= 5) {
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil((entry.until - now) / 1000))));
    res.status(429).json({ error: "Too many attempts. Wait 15 minutes and try again." });
    return null;
  }
  entry.count++;
  loginAttempts.set(key, entry);
  return key;
}
async function passwordMatches(password, credential) {
  if (!credential || !/^[a-f0-9]{32}$/i.test(credential.salt || "") || !/^[a-f0-9]{128}$/i.test(credential.hash || "")) return false;
  const actual = Buffer.from(await scryptAsync(password, Buffer.from(credential.salt, "hex")));
  const expected = Buffer.from(credential.hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

let adminCredential = await readAdminCredential();
let configuredWispServers = await readWispServers();
if (supabaseSettings) {
  try {
    configuredWispServers = await readSharedWispServers(true);
    try { await saveWispServersCache(configuredWispServers); }
    catch (cacheError) { console.error(`Could not update the local Wisp cache. ${cacheError.message}`); }
  } catch (error) {
    console.error(`Could not load Wisp providers from Supabase; using the local cache. ${error.message}`);
  }
}
let adminSetupPending = false;

app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  next();
});
app.use(express.json({ limit: "32kb" }));

app.use("/scram/", express.static(scramjetPath, { fallthrough: false, immutable: true, maxAge: "1d" }));
app.use("/utils/", express.static(dirOf("@mercuryworkshop/scramjet-utils"), { fallthrough: false, immutable: true, maxAge: "1d" }));
app.use("/controller/", express.static(dirOf("@mercuryworkshop/scramjet-controller"), { fallthrough: false, immutable: true, maxAge: "1d" }));
app.use("/libcurl/", express.static(dirOf("@mercuryworkshop/libcurl-transport"), { fallthrough: false, immutable: true, maxAge: "1d" }));
app.use("/epoxy/", express.static(dirOf("@mercuryworkshop/epoxy-transport"), { fallthrough: false, immutable: true, maxAge: "1d" }));
app.get("/api/health", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ status: "ok", service: "Orbit", uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000), node: process.versions.node, time: new Date().toISOString() });
});
app.get("/api/wisps", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  let warning;
  try {
    configuredWispServers = await readSharedWispServers();
    if (supabaseSettings) {
      try { await saveWispServersCache(configuredWispServers); }
      catch (cacheError) { console.error(`Could not refresh the local Wisp cache. ${cacheError.message}`); }
    }
  } catch (error) {
    warning = supabaseSettings ? "Supabase could not be reached; showing the last saved provider list." : undefined;
    console.error(`Could not refresh Wisp providers from Supabase. ${error.message}`);
  }
  res.json({ servers: [{ id: "orbit-default", name: "Orbit Wisp", url: "/wisp/" }, ...configuredWispServers], ...(warning ? { warning } : {}) });
});
app.get("/api/admin/wisps", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!hasAdminSession(req)) return res.sendStatus(401);
  try { configuredWispServers = await readSharedWispServers(); }
  catch (error) { return res.status(502).json({ error: `Could not load providers from Supabase: ${error.message}` }); }
  res.json({ servers: configuredWispServers });
});
app.put("/api/admin/wisps", async (req, res) => {
  if (!sameOrigin(req)) return res.sendStatus(403);
  if (!adminTransportAllowed(req)) return res.status(403).json({ error: "Wisp settings require localhost or HTTPS." });
  if (!hasAdminSession(req)) return res.sendStatus(401);
  let next;
  try { next = validateWispServers(req.body?.servers); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  try {
    configuredWispServers = await saveSharedWispServers(next);
    res.setHeader("Cache-Control", "no-store");
    res.json({ servers: configuredWispServers });
  } catch (error) {
    console.error(`Could not save Wisp providers. ${error.message}`);
    res.status(supabaseSettings ? 502 : 500).json({ error: supabaseSettings ? "Could not save Wisp providers in Supabase. Check the server configuration and SQL setup." : "Could not save the Wisp endpoints." });
  }
});
app.get("/api/admin/session", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ configured: !!adminCredential, authenticated: !!adminCredential && hasAdminSession(req) });
});
app.post("/api/admin/setup", async (req, res) => {
  if (!sameOrigin(req)) return res.sendStatus(403);
  if (!isLoopback(req)) return res.status(403).json({ error: "Set the first admin password from the server itself using localhost." });
  if (!adminTransportAllowed(req)) return res.status(403).json({ error: "Admin setup requires localhost or HTTPS." });
  if (adminCredential || adminSetupPending) return res.status(409).json({ error: "Admin password is already configured." });
  const password = String(req.body?.password || "");
  if (password.length < 12 || password.length > 1024) return res.status(400).json({ error: "Use a password between 12 and 1024 characters." });
  adminSetupPending = true;
  try {
    adminCredential = await saveAdminCredential(password);
    setAdminSession(req, res);
    res.status(201).json({ ok: true });
  } catch (error) {
    adminCredential = null;
    res.status(500).json({ error: "Could not save the admin password." });
  } finally { adminSetupPending = false; }
});
app.post("/api/admin/login", async (req, res) => {
  if (!sameOrigin(req)) return res.sendStatus(403);
  if (!adminTransportAllowed(req)) return res.status(403).json({ error: "Admin login requires localhost or HTTPS." });
  const key = throttle(req, res);
  if (!key) return;
  const password = String(req.body?.password || "");
  try {
    if (!adminCredential || !await passwordMatches(password, adminCredential)) return res.status(401).json({ error: "Incorrect password." });
    loginAttempts.delete(key);
    setAdminSession(req, res);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Could not verify the password." });
  }
});
app.post("/api/admin/logout", (req, res) => {
  if (!sameOrigin(req)) return res.sendStatus(403);
  clearAdminSession(req, res);
  res.json({ ok: true });
});
app.post("/api/admin/password", async (req, res) => {
  if (!sameOrigin(req)) return res.sendStatus(403);
  if (!adminTransportAllowed(req)) return res.status(403).json({ error: "Password changes require localhost or HTTPS." });
  if (!hasAdminSession(req)) return res.sendStatus(401);
  const oldPassword = String(req.body?.currentPassword || "");
  const newPassword = String(req.body?.newPassword || "");
  if (newPassword.length < 12 || newPassword.length > 1024) return res.status(400).json({ error: "Use a password between 12 and 1024 characters." });
  try {
    if (!await passwordMatches(oldPassword, adminCredential)) return res.status(401).json({ error: "Current password is incorrect." });
    adminCredential = await saveAdminCredential(newPassword);
    adminSessions.clear();
    setAdminSession(req, res);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: "Could not change the admin password." });
  }
});
app.get("/admin.html", (req, res) => {
  if (!adminCredential || !hasAdminSession(req)) return res.redirect(303, "/admin-login.html");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.sendFile(path.join(root, "public", "admin.html"));
});
app.get("/media/image", async (req, res) => {
  const isAllowed = (url) => url.protocol === "https:" && (!url.port || url.port === "443") && !url.username && !url.password && posterHosts.has(url.hostname);
  try {
    let target = new URL(String(req.query.src || ""));
    if (!isAllowed(target)) return res.sendStatus(400);

    let upstream;
    for (let redirects = 0; redirects <= 3; redirects++) {
      upstream = await fetch(target, {
        signal: AbortSignal.timeout(10000),
        redirect: "manual",
        headers: { accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" }
      });
      if (upstream.status < 300 || upstream.status >= 400) break;
      const location = upstream.headers.get("location");
      if (!location || redirects === 3) return res.sendStatus(502);
      target = new URL(location, target);
      if (!isAllowed(target)) return res.sendStatus(400);
    }

    if (!upstream?.ok) return res.sendStatus(upstream?.status || 502);
    const contentType = (upstream.headers.get("content-type") || "").split(";")[0].toLowerCase();
    if (!contentType.startsWith("image/")) return res.sendStatus(415);
    const declaredSize = Number(upstream.headers.get("content-length") || 0);
    if (declaredSize > 8 * 1024 * 1024) return res.sendStatus(413);
    const chunks = [];
    let size = 0;
    const reader = upstream.body.getReader();
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 8 * 1024 * 1024) {
        await reader.cancel();
        return res.sendStatus(413);
      }
      chunks.push(Buffer.from(part.value));
    }
    const bytes = Buffer.concat(chunks, size);

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(bytes);
  } catch {
    res.sendStatus(502);
  }
});
app.get("/api/jikan", async (req, res) => {
  try {
    const apiPath = String(req.query.path || "");
    if (!/^\/v4\/(?:top\/anime|anime|anime\/\d+\/episodes)$/.test(apiPath)) return res.sendStatus(400);
    const target = new URL("https://api.jikan.moe" + apiPath);
    for (const [key, value] of Object.entries(req.query)) {
      if (key !== "path" && typeof value === "string") target.searchParams.set(key, value);
    }
    const cacheKey = target.href;
    const cached = jikanCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      res.setHeader("Cache-Control", "public, max-age=30");
      return res.type("json").send(cached.body);
    }
    const upstream = await fetch(target, { signal: AbortSignal.timeout(12000), headers: { accept: "application/json" } });
    if (upstream.status === 429) {
      res.setHeader("Retry-After", upstream.headers.get("retry-after") || "3");
      return res.status(429).json({ error: "Anime catalog is rate limited. Try again in a few seconds." });
    }
    if (!upstream.ok) return res.status(upstream.status).json({ error: "Anime catalog request failed." });
    const body = await upstream.text();
    if (body.length > 4 * 1024 * 1024) return res.sendStatus(413);
    jikanCache.set(cacheKey, { body, expires: Date.now() + 30_000 });
    res.setHeader("Cache-Control", "public, max-age=30");
    res.type("json").send(body);
  } catch {
    res.status(502).json({ error: "Could not reach the anime catalog service." });
  }
});
app.use(express.static(path.join(root, "public"), { index: "index.html" }));

const server = http.createServer(app);
server.on("upgrade", (req, socket, head) => {
  const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  if (pathname === "/wisp/") {
    req.url = pathname;
    wisp.routeRequest(req, socket, head);
    return;
  }
  socket.end();
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Scramjet is ready at http://localhost:${port}`);
});
