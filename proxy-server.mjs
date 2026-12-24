#!/usr/bin/env node
/**
 * FXS PROXY — Standalone Zero-Dependency HTTP/HTTPS CONNECT Forward Proxy
 * Author: SIFAT
 * GitHub: https://github.com/FX-SIF4T
 * Runtime: Node.js 18+ / 20+
 *
 * Designed for Facebook Messenger bots (GoatBot V2, Mirai, fca-unofficial,
 * ws3-fca), Axios, Puppeteer, cURL, and general VPS automation.
 *
 * Strict privacy: never logs passwords, Proxy-Authorization headers,
 * Authorization headers, cookies, tokens, or request/response bodies.
 */

import http from 'node:http';
import net from 'node:net';
import dns from 'node:dns';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PROJECT_NAME = 'FXS PROXY';
export const PROJECT_AUTHOR = 'SIFAT';
export const PROJECT_GITHUB = 'https://github.com/FX-SIF4T';
export const PROJECT_VERSION = '1.0.0';

const DEFAULT_PORT = 8080;
const DEFAULT_BIND_HOST = '0.0.0.0';
const DEFAULT_SOCKET_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_CONNECTIONS_PER_IP = 60;
const DEFAULT_RATE_LIMIT_PER_MINUTE = 600;
const MAX_LOGS = 250;

const HOP_BY_HOP_HEADERS = new Set([
  'proxy-authorization',
  'proxy-authenticate',
  'proxy-connection',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
]);

/**
 * Lightweight zero-dependency .env loader (does not overwrite existing env vars).
 */
export function loadDotEnv(envPath = path.resolve(process.cwd(), '.env')) {
  try {
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable .env file
  }
}

export function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

export function safeEqualDigest(aHex, bHex) {
  if (typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  if (aHex.length !== 64 || bHex.length !== 64) return false;
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

/**
 * Normalize hostname for domain checks & logging (lowercase, strip brackets & trailing dot).
 */
export function normalizeHostname(host) {
  if (!host || typeof host !== 'string') return '';
  let h = host.trim().toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) {
    h = h.slice(1, -1);
  }
  if (h.endsWith('.')) {
    h = h.slice(0, -1);
  }
  return h;
}

/**
 * Parse an IPv4 dotted-quad into a 32-bit unsigned integer, or null if invalid.
 */
function parseIpv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = ((result << 8) | num) >>> 0;
  }
  return result;
}

function inCidr4(ipInt, baseStr, prefixLen) {
  const baseInt = parseIpv4ToInt(baseStr);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS = [
  ['0.0.0.0', 8],       // Current / unspecified network
  ['10.0.0.0', 8],      // RFC1918 private
  ['100.64.0.0', 10],   // CGNAT / shared address space
  ['127.0.0.0', 8],     // Loopback
  ['169.254.0.0', 16],  // Link-local & cloud metadata (169.254.169.254)
  ['172.16.0.0', 12],   // RFC1918 private
  ['192.0.0.0', 24],    // IETF protocol assignments
  ['192.0.2.0', 24],    // TEST-NET-1
  ['192.168.0.0', 16],  // RFC1918 private
  ['198.18.0.0', 15],   // Benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24],  // TEST-NET-3
  ['224.0.0.0', 4],     // Multicast
  ['240.0.0.0', 4],     // Reserved / broadcast
];

export function isBlockedIpv4(ip) {
  const ipInt = parseIpv4ToInt(ip);
  if (ipInt === null) return true;
  return BLOCKED_IPV4_CIDRS.some(([base, prefix]) => inCidr4(ipInt, base, prefix));
}

/**
 * Expand an IPv6 address (with optional trailing dotted IPv4) into 8 16-bit groups.
 */
function expandIpv6(rawIp) {
  let ip = rawIp.trim().toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Convert trailing dotted IPv4 (e.g. ::ffff:127.0.0.1) to two hex hextets
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const ipv4Part = ip.slice(lastColon + 1);
    const v4Int = parseIpv4ToInt(ipv4Part);
    if (v4Int === null) return null;
    const high = ((v4Int >>> 16) & 0xffff).toString(16);
    const low = (v4Int & 0xffff).toString(16);
    ip = `${ip.slice(0, lastColon)}:${high}:${low}`;
  }

  const halves = ip.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (seg) => {
    if (!seg) return [];
    const parts = seg.split(':');
    const out = [];
    for (const p of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
      out.push(parseInt(p, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseGroups(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseGroups(halves[0]);
  const right = parseGroups(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array(missing).fill(0), ...right];
}

function groupsToIpv4(g6, g7) {
  return `${(g6 >>> 8) & 0xff}.${g6 & 0xff}.${(g7 >>> 8) & 0xff}.${g7 & 0xff}`;
}

export function isBlockedIpv6(rawIp) {
  const g = expandIpv6(rawIp);
  if (!g) return true;

  // :: (unspecified) and ::1 (loopback)
  const first7Zero = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0;
  if (first7Zero && (g[7] === 0 || g[7] === 1)) return true;

  // IPv4-mapped IPv6 ::ffff:0:0/96
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    return isBlockedIpv4(groupsToIpv4(g[6], g[7]));
  }

  // IPv4-compatible legacy ::/96
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return isBlockedIpv4(groupsToIpv4(g[6], g[7]));
  }

  // NAT64 well-known prefix 64:ff9b::/96
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return isBlockedIpv4(groupsToIpv4(g[6], g[7]));
  }

  // Unique local addresses fc00::/7
  if ((g[0] & 0xfe00) === 0xfc00) return true;

  // Link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfe80) return true;

  // Multicast ff00::/8
  if ((g[0] & 0xff00) === 0xff00) return true;

  // Documentation 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;

  return false;
}

/**
 * Returns true if the IP (v4 or v6) is private, loopback, link-local,
 * CGNAT, multicast, reserved, or otherwise disallowed for outbound proxying.
 */
export function isBlockedIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  const cleaned = normalizeHostname(ip);
  const family = net.isIP(cleaned);
  if (family === 4) return isBlockedIpv4(cleaned);
  if (family === 6) return isBlockedIpv6(cleaned);
  return true;
}

export function isBlockedHostname(hostname) {
  const h = normalizeHostname(hostname);
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === 'metadata.google.internal' ||
    h === 'metadata.internal'
  ) {
    return true;
  }
  if (net.isIP(h)) {
    return isBlockedIp(h);
  }
  return false;
}

