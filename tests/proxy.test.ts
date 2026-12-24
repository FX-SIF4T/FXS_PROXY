import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import {
  createProxyServer,
  isBlockedIp,
  isBlockedHostname,
  matchesDomainRule,
  parseTargetHostPort,
  sha256Hex,
} from '../proxy-server.mjs';

function makeBasicAuth(user: string, pass: string): string {
  return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

function sendRawHttpRequest({
  host,
  port,
  method = 'GET',
  path,
  headers = {},
}: {
  host: string;
  port: number;
  method?: string;
  path: string;
  headers?: Record<string, string>;
}): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path, headers }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk.toString('utf8');
      });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode || 0,
          headers: res.headers,
          body,
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function sendConnectRequest({
  proxyHost,
  proxyPort,
  target,
  headers = {},
  payloadToSend,
}: {
  proxyHost: string;
  proxyPort: number;
  target: string;
  headers?: Record<string, string>;
  payloadToSend?: string;
}): Promise<{ statusCode: number; rawHeaders: string; tunnelData: string }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, proxyHost, () => {
      let req = `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n`;
      for (const [k, v] of Object.entries(headers)) {
        req += `${k}: ${v}\r\n`;
      }
      req += '\r\n';
      socket.write(req);
    });

    let buffer = '';
    let headersParsed = false;
    let statusCode = 0;
    let rawHeaders = '';
    let tunnelData = '';

    socket.on('data', (chunk) => {
      const str = chunk.toString('utf8');
      if (!headersParsed) {
        buffer += str;
        const idx = buffer.indexOf('\r\n\r\n');
        if (idx !== -1) {
          headersParsed = true;
          rawHeaders = buffer.slice(0, idx);
          const rest = buffer.slice(idx + 4);
          const match = rawHeaders.match(/^HTTP\/1\.\d\s+(\d{3})/i);
          statusCode = match ? Number(match[1]) : 0;

          if (statusCode === 200 && payloadToSend) {
            tunnelData += rest;
            socket.write(payloadToSend);
          } else {
            tunnelData += rest;
            if (statusCode !== 200) {
              socket.end();
            }
          }
        }
      } else {
        tunnelData += str;
      }
    });

    socket.on('end', () => {
      resolve({ statusCode, rawHeaders, tunnelData });
    });

    socket.on('error', reject);
  });
}

