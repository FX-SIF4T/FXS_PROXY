export type AuthMode = 'env' | 'setup' | 'password';

export interface AuthState {
  mode: AuthMode;
  authenticated: boolean;
  projectName: string;
  author: string;
  version: string;
}

export interface ProxyStatus {
  running: boolean;
  projectName: string;
  author: string;
  version: string;
  bindHost: string;
  port: number;
  uptimeSeconds: number;
  activeConnections: number;
  totalConnections: number;
  totalRequests: number;
  totalBlocked: number;
  totalAuthFailures: number;
  totalBytesIn: number;
  totalBytesOut: number;
  authRequired: boolean;
  userCount: number;
}

export interface ProxyUserEntry {
  username: string;
  enabled: boolean;
}

export type DomainMode = 'off' | 'allowlist' | 'blocklist';

export interface ProxyConfig {
  port: number;
  bindHost: string;
  requireAuth: boolean;
  socketTimeoutMs: number;
  maxConnectionsPerIp: number;
  rateLimitPerMinute: number;
  domainMode: DomainMode;
  allowlist: string[];
  blocklist: string[];
  users: ProxyUserEntry[];
}

export interface ProxyLogEntry {
  id: number;
  timestamp: string;
  method: string;
  targetHost: string;
  status: number;
  durationMs: number;
  bytesIn: number;
  bytesOut: number;
  clientIp: string;
}

export interface ProxyTestResult {
  ok: boolean;
  statusCode: number;
  outboundIp?: string;
  latencyMs: number;
  viaProxy: string;
  error?: string;
}
