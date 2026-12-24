import express from 'express';
import http from 'node:http';
import tls from 'node:tls';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  createProxyServer,
  loadUsersFromEnv,
  parseDomainList,
  sha256Hex,
  safeEqualDigest,
  PROJECT_NAME,
  PROJECT_AUTHOR,
  PROJECT_VERSION,
} from './proxy-server.mjs';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WEB_PORT = Number(process.env.DASHBOARD_PORT || 3000);
const PROXY_PORT = Number(process.env.PROXY_PORT || 8080);
const PROXY_BIND_HOST = process.env.PROXY_BIND_HOST || '127.0.0.1';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const envAdminPassword = (process.env.ADMIN_PASSWORD || '').trim();
let claimedAdminHash: { salt: string; hash: string } | null = null;
const sessions = new Map<string, { expiresAt: number }>();

function getAuthMode(): 'env' | 'setup' | 'password' {
  if (envAdminPassword.length > 0) return 'env';
  if (!claimedAdminHash) return 'setup';
  return 'password';
}

function hashPasswordScrypt(password: string): Promise<{ salt: string; hash: string }> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) return reject(err);
      resolve({ salt, hash: derived.toString('hex') });
    });
  });
}

function verifyPasswordScrypt(password: string, record: { salt: string; hash: string }): Promise<boolean> {
  return new Promise((resolve) => {
    crypto.scrypt(password, record.salt, 64, (err, derived) => {
      if (err) return resolve(false);
      const expected = Buffer.from(record.hash, 'hex');
      if (expected.length !== derived.length) return resolve(false);
      resolve(crypto.timingSafeEqual(expected, derived));
    });
  });
}

function createSessionToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS });
  if (sessions.size > 200) {
    const now = Date.now();
    for (const [k, v] of sessions.entries()) {
      if (v.expiresAt <= now) sessions.delete(k);
    }
  }
  return token;
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    if (session) sessions.delete(token);
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
  next();
}

function runLiveProxyTest({
  proxyHost,
  proxyPort,
  username,
  password,
  timeoutMs = 10_000,
}: {
  proxyHost: string;
  proxyPort: number;
  username?: string;
  password?: string;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  statusCode: number;
  outboundIp?: string;
  latencyMs: number;
  viaProxy: string;
  error?: string;
}> {
  const startedAt = Date.now();
  const targetHost = 'api.ipify.org';
  const targetPort = 443;
  const connectHost = proxyHost === '0.0.0.0' || proxyHost === '::' ? '127.0.0.1' : proxyHost;
  const viaProxy = `${connectHost}:${proxyPort}`;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: {
      ok: boolean;
      statusCode: number;
      outboundIp?: string;
      viaProxy: string;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      resolve({
        ...result,
        latencyMs: Math.max(1, Date.now() - startedAt),
      });
    };

    const headers: Record<string, string> = {
      Host: `${targetHost}:${targetPort}`,
    };
    if (username && password !== undefined) {
      const encoded = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
      headers['Proxy-Authorization'] = `Basic ${encoded}`;
    }

    const req = http.request({
      host: connectHost,
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers,
      timeout: timeoutMs,
    });

    req.on('timeout', () => {
      req.destroy();
      finish({
        ok: false,
        statusCode: 504,
        viaProxy,
        error: 'Proxy check timed out while connecting to api.ipify.org.',
      });
    });

    req.on('error', (err) => {
      finish({
        ok: false,
        statusCode: 502,
        viaProxy,
        error: `Could not reach local proxy at ${viaProxy}: ${err.message}`,
      });
    });

    req.on('connect', (res, socket) => {
      const code = res.statusCode || 500;
      if (code !== 200) {
        socket.destroy();
        if (code === 407) {
          return finish({
            ok: false,
            statusCode: 407,
            viaProxy,
            error: 'Proxy authentication required (407). Enter valid proxy credentials to test.',
          });
        }
        if (code === 403) {
          return finish({
            ok: false,
            statusCode: 403,
            viaProxy,
            error: 'Blocked by proxy security or domain policy (403).',
          });
        }
        return finish({
          ok: false,
          statusCode: code,
          viaProxy,
          error: `Proxy tunnel failed with HTTP ${code}.`,
        });
      }

      const tlsSocket = tls.connect({
        socket,
        servername: targetHost,
        timeout: timeoutMs,
      });

      let rawResponse = '';

      tlsSocket.on('timeout', () => {
        tlsSocket.destroy();
        finish({
          ok: false,
          statusCode: 504,
          viaProxy,
          error: 'TLS connection to api.ipify.org timed out.',
        });
      });

      tlsSocket.on('error', (err) => {
        tlsSocket.destroy();
        finish({
          ok: false,
          statusCode: 502,
          viaProxy,
          error: `Outbound TLS check failed: ${err.message}`,
        });
      });

      tlsSocket.on('secureConnect', () => {
        tlsSocket.write(
          `GET /?format=json HTTP/1.1\r\nHost: ${targetHost}\r\nUser-Agent: FXS-PROXY/1.0\r\nConnection: close\r\n\r\n`,
        );
      });

      tlsSocket.on('data', (chunk) => {
        rawResponse += chunk.toString('utf8');
        if (rawResponse.length > 16_384) {
          tlsSocket.destroy();
        }
      });

      tlsSocket.on('end', () => {
        const splitIdx = rawResponse.indexOf('\r\n\r\n');
        const head = splitIdx !== -1 ? rawResponse.slice(0, splitIdx) : rawResponse;
        const body = splitIdx !== -1 ? rawResponse.slice(splitIdx + 4) : '';
        const statusLine = head.split('\r\n')[0] || '';
        const match = statusLine.match(/\s(\d{3})\s?/);
        const httpStatus = match ? Number(match[1]) : 200;

        try {
          const jsonStart = body.indexOf('{');
          const jsonEnd = body.lastIndexOf('}');
          if (jsonStart !== -1 && jsonEnd > jsonStart) {
            const parsed = JSON.parse(body.slice(jsonStart, jsonEnd + 1));
            if (parsed && typeof parsed.ip === 'string') {
              return finish({
                ok: true,
                statusCode: httpStatus,
                outboundIp: parsed.ip,
                viaProxy,
              });
            }
          }
          finish({
            ok: false,
            statusCode: httpStatus,
            viaProxy,
            error: 'Received unexpected response format from api.ipify.org.',
          });
        } catch {
          finish({
            ok: false,
            statusCode: httpStatus,
            viaProxy,
            error: 'Could not parse JSON IP response from api.ipify.org.',
          });
        }
      });
    });

    req.end();
  });
}