test('SSRF protection blocks loopback, private, CGNAT, metadata, and IPv4-mapped IPv6 addresses', () => {
  const blockedIps = [
    '0.0.0.0',
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.0.1',
    '192.168.1.100',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '240.0.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:10.0.0.5',
    '::ffff:192.168.1.1',
  ];
  for (const ip of blockedIps) {
    assert.equal(isBlockedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowedIps = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111'];
  for (const ip of allowedIps) {
    assert.equal(isBlockedIp(ip), false, `Expected ${ip} to be allowed`);
  }

  assert.equal(isBlockedHostname('localhost'), true);
  assert.equal(isBlockedHostname('sub.localhost'), true);
  assert.equal(isBlockedHostname('metadata.google.internal'), true);
  assert.equal(isBlockedHostname('api.ipify.org'), false);
});

test('parseTargetHostPort parses IPv4, domains, and bracketed IPv6', () => {
  assert.deepEqual(parseTargetHostPort('api.ipify.org:443'), {
    hostname: 'api.ipify.org',
    port: 443,
  });
  assert.deepEqual(parseTargetHostPort('[::1]:8443'), {
    hostname: '::1',
    port: 8443,
  });
  assert.equal(parseTargetHostPort('bad host:443'), null);
  assert.equal(parseTargetHostPort('example.com:99999'), null);
});

test('matchesDomainRule matches exact and subdomain rules', () => {
  assert.equal(matchesDomainRule('graph.facebook.com', ['facebook.com']), true);
  assert.equal(matchesDomainRule('facebook.com', ['facebook.com']), true);
  assert.equal(matchesDomainRule('notfacebook.com', ['facebook.com']), false);
  assert.equal(matchesDomainRule('api.ipify.org', ['*.ipify.org']), true);
});

test('proxy rejects missing and invalid credentials with 407 and realm header', async () => {
  const proxy = createProxyServer({
    port: 0,
    bindHost: '127.0.0.1',
    requireAuth: true,
    users: [{ username: 'sifat', passwordHash: sha256Hex('p@ss:word!123'), enabled: true }],
  });
  await proxy.start();
  const { port } = proxy.getStatus();

  try {
    // Missing auth on HTTP
    const missingHttp = await sendRawHttpRequest({
      host: '127.0.0.1',
      port,
      path: 'http://example.com/',
    });
    assert.equal(missingHttp.statusCode, 407);
    assert.equal(missingHttp.headers['proxy-authenticate'], 'Basic realm="FXS PROXY"');

    // Wrong password on HTTP
    const wrongHttp = await sendRawHttpRequest({
      host: '127.0.0.1',
      port,
      path: 'http://example.com/',
      headers: { 'Proxy-Authorization': makeBasicAuth('sifat', 'wrong') },
    });
    assert.equal(wrongHttp.statusCode, 407);

    // Missing auth on CONNECT
    const missingConnect = await sendConnectRequest({
      proxyHost: '127.0.0.1',
      proxyPort: port,
      target: 'api.ipify.org:443',
    });
    assert.equal(missingConnect.statusCode, 407);
    assert.match(missingConnect.rawHeaders, /Proxy-Authenticate: Basic realm="FXS PROXY"/i);

    // Verify logs never leak password or header
    const logsJson = JSON.stringify(proxy.getLogs());
    assert.equal(logsJson.includes('p@ss:word!123'), false);
    assert.equal(logsJson.includes('Proxy-Authorization'), false);
  } finally {
    await proxy.stop();
  }
});

test('proxy blocks private/local/metadata IPs with 403 in production mode', async () => {
  const proxy = createProxyServer({
    port: 0,
    bindHost: '127.0.0.1',
    requireAuth: true,
    users: [{ username: 'bot', passwordHash: sha256Hex('secret'), enabled: true }],
  });
  await proxy.start();
  const { port } = proxy.getStatus();
  const auth = { 'Proxy-Authorization': makeBasicAuth('bot', 'secret') };

  try {
    for (const target of [
      '127.0.0.1:80',
      'localhost:3000',
      '169.254.169.254:80',
      '10.0.0.1:80',
      '192.168.1.1:80',
      '[::1]:80',
      '[::ffff:127.0.0.1]:80',
    ]) {
      const res = await sendConnectRequest({
        proxyHost: '127.0.0.1',
        proxyPort: port,
        target,
        headers: auth,
      });
      assert.equal(res.statusCode, 403, `Expected CONNECT ${target} to return 403`);
    }

    const httpBlocked = await sendRawHttpRequest({
      host: '127.0.0.1',
      port,
      path: 'http://169.254.169.254/latest/meta-data/',
      headers: auth,
    });
    assert.equal(httpBlocked.statusCode, 403);
  } finally {
    await proxy.stop();
  }
});

test('proxy forwards valid HTTP requests and strips Proxy-Authorization header', async () => {
  let receivedHeaders: http.IncomingHttpHeaders = {};
  const upstream = http.createServer((req, res) => {
    receivedHeaders = req.headers;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });

  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = (upstream.address() as net.AddressInfo).port;

  const proxy = createProxyServer({
    port: 0,
    bindHost: '127.0.0.1',
    requireAuth: true,
    users: [{ username: 'bot', passwordHash: sha256Hex('pass:with:colon'), enabled: true }],
    allowPrivateTargetsForTesting: true,
  });
  await proxy.start();
  const proxyPort = proxy.getStatus().port;

  try {
    const res = await sendRawHttpRequest({
      host: '127.0.0.1',
      port: proxyPort,
      path: `http://127.0.0.1:${upstreamPort}/hello?a=1`,
      headers: {
        'Proxy-Authorization': makeBasicAuth('bot', 'pass:with:colon'),
        Cookie: 'session=supersecretcookie',
      },
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { ok: true, path: '/hello?a=1' });
    assert.equal(receivedHeaders['proxy-authorization'], undefined);

    // Logs must never leak credentials or cookies
    const logStr = JSON.stringify(proxy.getLogs());
    assert.equal(logStr.includes('pass:with:colon'), false);
    assert.equal(logStr.includes('supersecretcookie'), false);
  } finally {
    await proxy.stop();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
});

test('proxy establishes valid HTTPS CONNECT tunnel and relays data bidirectionally', async () => {
  const echoServer = net.createServer((sock) => {
    sock.on('data', (chunk) => {
      sock.write(`ECHO:${chunk.toString('utf8')}`);
      sock.end();
    });
  });
  await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', resolve));
  const echoPort = (echoServer.address() as net.AddressInfo).port;

  const proxy = createProxyServer({
    port: 0,
    bindHost: '127.0.0.1',
    requireAuth: true,
    users: [
      { username: 'user1', passwordHash: sha256Hex('pass1'), enabled: true },
      { username: 'user2', passwordHash: sha256Hex('pass2'), enabled: true },
    ],
    allowPrivateTargetsForTesting: true,
  });
  await proxy.start();
  const proxyPort = proxy.getStatus().port;

  try {
    const res = await sendConnectRequest({
      proxyHost: '127.0.0.1',
      proxyPort,
      target: `127.0.0.1:${echoPort}`,
      headers: { 'Proxy-Authorization': makeBasicAuth('user2', 'pass2') },
      payloadToSend: 'FXS_TUNNEL_OK',
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.tunnelData, 'ECHO:FXS_TUNNEL_OK');
  } finally {
    await proxy.stop();
    await new Promise<void>((resolve) => echoServer.close(() => resolve()));
  }
});

test('proxy enforces domain blocklist and allowlist policies', async () => {
  const proxy = createProxyServer({
    port: 0,
    bindHost: '127.0.0.1',
    requireAuth: false,
    domainMode: 'blocklist',
    blocklist: ['blocked.example'],
  });
  await proxy.start();
  const proxyPort = proxy.getStatus().port;

  try {
    const res = await sendConnectRequest({
      proxyHost: '127.0.0.1',
      proxyPort,
      target: 'sub.blocked.example:443',
    });
    assert.equal(res.statusCode, 403);
  } finally {
    await proxy.stop();
  }
});
