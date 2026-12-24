import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Code2,
  List,
  LogOut,
  Menu,
  Shield,
  X,
} from 'lucide-react';
import { api, ApiError, setSessionToken } from './api';
import type { AuthMode, ProxyConfig, ProxyLogEntry, ProxyStatus } from './types';
import { AuthScreen } from './components/AuthScreen';
import { OverviewTab } from './components/OverviewTab';
import { BotConfigsTab } from './components/BotConfigsTab';
import { SecurityTab } from './components/SecurityTab';
import { LogsTab } from './components/LogsTab';

type TabKey = 'overview' | 'configs' | 'security' | 'logs';

const NAV_ITEMS: { key: TabKey; label: string; icon: typeof Activity }[] = [
  { key: 'overview', label: 'Overview & Live Test', icon: Activity },
  { key: 'configs', label: 'Bot Configs', icon: Code2 },
  { key: 'security', label: 'Users & Security', icon: Shield },
  { key: 'logs', label: 'Logs', icon: List },
];

export default function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>('setup');
  const [authenticated, setAuthenticated] = useState(false);

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [status, setStatus] = useState<ProxyStatus | null>(null);
  const [config, setConfig] = useState<ProxyConfig | null>(null);
  const [logs, setLogs] = useState<ProxyLogEntry[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [globalError, setGlobalError] = useState('');

  const checkAuthState = useCallback(async () => {
    setAuthLoading(true);
    try {
      const state = await api.getAuthState();
      setAuthMode(state.mode);
      setAuthenticated(state.authenticated);
    } catch {
      setGlobalError('Unable to reach the FXS PROXY backend server.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuthState();
  }, [checkAuthState]);

  const handleUnauthorized = useCallback(() => {
    setSessionToken(null);
    setAuthenticated(false);
    checkAuthState();
  }, [checkAuthState]);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await api.getStatus();
      setStatus(next);
      setGlobalError('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      setGlobalError((err as Error).message || 'Could not load proxy status.');
    }
  }, [handleUnauthorized]);

  const refreshConfig = useCallback(async () => {
    try {
      const next = await api.getConfig();
      setConfig(next);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
      }
    }
  }, [handleUnauthorized]);

  const refreshLogs = useCallback(async () => {
    try {
      const next = await api.getLogs();
      setLogs(next.logs);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
      }
    }
  }, [handleUnauthorized]);

  const refreshAll = useCallback(async () => {
    setDataLoading(true);
    await Promise.all([refreshStatus(), refreshConfig(), refreshLogs()]);
    setDataLoading(false);
  }, [refreshStatus, refreshConfig, refreshLogs]);

  useEffect(() => {
    if (!authenticated) return;
    refreshAll();
    const timer = window.setInterval(() => {
      refreshStatus();
      refreshLogs();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [authenticated, refreshAll, refreshStatus, refreshLogs]);

  const handleLogout = async () => {
    try {
      await api.logoutAdmin();
    } catch {
    }
    setSessionToken(null);
    setAuthenticated(false);
    setStatus(null);
    setConfig(null);
    setLogs([]);
    checkAuthState();
  };

  const handleClearLogs = async () => {
    try {
      const res = await api.clearLogs();
      setLogs(res.logs);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
      }
    }
  };

  const handleSelectTab = (tab: TabKey) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (tab === 'logs') refreshLogs();
    if (tab === 'security') refreshConfig();
    if (tab === 'overview') refreshStatus();
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center px-4">
        <div className="text-sm text-[#4B5563]">Loading FXS PROXY...</div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthScreen
        mode={authMode}
        onAuthenticated={() => {
          setAuthenticated(true);
          setGlobalError('');
        }}
      />
    );
  }

  const currentNav = NAV_ITEMS.find((i) => i.key === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col md:flex-row">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#111827]/40 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed md:sticky top-0 left-0 z-40 h-screen w-[248px] shrink-0 bg-white border-r border-[#E2E6EC] flex flex-col transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-[#E2E6EC] flex items-center justify-between">
          <span className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap">
            FXS PROXY
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="md:hidden p-1.5 text-[#4B5563] hover:text-[#111827] cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Main Navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectTab(item.key)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer text-left ${
                  active
                    ? 'bg-[#EBF2F8] text-[#0F4C81]'
                    : 'text-[#4B5563] hover:bg-[#F3F5F8] hover:text-[#111827]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E2E6EC] space-y-3">
          <div className="text-xs text-[#6B7280] leading-relaxed">
            <div className="font-medium text-[#111827]">Author: SIFAT</div>
            <a
              href="https://github.com/FX-SIF4T"
              target="_blank"
              rel="noreferrer"
              className="text-[#0F4C81] hover:underline"
            >
              GitHub: FX-SIF4T
            </a>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 h-9 px-3 text-xs font-medium text-[#374151] bg-[#F6F7F9] border border-[#E2E6EC] rounded-md hover:bg-[#EBEEF2] transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-[#E2E6EC] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 -ml-2 text-[#4B5563] hover:text-[#111827] cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="text-sm font-medium text-[#111827] truncate">
              <span className="text-[#6B7280]">FXS PROXY</span>
              <span className="mx-2 text-[#9CA3AF]" aria-hidden="true">/</span>
              <span>{currentNav.label}</span>
            </div>
          </div>

          <div className="text-xs text-[#6B7280] font-mono tabular-nums whitespace-nowrap shrink-0">
            {status ? `${status.bindHost}:${status.port}` : 'Connecting'}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-8 py-6">
          {globalError && (
            <div
              role="alert"
              className="mb-6 p-4 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md"
            >
              {globalError}
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewTab
              status={status}
              loading={dataLoading}
              onRefresh={refreshAll}
              onNavigateTab={(tab) => handleSelectTab(tab)}
            />
          )}

          {activeTab === 'configs' && (
            <BotConfigsTab defaultPort={status?.port || 8080} />
          )}

          {activeTab === 'security' && (
            <SecurityTab
              config={config}
              loading={dataLoading}
              onConfigUpdated={setConfig}
              onStatusChanged={refreshStatus}
            />
          )}

          {activeTab === 'logs' && (
            <LogsTab
              logs={logs}
              loading={dataLoading}
              onRefresh={refreshLogs}
              onClear={handleClearLogs}
            />
          )}
        </main>

        <footer className="border-t border-[#E2E6EC] bg-white px-4 sm:px-8 py-4">
          <div className="max-w-[1160px] mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#6B7280]">
            <span>
              FXS PROXY · SIFAT ·{' '}
              <a
                href="https://github.com/FX-SIF4T"
                target="_blank"
                rel="noreferrer"
                className="text-[#0F4C81] hover:underline"
              >
                FX-SIF4T
              </a>
            </span>
            <span>HTTP/HTTPS Forward Proxy</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
