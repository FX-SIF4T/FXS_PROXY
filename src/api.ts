import type {
  AuthState,
  ProxyConfig,
  ProxyLogEntry,
  ProxyStatus,
  ProxyTestResult,
  ProxyUserEntry,
} from './types';

let sessionToken: string | null = null;

export function setSessionToken(token: string | null) {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message = data?.error || `Request failed with HTTP ${res.status}`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const api = {
  getAuthState: () => requestJson<AuthState>('/api/auth/state'),

  setupAdmin: (password: string) =>
    requestJson<{ token: string; mode: 'password' }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  loginAdmin: (password: string) =>
    requestJson<{ token: string; mode: 'env' | 'password' }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  logoutAdmin: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getStatus: () => requestJson<ProxyStatus>('/api/status'),

  testProxy: (credentials?: { username: string; password: string }) =>
    requestJson<ProxyTestResult>('/api/test-proxy', {
      method: 'POST',
      body: JSON.stringify(credentials || {}),
    }),

  getConfig: () => requestJson<ProxyConfig>('/api/config'),

  updateConfig: (patch: Partial<ProxyConfig>) =>
    requestJson<ProxyConfig>('/api/config', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  upsertUser: (payload: { username: string; password: string; enabled: boolean }) =>
    requestJson<{ users: ProxyUserEntry[] }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteUser: (username: string) =>
    requestJson<{ users: ProxyUserEntry[] }>(
      `/api/users/${encodeURIComponent(username)}`,
      { method: 'DELETE' },
    ),

  getLogs: () => requestJson<{ logs: ProxyLogEntry[] }>('/api/logs'),

  clearLogs: () => requestJson<{ logs: ProxyLogEntry[] }>('/api/logs', { method: 'DELETE' }),
};

export { ApiError };
