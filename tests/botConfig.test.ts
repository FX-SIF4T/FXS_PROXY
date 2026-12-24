import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeCredential,
  formatBytes,
  formatUptime,
  generateBotConfigs,
  validateProxyHostPort,
} from '../src/utils/botConfig';

test('encodeCredential safely encodes all URI-reserved special characters', () => {
  assert.equal(encodeCredential('a@b:c/d?e#f%g&h+i'), 'a%40b%3Ac%2Fd%3Fe%23f%25g%26h%2Bi');
  assert.equal(encodeCredential("p!a's(s)*"), 'p%21a%27s%28s%29%2A');
  assert.equal(encodeCredential('simpleUser123'), 'simpleUser123');
});

test('generateBotConfigs encodes special characters consistently across all bot snippets', () => {
  const cfg = generateBotConfigs({
    host: '203.0.113.25',
    port: 8080,
    username: 'sifat@bot',
    password: 'p:a/s?s#1%2&3+!',
  });

  assert.equal(cfg.valid, true);
  assert.equal(cfg.hasSpecialChars, true);
  assert.equal(
    cfg.proxyUrl,
    'http://sifat%40bot:p%3Aa%2Fs%3Fs%231%252%263%2B%21@203.0.113.25:8080',
  );

  // Verify GoatBot V2 JSON parses cleanly and contains encoded proxy URL
  const parsedGoat = JSON.parse(cfg.goatBotV2);
  assert.equal(parsedGoat.facebookAccount.proxy, cfg.proxyUrl);

  // Verify Mirai/FCA, cURL, Node.js, and Python snippets include the exact encoded URI
  assert.equal(cfg.miraiFca.includes(cfg.proxyUrl), true);
  assert.equal(cfg.curl.includes(cfg.proxyUrl), true);
  assert.equal(cfg.nodeAxios.includes(cfg.proxyUrl), true);
  assert.equal(cfg.pythonRequests.includes(cfg.proxyUrl), true);
});

test('generateBotConfigs wraps bare IPv6 hosts in brackets', () => {
  const cfg = generateBotConfigs({
    host: '2001:db8::1',
    port: '8080',
    username: 'bot',
    password: 'pw',
  });
  assert.equal(cfg.valid, true);
  assert.equal(cfg.proxyUrl, 'http://bot:pw@[2001:db8::1]:8080');
});

test('validateProxyHostPort rejects empty host, scheme prefix, and out-of-range port', () => {
  assert.equal(validateProxyHostPort('', 8080).ok, false);
  assert.equal(validateProxyHostPort('http://1.2.3.4', 8080).ok, false);
  assert.equal(validateProxyHostPort('1.2.3.4', 0).ok, false);
  assert.equal(validateProxyHostPort('1.2.3.4', 70000).ok, false);
  assert.equal(validateProxyHostPort('203.0.113.5', 8080).ok, true);
});

test('formatBytes and formatUptime format human-readable output', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1048576), '1.0 MB');
  assert.equal(formatUptime(45), '45s');
  assert.equal(formatUptime(125), '2m 5s');
  assert.equal(formatUptime(3665), '1h 1m 5s');
});
