export interface BotConfigInput {
  host: string;
  port: string | number;
  username?: string;
  password?: string;
  protocol?: 'http' | 'https';
}

export interface GeneratedBotConfigs {
  valid: boolean;
  error?: string;
  proxyUrl: string;
  hasSpecialChars: boolean;
  encodedUsername: string;
  encodedPassword: string;
  goatBotV2: string;
  miraiFca: string;
  curl: string;
  nodeAxios: string;
  pythonRequests: string;
}

/**
 * RFC 3986 strict encoder for URI userinfo components so characters such as
 * ! ' ( ) * @ : / ? # % & + = and spaces never break proxy connection strings.
 */
export function encodeCredential(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function needsEncoding(value: string): boolean {
  return value.length > 0 && encodeCredential(value) !== value;
}

export function validateProxyHostPort(host: string, port: string | number): {
  ok: boolean;
  cleanHost: string;
  cleanPort: number;
  error?: string;
} {
  const trimmedHost = host.trim();
  if (!trimmedHost) {
    return { ok: false, cleanHost: '', cleanPort: 0, error: 'Enter your VPS IP address or domain name.' };
  }
  if (/[\s/@?#\\]/.test(trimmedHost)) {
    return {
      ok: false,
      cleanHost: '',
      cleanPort: 0,
      error: 'Host must be only an IP or domain (no http:// prefix or slashes).',
    };
  }
  const cleanPort = Number(String(port).trim());
  if (!Number.isInteger(cleanPort) || cleanPort < 1 || cleanPort > 65535) {
    return { ok: false, cleanHost: '', cleanPort: 0, error: 'Port must be a number between 1 and 65535.' };
  }

  const isBareIpv6 = trimmedHost.includes(':') && !trimmedHost.startsWith('[');
  const cleanHost = isBareIpv6 ? `[${trimmedHost}]` : trimmedHost;
  return { ok: true, cleanHost, cleanPort };
}

export function generateBotConfigs(input: BotConfigInput): GeneratedBotConfigs {
  const check = validateProxyHostPort(input.host, input.port);
  if (!check.ok) {
    return {
      valid: false,
      error: check.error,
      proxyUrl: '',
      hasSpecialChars: false,
      encodedUsername: '',
      encodedPassword: '',
      goatBotV2: '',
      miraiFca: '',
      curl: '',
      nodeAxios: '',
      pythonRequests: '',
    };
  }

  const rawUser = input.username ?? '';
  const rawPass = input.password ?? '';
  const protocol = input.protocol === 'https' ? 'https' : 'http';

  const hasAuth = rawUser.length > 0 || rawPass.length > 0;
  const encodedUsername = encodeCredential(rawUser);
  const encodedPassword = encodeCredential(rawPass);
  const hasSpecialChars = needsEncoding(rawUser) || needsEncoding(rawPass);

  const authSegment = hasAuth ? `${encodedUsername}:${encodedPassword}@` : '';
  const proxyUrl = `${protocol}://${authSegment}${check.cleanHost}:${check.cleanPort}`;

  const goatBotV2 = JSON.stringify(
    {
      facebookAccount: {
        proxy: proxyUrl,
      },
    },
    null,
    2,
  );

  const miraiFca = [
    `const proxyUrl = ${JSON.stringify(proxyUrl)};`,
    ``,
    `login({ appState }, {`,
    `  proxy: proxyUrl,`,
    `  listenEvents: true,`,
    `  selfListen: false,`,
    `}, (err, api) => {`,
    `  if (err) return console.error("Login failed:", err);`,
    `  console.log("Bot connected via FXS PROXY");`,
    `});`,
  ].join('\n');

  const curl = `curl -x ${JSON.stringify(proxyUrl)} https://api.ipify.org?format=json`;

  const nodeAxios = [
    `import axios from "axios";`,
    `import { HttpsProxyAgent } from "https-proxy-agent";`,
    ``,
    `const proxyUrl = ${JSON.stringify(proxyUrl)};`,
    `const agent = new HttpsProxyAgent(proxyUrl);`,
    ``,
    `const { data } = await axios.get("https://api.ipify.org?format=json", {`,
    `  httpAgent: agent,`,
    `  httpsAgent: agent,`,
    `  proxy: false,`,
    `  timeout: 15000,`,
    `});`,
    ``,
    `console.log("Outbound IP:", data.ip);`,
  ].join('\n');

  const pythonRequests = [
    `import requests`,
    ``,
    `proxy_url = ${JSON.stringify(proxyUrl)}`,
    `proxies = {`,
    `    "http": proxy_url,`,
    `    "https": proxy_url,`,
    `}`,
    ``,
    `res = requests.get("https://api.ipify.org?format=json", proxies=proxies, timeout=15)`,
    `print("Outbound IP:", res.json()["ip"])`,
  ].join('\n');

  return {
    valid: true,
    proxyUrl,
    hasSpecialChars,
    encodedUsername,
    encodedPassword,
    goatBotV2,
    miraiFca,
    curl,
    nodeAxios,
    pythonRequests,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatUptime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

export function formatTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}