async function startServer() {
  const initialUsers = loadUsersFromEnv(process.env);
  const explicitAuth = process.env.REQUIRE_AUTH;
  const requireAuth =
    explicitAuth !== undefined
      ? explicitAuth.toLowerCase() !== 'false' && explicitAuth !== '0'
      : initialUsers.length > 0;

  const domainMode = process.env.ALLOW_DOMAINS
    ? 'allowlist'
    : process.env.BLOCK_DOMAINS
      ? 'blocklist'
      : 'off';

  const proxy = createProxyServer({
    port: PROXY_PORT,
    bindHost: PROXY_BIND_HOST,
    requireAuth,
    users: initialUsers,
    socketTimeoutMs: Number(process.env.SOCKET_TIMEOUT_MS || 30_000),
    maxConnectionsPerIp: Number(process.env.MAX_CONNECTIONS_PER_IP || 60),
    rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE || 600),
    domainMode,
    allowlist: parseDomainList(process.env.ALLOW_DOMAINS || ''),
    blocklist: parseDomainList(process.env.BLOCK_DOMAINS || ''),
    logToStdout: false,
  });

  try {
    await proxy.start();
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EADDRINUSE') {
      const fallbackProxy = createProxyServer({
        port: 0,
        bindHost: '127.0.0.1',
        requireAuth,
        users: initialUsers,
        logToStdout: false,
      });
      await fallbackProxy.start();
      Object.assign(proxy, fallbackProxy);
    } else {
      throw err;
    }
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (err && err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Invalid JSON request body.' });
      }
      next(err);
    },
  );

  app.get('/api/auth/state', (req, res) => {
    const token = extractBearerToken(req);
    const session = token ? sessions.get(token) : undefined;
    const authenticated = Boolean(session && session.expiresAt > Date.now());
    res.json({
      mode: getAuthMode(),
      authenticated,
      projectName: PROJECT_NAME,
      author: PROJECT_AUTHOR,
      version: PROJECT_VERSION,
    });
  });

  app.post('/api/auth/setup', async (req, res) => {
    if (getAuthMode() !== 'setup') {
      return res.status(403).json({ error: 'Admin password is already configured.' });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 6) {
      return res.status(400).json({ error: 'Admin password must be at least 6 characters.' });
    }
    if (password.length > 128) {
      return res.status(400).json({ error: 'Admin password is too long.' });
    }
    claimedAdminHash = await hashPasswordScrypt(password);
    const token = createSessionToken();
    res.status(201).json({ token, mode: 'password' });
  });

  app.post('/api/auth/login', async (req, res) => {
    const mode = getAuthMode();
    if (mode === 'setup') {
      return res.status(400).json({ error: 'Complete initial admin setup first.' });
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      return res.status(400).json({ error: 'Password is required.' });
    }

    let valid = false;
    if (mode === 'env') {
      valid = safeEqualDigest(sha256Hex(password), sha256Hex(envAdminPassword));
    } else if (claimedAdminHash) {
      valid = await verifyPasswordScrypt(password, claimedAdminHash);
    }

    if (!valid) {
      return res.status(401).json({ error: 'Incorrect admin password.' });
    }

    const token = createSessionToken();
    res.json({ token, mode });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) sessions.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/status', requireAdminAuth, (_req, res) => {
    res.json(proxy.getStatus());
  });

  app.post('/api/test-proxy', requireAdminAuth, async (req, res) => {
    const status = proxy.getStatus();
    const username =
      typeof req.body?.username === 'string' ? req.body.username.trim() : undefined;
    const password =
      typeof req.body?.password === 'string' ? req.body.password : undefined;

    const result = await runLiveProxyTest({
      proxyHost: status.bindHost,
      proxyPort: status.port,
      username: username || undefined,
      password: username ? (password ?? '') : undefined,
      timeoutMs: 10_000,
    });
    res.json(result);
  });

  app.get('/api/config', requireAdminAuth, (_req, res) => {
    res.json(proxy.getConfig());
  });

  app.put('/api/config', requireAdminAuth, (req, res) => {
    const body = req.body || {};
    const patch: Record<string, unknown> = {};

    if (typeof body.requireAuth === 'boolean') {
      patch.requireAuth = body.requireAuth;
    }
    if (body.socketTimeoutMs !== undefined) {
      const n = Number(body.socketTimeoutMs);
      if (!Number.isFinite(n) || n < 2000 || n > 300_000) {
        return res.status(400).json({ error: 'Timeout must be between 2000 and 300000 ms.' });
      }
      patch.socketTimeoutMs = Math.round(n);
    }
    if (body.maxConnectionsPerIp !== undefined) {
      const n = Number(body.maxConnectionsPerIp);
      if (!Number.isFinite(n) || n < 1 || n > 1000) {
        return res.status(400).json({ error: 'Max connections per IP must be between 1 and 1000.' });
      }
      patch.maxConnectionsPerIp = Math.round(n);
    }
    if (body.rateLimitPerMinute !== undefined) {
      const n = Number(body.rateLimitPerMinute);
      if (!Number.isFinite(n) || n < 0 || n > 100_000) {
        return res.status(400).json({ error: 'Rate limit must be between 0 and 100000 per minute.' });
      }
      patch.rateLimitPerMinute = Math.round(n);
    }
    if (body.domainMode !== undefined) {
      if (!['off', 'allowlist', 'blocklist'].includes(body.domainMode)) {
        return res.status(400).json({ error: 'Invalid domain filter mode.' });
      }
      patch.domainMode = body.domainMode;
    }
    if (body.allowlist !== undefined) {
      patch.allowlist = parseDomainList(body.allowlist);
    }
    if (body.blocklist !== undefined) {
      patch.blocklist = parseDomainList(body.blocklist);
    }

    const updated = proxy.updateConfig(patch);
    res.json(updated);
  });

  app.post('/api/users', requireAdminAuth, (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const enabled = req.body?.enabled !== false;

    try {
      const users = proxy.upsertUser(username, password, enabled);
      res.status(201).json({ users });
    } catch (err: unknown) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/users/:username', requireAdminAuth, (req, res) => {
    const removed = proxy.removeUser(decodeURIComponent(req.params.username));
    if (!removed) {
      return res.status(404).json({ error: 'Proxy user not found.' });
    }
    res.json({ users: proxy.getConfig().users });
  });

  app.get('/api/logs', requireAdminAuth, (_req, res) => {
    res.json({ logs: proxy.getLogs() });
  });

  app.delete('/api/logs', requireAdminAuth, (_req, res) => {
    proxy.clearLogs();
    res.json({ logs: [] });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(WEB_PORT, '0.0.0.0', () => {
    const pStatus = proxy.getStatus();
    console.log('');
    console.log('====================================================');
    console.log(`  ${PROJECT_NAME} v${PROJECT_VERSION} — Control Panel & Proxy`);
    console.log(`  Author: ${PROJECT_AUTHOR}`);
    console.log('----------------------------------------------------');
    console.log(`  Control Panel : http://localhost:${WEB_PORT}`);
    console.log(`  Proxy Engine  : ${pStatus.bindHost}:${pStatus.port}`);
    console.log(`  Admin Auth    : ${getAuthMode() === 'env' ? 'ADMIN_PASSWORD env' : 'First-run setup ready'}`);
    console.log('====================================================');
    console.log('');
  });

  const shutdown = async () => {
    httpServer.close();
    await proxy.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[FXS PROXY] Fatal startup error:', err);
  process.exit(1);
});
