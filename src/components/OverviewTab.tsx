import { useState } from 'react';
import { RefreshCw, Play, ArrowRight } from 'lucide-react';
import { api } from '../api';
import type { ProxyStatus, ProxyTestResult } from '../types';
import { formatBytes, formatUptime } from '../utils/botConfig';

interface OverviewTabProps {
  status: ProxyStatus | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: 'configs' | 'security' | 'logs') => void;
}

export function OverviewTab({
  status,
  loading,
  onRefresh,
  onNavigateTab,
}: OverviewTabProps) {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProxyTestResult | null>(null);
  const [testError, setTestError] = useState('');
  const [testUser, setTestUser] = useState('');
  const [testPass, setTestPass] = useState('');

  const handleRunTest = async () => {
    setTesting(true);
    setTestError('');
    try {
      const result = await api.testProxy(
        testUser.trim() ? { username: testUser.trim(), password: testPass } : undefined,
      );
      setTestResult(result);
    } catch (err: unknown) {
      setTestError((err as Error).message || 'Proxy check failed.');
      setTestResult(null);
    } finally {
      setTesting(false);
      onRefresh();
    }
  };

  const totalTraffic = status ? status.totalBytesIn + status.totalBytesOut : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827] tracking-tight">
            Overview & Live Test
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Live proxy metrics and outbound IP check.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 text-sm font-medium text-[#111827] bg-white border border-[#D4DAE3] rounded-md hover:bg-[#F3F5F8] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Metrics</span>
        </button>
      </div>

      <section
        aria-label="Live Proxy Metrics"
        className="bg-white border border-[#E2E6EC] rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E6EC]"
      >
        <div className="p-5">
          <div className="text-xs font-medium text-[#6B7280]">Server Status</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-xl font-semibold ${
                status?.running ? 'text-[#15803D]' : 'text-[#B91C1C]'
              }`}
            >
              {status ? (status.running ? 'Running' : 'Stopped') : 'Loading'}
            </span>
          </div>
          <div className="mt-1.5 text-xs text-[#6B7280] font-mono tabular-nums">
            {status ? `${status.bindHost}:${status.port}` : '—'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#6B7280]">Uptime</div>
          <div className="mt-2 text-xl font-semibold text-[#111827] font-mono tabular-nums">
            {status ? formatUptime(status.uptimeSeconds) : '—'}
          </div>
          <div className="mt-1.5 text-xs text-[#6B7280] tabular-nums">
            {status
              ? `${status.totalRequests} ${status.totalRequests === 1 ? 'request' : 'requests'} handled`
              : 'Waiting for engine'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#6B7280]">Active Connections</div>
          <div className="mt-2 text-xl font-semibold text-[#111827] font-mono tabular-nums">
            {status ? status.activeConnections : '—'}
          </div>
          <div className="mt-1.5 text-xs text-[#6B7280] tabular-nums">
            {status ? `${status.totalBlocked} blocked · ${status.totalAuthFailures} auth rejected` : '—'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#6B7280]">Forwarded Traffic</div>
          <div className="mt-2 text-xl font-semibold text-[#111827] font-mono tabular-nums">
            {status ? formatBytes(totalTraffic) : '—'}
          </div>
          <div className="mt-1.5 text-xs text-[#6B7280] tabular-nums font-mono">
            {status
              ? `In ${formatBytes(status.totalBytesIn)} · Out ${formatBytes(status.totalBytesOut)}`
              : '—'}
          </div>
        </div>
      </section>

      <section className="bg-white border border-[#E2E6EC] rounded-lg p-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 pb-5 border-b border-[#E2E6EC]">
          <div>
            <h2 className="text-lg font-semibold text-[#111827]">Live Outbound Check</h2>
            <p className="mt-1 text-sm text-[#4B5563]">
              Checks outbound IP and latency via <code className="font-mono text-xs bg-[#F0F2F5] px-1.5 py-0.5 rounded">api.ipify.org</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunTest}
            disabled={testing}
            className="inline-flex items-center justify-center gap-2 h-11 px-5 text-sm font-medium text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{testing ? 'Testing Proxy...' : 'Test Proxy'}</span>
          </button>
        </div>

        {status?.authRequired && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-5 pb-2">
            <div>
              <label
                htmlFor="test-proxy-user"
                className="block text-xs font-medium text-[#374151] mb-1.5"
              >
                Proxy Username (Required because auth is enabled)
              </label>
              <input
                id="test-proxy-user"
                type="text"
                value={testUser}
                onChange={(e) => setTestUser(e.target.value)}
                placeholder="Enter username"
                className="w-full h-10 px-3 text-sm bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
              />
            </div>
            <div>
              <label
                htmlFor="test-proxy-pass"
                className="block text-xs font-medium text-[#374151] mb-1.5"
              >
                Proxy Password
              </label>
              <input
                id="test-proxy-pass"
                type="password"
                value={testPass}
                onChange={(e) => setTestPass(e.target.value)}
                placeholder="Enter password"
                className="w-full h-10 px-3 text-sm bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
              />
            </div>
          </div>
        )}

        <div className="pt-5">
          {testError && (
            <div
              role="alert"
              className="p-4 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md"
            >
              {testError}
            </div>
          )}

          {!testResult && !testError && !testing && (
            <p className="text-sm text-[#6B7280]">
              No live check run yet. Click <span className="font-medium text-[#111827]">Test Proxy</span> to verify HTTPS CONNECT tunneling right now.
            </p>
          )}

          {testing && (
            <p className="text-sm text-[#4B5563]">
              Opening CONNECT tunnel to api.ipify.org via {status ? `${status.bindHost}:${status.port}` : 'local proxy'}...
            </p>
          )}

          {testResult && !testing && (
            <div
              className={`p-4 rounded-md border ${
                testResult.ok
                  ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                  : 'bg-[#FEF2F2] border-[#FECACA]'
              }`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <div className="text-xs font-medium text-[#6B7280]">Result</div>
                  <div
                    className={`mt-1 text-sm font-semibold ${
                      testResult.ok ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {testResult.ok ? 'Connected' : `Failed (HTTP ${testResult.statusCode})`}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-[#6B7280]">Outbound IP</div>
                  <div className="mt-1 text-sm font-mono font-medium text-[#111827] tabular-nums">
                    {testResult.outboundIp || 'Unavailable'}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-[#6B7280]">Latency</div>
                  <div className="mt-1 text-sm font-mono font-medium text-[#111827] tabular-nums">
                    {testResult.latencyMs} ms
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-[#6B7280]">Via Proxy</div>
                  <div className="mt-1 text-sm font-mono text-[#374151] tabular-nums truncate">
                    {testResult.viaProxy}
                  </div>
                </div>
              </div>
              {testResult.error && (
                <p className="mt-3 pt-3 border-t border-[#FECACA] text-sm text-[#991B1B]">
                  {testResult.error}
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2E6EC] rounded-lg p-6">
          <h2 className="text-base font-semibold text-[#111827]">Runtime Summary</h2>
          <dl className="mt-4 divide-y divide-[#EEF1F5] text-sm">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#6B7280]">Authentication</dt>
              <dd className="font-medium text-[#111827]">
                {status?.authRequired
                  ? `Required (${status.userCount} active user${status.userCount === 1 ? '' : 's'})`
                  : 'Open (Local listener only)'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#6B7280]">Supported Protocols</dt>
              <dd className="font-medium text-[#111827]">HTTP Forward · HTTPS CONNECT</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#6B7280]">Private IP Shield</dt>
              <dd className="font-medium text-[#15803D]">Enabled</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-[#6B7280]">Standalone File</dt>
              <dd className="font-mono text-xs text-[#111827]">proxy-server.mjs (0 deps)</dd>
            </div>
          </dl>
        </div>

        <div className="bg-white border border-[#E2E6EC] rounded-lg p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#111827]">Quick Actions</h2>
          </div>
          <div className="mt-4 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('configs')}
              className="flex items-center justify-between px-4 py-3 text-sm font-medium text-[#111827] border border-[#E2E6EC] rounded-md hover:bg-[#F6F7F9] transition-colors cursor-pointer"
            >
              <span>Generate Bot Config Snippets</span>
              <ArrowRight className="w-4 h-4 text-[#6B7280]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('security')}
              className="flex items-center justify-between px-4 py-3 text-sm font-medium text-[#111827] border border-[#E2E6EC] rounded-md hover:bg-[#F6F7F9] transition-colors cursor-pointer"
            >
              <span>Manage Users & Security Rules</span>
              <ArrowRight className="w-4 h-4 text-[#6B7280]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('logs')}
              className="flex items-center justify-between px-4 py-3 text-sm font-medium text-[#111827] border border-[#E2E6EC] rounded-md hover:bg-[#F6F7F9] transition-colors cursor-pointer"
            >
              <span>Inspect Connection Logs</span>
              <ArrowRight className="w-4 h-4 text-[#6B7280]" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
