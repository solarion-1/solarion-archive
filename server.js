"use strict";

const fs = require("node:fs");
const path = require("node:path");
const dns = require("node:dns");
const http = require("node:http");
const https = require("node:https");
const crypto = require("node:crypto");
const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const httpProxy = require("http-proxy");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number.parseInt(process.env.PORT || "4173", 10);
const ARCHIVE_PASSWORD = process.env.ARCHIVE_PASSWORD || "";
const configPath = path.join(__dirname, "config", "allowed-hosts.json");

if (HOST !== "127.0.0.1" && !ARCHIVE_PASSWORD) {
  throw new Error("Set ARCHIVE_PASSWORD before exposing Solarion Archive beyond this computer.");
}

function readAllowedHosts() {
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  if (!Array.isArray(config.allowedHosts) || config.allowedHosts.length === 0) {
    throw new Error("config/allowed-hosts.json needs at least one allowed host.");
  }
  return config.allowedHosts.map((host) => String(host).trim().toLowerCase()).filter(Boolean);
}

const allowedHosts = readAllowedHosts();

function isAllowedHost(hostname) {
  const host = hostname.toLowerCase();
  return allowedHosts.some((rule) => {
    if (rule.startsWith("*.")) {
      const parent = rule.slice(2);
      return host.endsWith(`.${parent}`);
    }
    return host === rule;
  });
}

function isPrivateAddress(address) {
  const lower = address.toLowerCase();
  if (lower === "::1" || lower === "::" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:" )) return true;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return false;
  const [a, b] = address.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19));
}

async function validateDestination(target) {
  if (!["http:", "https:"].includes(target.protocol)) {
    throw new Error("Only http and https addresses are supported.");
  }
  if (target.username || target.password) {
    throw new Error("Addresses with usernames or passwords are not accepted.");
  }
  if (!isAllowedHost(target.hostname)) {
    throw new Error(`This project is only configured for approved hosts. Add ${target.hostname} to config/allowed-hosts.json first.`);
  }
  const records = await dns.promises.lookup(target.hostname, { all: true, verbatim: true });
  if (records.length === 0 || records.some((record) => isPrivateAddress(record.address))) {
    throw new Error("This destination resolves to a private or reserved network address.");
  }
}

function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true, verbatim: true }, (error, records) => {
    if (error) return callback(error);
    const safeRecords = records.filter((record) => !isPrivateAddress(record.address));
    if (safeRecords.length === 0) return callback(new Error("Destination did not resolve to a public address."));
    // Newer Node HTTP clients sometimes request every address, instead of one.
    // Preserve that contract while filtering out private and reserved addresses.
    if (options && options.all) return callback(null, safeRecords);
    callback(null, safeRecords[0].address, safeRecords[0].family);
  });
}

const httpAgent = new http.Agent({ keepAlive: true, lookup: safeLookup });
const httpsAgent = new https.Agent({ keepAlive: true, lookup: safeLookup, minVersion: "TLSv1.2" });
const proxy = httpProxy.createProxyServer({
  xfwd: true,
  ignorePath: true,
  changeOrigin: true,
  secure: true,
  timeout: 15_000,
  proxyTimeout: 15_000
});

function encodeOrigin(origin) {
  return Buffer.from(origin, "utf8").toString("base64url");
}

function decodeOrigin(value) {
  try {
    const origin = Buffer.from(value, "base64url").toString("utf8");
    const parsed = new URL(origin);
    if (parsed.origin !== origin || !parsed.hostname) throw new Error("Invalid origin");
    return parsed;
  } catch {
    return null;
  }
}

function toProxyLocation(value, targetOrigin) {
  try {
    const destination = new URL(value, targetOrigin);
    return `/p/${encodeOrigin(destination.origin)}${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return value;
  }
}

proxy.on("proxyRes", (proxyResponse, req, res) => {
  // The embedded viewer runs at the local origin, so upstream framing headers would block it.
  delete proxyResponse.headers["x-frame-options"];
  delete proxyResponse.headers["content-security-policy"];
  delete proxyResponse.headers["content-security-policy-report-only"];
  if (proxyResponse.headers.location && req.solarionOrigin) {
    proxyResponse.headers.location = toProxyLocation(proxyResponse.headers.location, req.solarionOrigin);
  }
  res.removeHeader("Content-Security-Policy");
  res.removeHeader("X-Frame-Options");
});

proxy.on("error", (error, _req, res) => {
  if (!res.headersSent) {
    res.status(502).type("text/html").send(`<!doctype html><title>Solarion Archive</title><h1>Could not reach this site</h1><p>${escapeHtml(error.message)}</p>`);
  } else {
    res.destroy(error);
  }
});

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", false);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      frameSrc: ["'self'"],
      connectSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false
}));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.use((req, res, next) => {
  if (!ARCHIVE_PASSWORD) return next();

  const expected = Buffer.from(`solarion:${ARCHIVE_PASSWORD}`, "utf8");
  const received = Buffer.from((req.headers.authorization || "").replace(/^Basic\s+/i, ""), "base64");
  if (received.length === expected.length && crypto.timingSafeEqual(received, expected)) return next();

  res.set("WWW-Authenticate", 'Basic realm="Solarion Archive", charset="UTF-8"');
  return res.status(401).send("Solarion Archive requires a password.");
});

app.get("/api/config", (_req, res) => res.json({ allowedHosts }));
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"], index: "index.html" }));

const proxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests. Wait a minute and try again." }
});

app.use("/p", proxyLimiter, async (req, res) => {
  const match = req.url.match(/^\/([^/?#]+)(\/[^?]*)?(\?.*)?$/);
  if (!match) return res.status(400).send("Malformed proxy address.");

  const target = decodeOrigin(match[1]);
  if (!target) return res.status(400).send("Malformed proxy target.");

  try {
    await validateDestination(target);
    req.solarionOrigin = target.origin;
    req.url = `${match[2] || "/"}${match[3] || ""}`;
    proxy.web(req, res, { target: target.origin, agent: target.protocol === "https:" ? httpsAgent : httpAgent });
  } catch (error) {
    res.status(403).type("text/html").send(`<!doctype html><title>Solarion Archive</title><h1>Site not opened</h1><p>${escapeHtml(error.message)}</p>`);
  }
});

app.listen(PORT, HOST, () => {
  console.log(`Solarion Archive is running at http://${HOST}:${PORT}`);
  console.log(`Approved hosts: ${allowedHosts.join(", ")}`);
  if (ARCHIVE_PASSWORD) console.log("Access protection is enabled.");
});