/**
 * Match a hostname against a list of domain rules (exact or subdomain suffix).
 * Leading dots or wildcard prefixes (`*.example.com`) are normalized cleanly.
 */
export function matchesDomainRule(hostname, rules) {
  const h = normalizeHostname(hostname);
  if (!h || !Array.isArray(rules) || rules.length === 0) return false;
  for (const rawRule of rules) {
    if (!rawRule || typeof rawRule !== 'string') continue;
    let rule = normalizeHostname(rawRule);
    if (rule.startsWith('*.')) rule = rule.slice(2);
    if (rule.startsWith('.')) rule = rule.slice(1);
    if (!rule) continue;
    if (h === rule || h.endsWith(`.${rule}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Parse host[:port] from CONNECT authority target, supporting IPv4, domain, and [IPv6]:port.
 */
export function parseTargetHostPort(authority, defaultPort = 443) {
  if (!authority || typeof authority !== 'string') return null;
  const raw = authority.trim();
  if (!raw || raw.includes('/') || raw.includes('\\') || /\s/.test(raw)) return null;

  let hostname = '';
  let portStr = '';

  if (raw.startsWith('[')) {
    const closeIdx = raw.indexOf(']');
    if (closeIdx === -1) return null;
    hostname = raw.slice(1, closeIdx);
    const rest = raw.slice(closeIdx + 1);
    if (!rest) {
      portStr = String(defaultPort);
    } else if (rest.startsWith(':')) {
      portStr = rest.slice(1);
    } else {
      return null;
    }
  } else {
    const firstColon = raw.indexOf(':');
    const lastColon = raw.lastIndexOf(':');
    if (firstColon !== -1 && firstColon === lastColon) {
      hostname = raw.slice(0, firstColon);
      portStr = raw.slice(firstColon + 1);
    } else if (firstColon === -1) {
      hostname = raw;
      portStr = String(defaultPort);
    } else {
      // Unbracketed IPv6 without port
      hostname = raw;
      portStr = String(defaultPort);
    }
  }

  hostname = normalizeHostname(hostname);
  if (!hostname) return null;
  if (!/^\d+$/.test(portStr)) return null;
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { hostname, port };
}

/**
 * Resolve DNS once and verify ALL returned addresses pass SSRF protection.
 * Returns the pinned `{ address, family }` so callers never re-resolve (prevents DNS rebinding).
 */
export async function resolveSafeAddress(hostname, { allowPrivateTargetsForTesting = false } = {}) {
  const cleanHost = normalizeHostname(hostname);
  if (!cleanHost) {
    const err = new Error('Invalid destination hostname');
    err.code = 'INVALID_HOST';
    throw err;
  }

  const ipFamily = net.isIP(cleanHost);
  if (ipFamily) {
    if (!allowPrivateTargetsForTesting && isBlockedIp(cleanHost)) {
      const err = new Error('Blocked private or reserved IP address');
      err.code = 'SSRF_BLOCKED';
      throw err;
    }
    return { address: cleanHost, family: ipFamily };
  }

  if (!allowPrivateTargetsForTesting && isBlockedHostname(cleanHost)) {
    const err = new Error('Blocked local or reserved hostname');
    err.code = 'SSRF_BLOCKED';
    throw err;
  }

  let results;
  try {
    results = await dns.promises.lookup(cleanHost, { all: true, verbatim: true });
  } catch {
    const err = new Error(`DNS lookup failed for ${cleanHost}`);
    err.code = 'DNS_ERROR';
    throw err;
  }

  if (!Array.isArray(results) || results.length === 0) {
    const err = new Error(`No DNS records found for ${cleanHost}`);
    err.code = 'DNS_ERROR';
    throw err;
  }

  for (const record of results) {
    if (!allowPrivateTargetsForTesting && isBlockedIp(record.address)) {
      const err = new Error('Destination resolves to a blocked private or reserved IP address');
      err.code = 'SSRF_BLOCKED';
      throw err;
    }
  }

  // Prefer IPv4 when available for broader VPS outbound compatibility
  const preferred = results.find((r) => r.family === 4) || results[0];
  return { address: preferred.address, family: preferred.family };
}

/**
 * Parse Proxy-Authorization Basic header and verify against user digests using timingSafeEqual.
 * Supports multi-user entries: [{ username, passwordHash, enabled }]
 */
export function verifyBasicAuthHeader(headerValue, users) {
  if (!headerValue || typeof headerValue !== 'string') return { ok: false, username: null };
  const spaceIdx = headerValue.indexOf(' ');
  if (spaceIdx === -1) return { ok: false, username: null };
  const scheme = headerValue.slice(0, spaceIdx).trim().toLowerCase();
  if (scheme !== 'basic') return { ok: false, username: null };

  const encoded = headerValue.slice(spaceIdx + 1).trim();
  if (!encoded) return { ok: false, username: null };

  let decoded;
  try {
    decoded = Buffer.from(encoded, 'base64').toString('utf8');
  } catch {
    return { ok: false, username: null };
  }

  const colonIdx = decoded.indexOf(':');
  if (colonIdx === -1) return { ok: false, username: null };

  const providedUser = decoded.slice(0, colonIdx);
  const providedPass = decoded.slice(colonIdx + 1);
  if (!providedUser) return { ok: false, username: null };

  const providedUserHash = sha256Hex(providedUser);
  const providedPassHash = sha256Hex(providedPass);

  let matchedUser = null;
  for (const entry of users) {
    if (!entry || entry.enabled === false) continue;
    const expectedUserHash = entry.usernameHash || sha256Hex(entry.username);
    const expectedPassHash = entry.passwordHash;
    const userOk = safeEqualDigest(providedUserHash, expectedUserHash);
    const passOk = safeEqualDigest(providedPassHash, expectedPassHash);
    // Do not short-circuit early before checking both digests
    if (userOk && passOk) {
      matchedUser = entry.username;
    }
  }

  return matchedUser ? { ok: true, username: matchedUser } : { ok: false, username: null };
}

/**
 * Parse comma-separated domain rules.
 */
export function parseDomainList(value) {
  if (Array.isArray(value)) {
    return value.map((d) => normalizeHostname(d)).filter(Boolean);
  }
  if (!value || typeof value !== 'string') return [];
  return value
    .split(/[,\n]/)
    .map((d) => normalizeHostname(d))
    .filter(Boolean);
}

/**
 * Load proxy users from environment variables or optional JSON file.
 * Supports:
 * - PROXY_USER + PROXY_PASS
 * - PROXY_USERS (JSON array of { username, password, enabled? })
 * - PROXY_USERS_FILE (path to JSON file with same structure)
 */
export function loadUsersFromEnv(env = process.env) {
  const users = [];
  const seen = new Set();

  const addUser = (username, password, enabled = true, passwordHash = null) => {
    const clean = String(username || '').trim();
    if (!clean || seen.has(clean)) return;
    const digest = passwordHash || sha256Hex(String(password ?? ''));
    seen.add(clean);
    users.push({
      username: clean,
      usernameHash: sha256Hex(clean),
      passwordHash: digest,
      enabled: enabled !== false,
    });
  };

  if (env.PROXY_USER && env.PROXY_PASS) {
    addUser(env.PROXY_USER, env.PROXY_PASS, true);
  }

  if (env.PROXY_USERS) {
    try {
      const parsed = JSON.parse(env.PROXY_USERS);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.username && (item.password !== undefined || item.passwordHash)) {
            addUser(item.username, item.password, item.enabled, item.passwordHash);
          }
        }
      }
    } catch {
      // Ignore malformed PROXY_USERS JSON
    }
  }

  if (env.PROXY_USERS_FILE) {
    try {
      const resolvedPath = path.resolve(env.PROXY_USERS_FILE);
      if (fs.existsSync(resolvedPath)) {
        const parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.username && (item.password !== undefined || item.passwordHash)) {
              addUser(item.username, item.password, item.enabled, item.passwordHash);
            }
          }
        }
      }
    } catch {
      // Ignore unreadable PROXY_USERS_FILE
    }
  }

  return users;
}

function sendHttpError(res, statusCode, message, extraHeaders = {}) {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      // noop
    }
    return;
  }
  const body = `${statusCode} ${message}\n`;
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    Connection: 'close',
    ...extraHeaders,
  });
  res.end(body);
}

function sendSocketError(socket, statusCode, statusText, extraHeaders = {}) {
  if (socket.destroyed || !socket.writable) return;
  let headers = `HTTP/1.1 ${statusCode} ${statusText}\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\n`;
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers += `${k}: ${v}\r\n`;
  }
  const body = `${statusCode} ${statusText}\n`;
  headers += `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
  try {
    socket.end(headers);
  } catch {
    socket.destroy();
  }
}

function sanitizeClientIp(addr) {
  if (!addr) return 'unknown';
  if (addr.startsWith('::ffff:')) return addr.slice(7);
  return addr;
}

/**
 * Create a configurable FXS PROXY server instance.
 */
export function createProxyServer(initialOptions = {}) {
  const state = {
    port: Number(initialOptions.port ?? process.env.PORT ?? DEFAULT_PORT),
    bindHost: String(initialOptions.bindHost ?? process.env.BIND_HOST ?? DEFAULT_BIND_HOST),
    requireAuth: Boolean(
      initialOptions.requireAuth !== undefined
        ? initialOptions.requireAuth
        : (initialOptions.users?.length || 0) > 0,
    ),
    socketTimeoutMs: Number(initialOptions.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS),
    maxConnectionsPerIp: Number(
      initialOptions.maxConnectionsPerIp ?? DEFAULT_MAX_CONNECTIONS_PER_IP,
    ),
    rateLimitPerMinute: Number(
      initialOptions.rateLimitPerMinute ?? DEFAULT_RATE_LIMIT_PER_MINUTE,
    ),
    domainMode: initialOptions.domainMode || 'off', // 'off' | 'allowlist' | 'blocklist'
    allowlist: parseDomainList(initialOptions.allowlist || []),
    blocklist: parseDomainList(initialOptions.blocklist || []),
    users: (initialOptions.users || []).map((u) => ({
      username: String(u.username),
      usernameHash: u.usernameHash || sha256Hex(String(u.username)),
      passwordHash: u.passwordHash || sha256Hex(String(u.password ?? '')),
      enabled: u.enabled !== false,
    })),
    allowPrivateTargetsForTesting: Boolean(initialOptions.allowPrivateTargetsForTesting),
    logToStdout: Boolean(initialOptions.logToStdout),
  };

  const metrics = {
    startedAt: null,
    activeConnections: 0,
    totalConnections: 0,
    totalRequests: 0,
    totalBlocked: 0,
    totalAuthFailures: 0,
    totalBytesIn: 0,
    totalBytesOut: 0,
  };

  const logs = [];
  let nextLogId = 1;
  const activeSockets = new Set();
  const activeByIp = new Map();
  const rateBuckets = new Map();

  function addLogEntry({ method, targetHost, status, durationMs, bytesIn, bytesOut, clientIp }) {
    const entry = {
      id: nextLogId++,
      timestamp: new Date().toISOString(),
      method: String(method || 'UNKNOWN').slice(0, 16),
      targetHost: normalizeHostname(targetHost) || String(targetHost || '-').slice(0, 120),
      status: Number(status) || 0,
      durationMs: Math.max(0, Math.round(Number(durationMs) || 0)),
      bytesIn: Math.max(0, Math.round(Number(bytesIn) || 0)),
      bytesOut: Math.max(0, Math.round(Number(bytesOut) || 0)),
      clientIp: sanitizeClientIp(clientIp),
    };
    logs.unshift(entry);
    if (logs.length > MAX_LOGS) {
      logs.length = MAX_LOGS;
    }
    if (state.logToStdout) {
      console.log(
        `[${entry.timestamp}] ${entry.method} ${entry.targetHost} -> ${entry.status} (${entry.durationMs}ms, in:${entry.bytesIn}B, out:${entry.bytesOut}B)`,
      );
    }
  }

  function checkRateLimit(clientIp) {
    if (state.rateLimitPerMinute <= 0) return true;
    const now = Date.now();
    const windowMs = 60_000;
    let bucket = rateBuckets.get(clientIp);
    if (!bucket || now - bucket.start >= windowMs) {
      bucket = { start: now, count: 0 };
      rateBuckets.set(clientIp, bucket);
    }
    bucket.count += 1;
    // Periodically prune stale buckets
    if (rateBuckets.size > 500) {
      for (const [ip, b] of rateBuckets.entries()) {
        if (now - b.start >= windowMs) rateBuckets.delete(ip);
      }
    }
    return bucket.count <= state.rateLimitPerMinute;
  }

  function trackSocketConnection(socket) {
    const clientIp = sanitizeClientIp(socket.remoteAddress);
    const currentCount = activeByIp.get(clientIp) || 0;
    if (state.maxConnectionsPerIp > 0 && currentCount >= state.maxConnectionsPerIp) {
      socket.destroy();
      return false;
    }
    activeSockets.add(socket);
    activeByIp.set(clientIp, currentCount + 1);
    metrics.activeConnections += 1;
    metrics.totalConnections += 1;

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      activeSockets.delete(socket);
      metrics.activeConnections = Math.max(0, metrics.activeConnections - 1);
      const c = (activeByIp.get(clientIp) || 1) - 1;
      if (c <= 0) activeByIp.delete(clientIp);
      else activeByIp.set(clientIp, c);
    };
    socket.on('close', cleanup);
    socket.on('error', () => {
      cleanup();
    });
    return true;
  }

  function isDomainAllowed(hostname) {
    if (state.domainMode === 'allowlist') {
      return matchesDomainRule(hostname, state.allowlist);
    }
    if (state.domainMode === 'blocklist') {
      return !matchesDomainRule(hostname, state.blocklist);
    }
    // Even if domainMode is off, respect non-empty explicit blocklist for backwards compatibility with env vars
    if (state.blocklist.length > 0 && matchesDomainRule(hostname, state.blocklist)) {
      return false;
    }
    return true;
  }

  function checkAuth(proxyAuthHeader) {
    if (!state.requireAuth) {
      return { ok: true, username: null };
    }
    if (state.users.filter((u) => u.enabled !== false).length === 0) {
      return { ok: false, username: null };
    }
    return verifyBasicAuthHeader(proxyAuthHeader, state.users);
  }

  const server = http.createServer(async (req, res) => {
    const startMs = Date.now();
    const clientIp = sanitizeClientIp(req.socket?.remoteAddress);
    metrics.totalRequests += 1;

    if (!checkRateLimit(clientIp)) {
      metrics.totalBlocked += 1;
      addLogEntry({
        method: req.method,
        targetHost: 'rate-limit',
        status: 429,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendHttpError(res, 429, 'Too Many Requests');
    }

    const auth = checkAuth(req.headers['proxy-authorization']);
    if (!auth.ok) {
      metrics.totalAuthFailures += 1;
      addLogEntry({
        method: req.method,
        targetHost: 'auth-required',
        status: 407,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendHttpError(res, 407, 'Proxy Authentication Required', {
        'Proxy-Authenticate': 'Basic realm="FXS PROXY"',
      });
    }

    // Parse full target URL for HTTP forward proxy request
    let targetUrl;
    try {
      const rawUrl = req.url || '';
      if (/^https?:\/\//i.test(rawUrl)) {
        targetUrl = new URL(rawUrl);
      } else if (req.headers.host) {
        targetUrl = new URL(`http://${req.headers.host}${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`);
      } else {
        throw new Error('Missing URL');
      }
    } catch {
      addLogEntry({
        method: req.method,
        targetHost: 'invalid-url',
        status: 400,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendHttpError(res, 400, 'Bad Request');
    }

    if (targetUrl.protocol !== 'http:') {
      addLogEntry({
        method: req.method,
        targetHost: targetUrl.hostname,
        status: 400,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendHttpError(res, 400, 'Use CONNECT for HTTPS or provide an http:// URL');
    }

    const targetHost = normalizeHostname(targetUrl.hostname);
    const targetPort = targetUrl.port ? Number(targetUrl.port) : 80;
    if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
      return sendHttpError(res, 400, 'Invalid target port');
    }

    if (!isDomainAllowed(targetHost)) {
      metrics.totalBlocked += 1;
      addLogEntry({
        method: req.method,
        targetHost,
        status: 403,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendHttpError(res, 403, 'Forbidden by domain policy');
    }

    let resolved;
    try {
      resolved = await resolveSafeAddress(targetHost, {
        allowPrivateTargetsForTesting: state.allowPrivateTargetsForTesting,
      });
    } catch (err) {
      const status = err.code === 'SSRF_BLOCKED' ? 403 : 502;
      if (status === 403) metrics.totalBlocked += 1;
      addLogEntry({
        method: req.method,
        targetHost,
        status,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendHttpError(res, status, status === 403 ? 'Forbidden target address' : 'Bad Gateway');
    }

    // Build sanitized upstream headers (strip proxy-auth and hop-by-hop headers)
    const outgoingHeaders = {};
    for (const [key, value] of Object.entries(req.headers)) {
      const lower = key.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(lower)) continue;
      if (value !== undefined) {
        outgoingHeaders[key] = value;
      }
    }
    outgoingHeaders.host = targetUrl.host;

    let bytesIn = 0;
    let bytesOut = 0;
    let statusCode = 502;
    let logged = false;

    const finalizeLog = (code) => {
      if (logged) return;
      logged = true;
      metrics.totalBytesIn += bytesIn;
      metrics.totalBytesOut += bytesOut;
      addLogEntry({
        method: req.method,
        targetHost,
        status: code,
        durationMs: Date.now() - startMs,
        bytesIn,
        bytesOut,
        clientIp,
      });
    };

    const proxyReq = http.request(
      {
        hostname: resolved.address,
        port: targetPort,
        method: req.method,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        headers: outgoingHeaders,
        timeout: state.socketTimeoutMs,
        // Pin the already-validated IP so DNS rebinding is impossible
        lookup: (_host, _opts, cb) => cb(null, resolved.address, resolved.family),
      },
      (proxyRes) => {
        statusCode = proxyRes.statusCode || 502;
        const responseHeaders = {};
        for (const [k, v] of Object.entries(proxyRes.headers)) {
          if (!HOP_BY_HOP_HEADERS.has(k.toLowerCase()) && v !== undefined) {
            responseHeaders[k] = v;
          }
        }
        res.writeHead(statusCode, responseHeaders);
        proxyRes.on('data', (chunk) => {
          bytesOut += chunk.length;
        });
        proxyRes.pipe(res);
        proxyRes.on('end', () => finalizeLog(statusCode));
      },
    );

    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      sendHttpError(res, 504, 'Gateway Timeout');
      finalizeLog(504);
    });

    proxyReq.on('error', () => {
      sendHttpError(res, 502, 'Bad Gateway');
      finalizeLog(502);
    });

    req.on('data', (chunk) => {
      bytesIn += chunk.length;
    });
    req.on('aborted', () => {
      proxyReq.destroy();
      finalizeLog(499);
    });
    req.pipe(proxyReq);
  });

  // HTTPS CONNECT tunneling
  server.on('connect', async (req, clientSocket, head) => {
    const startMs = Date.now();
    const clientIp = sanitizeClientIp(clientSocket.remoteAddress);
    metrics.totalRequests += 1;

    clientSocket.setTimeout(state.socketTimeoutMs);
    clientSocket.on('timeout', () => clientSocket.destroy());
    clientSocket.on('error', () => {});

    if (!checkRateLimit(clientIp)) {
      metrics.totalBlocked += 1;
      addLogEntry({
        method: 'CONNECT',
        targetHost: 'rate-limit',
        status: 429,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendSocketError(clientSocket, 429, 'Too Many Requests');
    }

    const auth = checkAuth(req.headers['proxy-authorization']);
    if (!auth.ok) {
      metrics.totalAuthFailures += 1;
      addLogEntry({
        method: 'CONNECT',
        targetHost: 'auth-required',
        status: 407,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendSocketError(clientSocket, 407, 'Proxy Authentication Required', {
        'Proxy-Authenticate': 'Basic realm="FXS PROXY"',
      });
    }

    const parsed = parseTargetHostPort(req.url, 443);
    if (!parsed) {
      addLogEntry({
        method: 'CONNECT',
        targetHost: 'invalid-target',
        status: 400,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendSocketError(clientSocket, 400, 'Bad Request');
    }

    const { hostname: targetHost, port: targetPort } = parsed;

    if (!isDomainAllowed(targetHost)) {
      metrics.totalBlocked += 1;
      addLogEntry({
        method: 'CONNECT',
        targetHost,
        status: 403,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendSocketError(clientSocket, 403, 'Forbidden');
    }

    let resolved;
    try {
      resolved = await resolveSafeAddress(targetHost, {
        allowPrivateTargetsForTesting: state.allowPrivateTargetsForTesting,
      });
    } catch (err) {
      const status = err.code === 'SSRF_BLOCKED' ? 403 : 502;
      if (status === 403) metrics.totalBlocked += 1;
      addLogEntry({
        method: 'CONNECT',
        targetHost,
        status,
        durationMs: Date.now() - startMs,
        bytesIn: 0,
        bytesOut: 0,
        clientIp,
      });
      return sendSocketError(
        clientSocket,
        status,
        status === 403 ? 'Forbidden' : 'Bad Gateway',
      );
    }

    let bytesIn = 0;
    let bytesOut = 0;
    let logged = false;
    let upstreamSocket = null;

    const finalizeLog = (status) => {
      if (logged) return;
      logged = true;
      metrics.totalBytesIn += bytesIn;
      metrics.totalBytesOut += bytesOut;
      addLogEntry({
        method: 'CONNECT',
        targetHost: targetPort === 443 ? targetHost : `${targetHost}:${targetPort}`,
        status,
        durationMs: Date.now() - startMs,
        bytesIn,
        bytesOut,
        clientIp,
      });
    };

    try {
      upstreamSocket = net.connect({
        host: resolved.address,
        port: targetPort,
        family: resolved.family,
      });
    } catch {
      finalizeLog(502);
      return sendSocketError(clientSocket, 502, 'Bad Gateway');
    }

    upstreamSocket.setTimeout(state.socketTimeoutMs);
    upstreamSocket.on('timeout', () => {
      upstreamSocket.destroy();
      clientSocket.destroy();
    });

    upstreamSocket.on('error', () => {
      if (!logged) {
        sendSocketError(clientSocket, 502, 'Bad Gateway');
        finalizeLog(502);
      }
      clientSocket.destroy();
    });

    clientSocket.on('error', () => {
      upstreamSocket?.destroy();
    });

    clientSocket.on('close', () => {
      upstreamSocket?.destroy();
      finalizeLog(200);
    });

    upstreamSocket.on('close', () => {
      clientSocket.destroy();
      finalizeLog(200);
    });

    upstreamSocket.on('connect', () => {
      if (clientSocket.destroyed) {
        upstreamSocket.destroy();
        return;
      }
      clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: FXS-PROXY/1.0\r\n\r\n');
      if (head && head.length > 0) {
        bytesIn += head.length;
        upstreamSocket.write(head);
      }

      clientSocket.on('data', (chunk) => {
        bytesIn += chunk.length;
      });
      upstreamSocket.on('data', (chunk) => {
        bytesOut += chunk.length;
      });

      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });
  });

  server.on('connection', (socket) => {
    trackSocketConnection(socket);
  });

  server.on('clientError', (_err, socket) => {
    if (socket.writable && !socket.destroyed) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    }
  });

  server.headersTimeout = 15_000;
  server.requestTimeout = state.socketTimeoutMs;

  return {
    server,
    start() {
      return new Promise((resolve, reject) => {
        const onError = (err) => {
          server.removeListener('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          const addr = server.address();
          if (addr && typeof addr === 'object') {
            state.port = addr.port;
            state.bindHost = addr.address;
          }
          metrics.startedAt = Date.now();
          resolve(addr);
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(state.port, state.bindHost);
      });
    },
    stop() {
      return new Promise((resolve) => {
        for (const sock of activeSockets) {
          sock.destroy();
        }
        activeSockets.clear();
        if (!server.listening) {
          metrics.startedAt = null;
          return resolve();
        }
        server.close(() => {
          metrics.startedAt = null;
          resolve();
        });
      });
    },
    getStatus() {
      const addr = server.address();
      return {
        running: server.listening,
        projectName: PROJECT_NAME,
        author: PROJECT_AUTHOR,
        version: PROJECT_VERSION,
        bindHost: addr && typeof addr === 'object' ? addr.address : state.bindHost,
        port: addr && typeof addr === 'object' ? addr.port : state.port,
        uptimeSeconds: metrics.startedAt ? Math.floor((Date.now() - metrics.startedAt) / 1000) : 0,
        activeConnections: metrics.activeConnections,
        totalConnections: metrics.totalConnections,
        totalRequests: metrics.totalRequests,
        totalBlocked: metrics.totalBlocked,
        totalAuthFailures: metrics.totalAuthFailures,
        totalBytesIn: metrics.totalBytesIn,
        totalBytesOut: metrics.totalBytesOut,
        authRequired: state.requireAuth,
        userCount: state.users.filter((u) => u.enabled !== false).length,
      };
    },
    getConfig() {
      return {
        port: state.port,
        bindHost: state.bindHost,
        requireAuth: state.requireAuth,
        socketTimeoutMs: state.socketTimeoutMs,
        maxConnectionsPerIp: state.maxConnectionsPerIp,
        rateLimitPerMinute: state.rateLimitPerMinute,
        domainMode: state.domainMode,
        allowlist: [...state.allowlist],
        blocklist: [...state.blocklist],
        users: state.users.map((u) => ({
          username: u.username,
          enabled: u.enabled !== false,
        })),
      };
    },
    updateConfig(patch = {}) {
      if (typeof patch.requireAuth === 'boolean') {
        state.requireAuth = patch.requireAuth;
      }
      if (patch.socketTimeoutMs !== undefined) {
        const val = Number(patch.socketTimeoutMs);
        if (Number.isFinite(val) && val >= 2000 && val <= 300_000) {
          state.socketTimeoutMs = Math.round(val);
          server.requestTimeout = state.socketTimeoutMs;
        }
      }
      if (patch.maxConnectionsPerIp !== undefined) {
        const val = Number(patch.maxConnectionsPerIp);
        if (Number.isFinite(val) && val >= 1 && val <= 1000) {
          state.maxConnectionsPerIp = Math.round(val);
        }
      }
      if (patch.rateLimitPerMinute !== undefined) {
        const val = Number(patch.rateLimitPerMinute);
        if (Number.isFinite(val) && val >= 0 && val <= 100_000) {
          state.rateLimitPerMinute = Math.round(val);
        }
      }
      if (['off', 'allowlist', 'blocklist'].includes(patch.domainMode)) {
        state.domainMode = patch.domainMode;
      }
      if (patch.allowlist !== undefined) {
        state.allowlist = parseDomainList(patch.allowlist);
      }
      if (patch.blocklist !== undefined) {
        state.blocklist = parseDomainList(patch.blocklist);
      }
      return this.getConfig();
    },
    upsertUser(username, password, enabled = true) {
      const clean = String(username || '').trim();
      if (!clean || clean.length > 64) {
        throw new Error('Username must be between 1 and 64 characters');
      }
      if (clean.includes(':')) {
        throw new Error('Username cannot contain a colon (:) character in HTTP Basic Auth');
      }
      const existingIdx = state.users.findIndex((u) => u.username === clean);
      if (existingIdx !== -1) {
        if (typeof password === 'string' && password.length > 0) {
          state.users[existingIdx].passwordHash = sha256Hex(password);
        }
        state.users[existingIdx].enabled = enabled !== false;
      } else {
        if (typeof password !== 'string' || password.length === 0) {
          throw new Error('Password is required for a new proxy user');
        }
        state.users.push({
          username: clean,
          usernameHash: sha256Hex(clean),
          passwordHash: sha256Hex(password),
          enabled: enabled !== false,
        });
      }
      return this.getConfig().users;
    },
    removeUser(username) {
      const clean = String(username || '').trim();
      const idx = state.users.findIndex((u) => u.username === clean);
      if (idx === -1) return false;
      state.users.splice(idx, 1);
      return true;
    },
    getLogs() {
      return [...logs];
    },
    clearLogs() {
      logs.length = 0;
    },
  };
}

function printBanner(status) {
  console.log('');
  console.log('====================================================');
  console.log(`  ${PROJECT_NAME} v${PROJECT_VERSION} — HTTP/HTTPS Forward Proxy`);
  console.log(`  Author: ${PROJECT_AUTHOR} | GitHub: ${PROJECT_GITHUB}`);
  console.log('----------------------------------------------------');
  console.log(`  Listening : ${status.bindHost}:${status.port}`);
  console.log(`  Auth Mode : ${status.authRequired ? `Enabled (${status.userCount} user${status.userCount === 1 ? '' : 's'})` : 'OPEN (NOT RECOMMENDED on public VPS)'}`);
  console.log('  Protocols : HTTP Forward + HTTPS CONNECT Tunnel');
  console.log('  Security  : SSRF/Private-IP Shield + TimingSafe Auth');
  console.log('====================================================');
  console.log('');
}

// Run standalone when invoked directly: `node proxy-server.mjs`
const isDirectRun =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  loadDotEnv();
  const users = loadUsersFromEnv(process.env);
  const explicitAuth = process.env.REQUIRE_AUTH;
  const requireAuth =
    explicitAuth !== undefined
      ? explicitAuth.toLowerCase() !== 'false' && explicitAuth !== '0'
      : users.length > 0;

  const domainMode = process.env.ALLOW_DOMAINS
    ? 'allowlist'
    : process.env.BLOCK_DOMAINS
      ? 'blocklist'
      : 'off';

  const proxy = createProxyServer({
    port: Number(process.env.PORT || DEFAULT_PORT),
    bindHost: process.env.BIND_HOST || DEFAULT_BIND_HOST,
    requireAuth,
    users,
    socketTimeoutMs: Number(process.env.SOCKET_TIMEOUT_MS || DEFAULT_SOCKET_TIMEOUT_MS),
    maxConnectionsPerIp: Number(process.env.MAX_CONNECTIONS_PER_IP || DEFAULT_MAX_CONNECTIONS_PER_IP),
    rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || DEFAULT_RATE_LIMIT_PER_MINUTE),
    domainMode,
    allowlist: parseDomainList(process.env.ALLOW_DOMAINS || ''),
    blocklist: parseDomainList(process.env.BLOCK_DOMAINS || ''),
    logToStdout: true,
  });

  proxy
    .start()
    .then(() => {
      printBanner(proxy.getStatus());
      if (!requireAuth) {
        console.warn(
          '[FXS PROXY] Warning: Proxy authentication is disabled. Set PROXY_USER and PROXY_PASS in .env before exposing this port publicly.',
        );
      }
    })
    .catch((err) => {
      console.error(`[FXS PROXY] Failed to start: ${err.message}`);
      process.exit(1);
    });

  const shutdown = async (signal) => {
    console.log(`\n[FXS PROXY] Received ${signal}. Shutting down gracefully...`);
    await proxy.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
