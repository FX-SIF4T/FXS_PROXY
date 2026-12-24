import { useEffect, useState, type FormEvent } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { api } from '../api';
import type { DomainMode, ProxyConfig } from '../types';

interface SecurityTabProps {
  config: ProxyConfig | null;
  loading: boolean;
  onConfigUpdated: (updated: ProxyConfig) => void;
  onStatusChanged: () => void;
}

export function SecurityTab({
  config,
  loading,
  onConfigUpdated,
  onStatusChanged,
}: SecurityTabProps) {
  const [requireAuth, setRequireAuth] = useState(false);
  const [socketTimeoutMs, setSocketTimeoutMs] = useState('30000');
  const [maxConnectionsPerIp, setMaxConnectionsPerIp] = useState('60');
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState('600');
  const [domainMode, setDomainMode] = useState<DomainMode>('off');
  const [allowlistText, setAllowlistText] = useState('');
  const [blocklistText, setBlocklistText] = useState('');

  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [addingUser, setAddingUser] = useState(false);
  const [userMessage, setUserMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!config) return;
    setRequireAuth(config.requireAuth);
    setSocketTimeoutMs(String(config.socketTimeoutMs));
    setMaxConnectionsPerIp(String(config.maxConnectionsPerIp));
    setRateLimitPerMinute(String(config.rateLimitPerMinute));
    setDomainMode(config.domainMode);
    setAllowlistText(config.allowlist.join('\n'));
    setBlocklistText(config.blocklist.join('\n'));
  }, [config]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsMessage(null);
    setSavingSettings(true);
    try {
      const updated = await api.updateConfig({
        requireAuth,
        socketTimeoutMs: Number(socketTimeoutMs),
        maxConnectionsPerIp: Number(maxConnectionsPerIp),
        rateLimitPerMinute: Number(rateLimitPerMinute),
        domainMode,
        allowlist: allowlistText
          .split(/[\n,]/)
          .map((d) => d.trim())
          .filter(Boolean),
        blocklist: blocklistText
          .split(/[\n,]/)
          .map((d) => d.trim())
          .filter(Boolean),
      });
      onConfigUpdated(updated);
      onStatusChanged();
      setSettingsMessage({ type: 'ok', text: 'Proxy settings saved and applied live.' });
    } catch (err: unknown) {
      setSettingsMessage({
        type: 'err',
        text: (err as Error).message || 'Could not save settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    setUserMessage(null);
    if (!newUsername.trim()) {
      setUserMessage({ type: 'err', text: 'Enter a username for this proxy credential.' });
      return;
    }
    if (!newPassword) {
      setUserMessage({ type: 'err', text: 'Enter a password for this proxy user.' });
      return;
    }
    setAddingUser(true);
    try {
      const res = await api.upsertUser({
        username: newUsername.trim(),
        password: newPassword,
        enabled: true,
      });
      if (config) {
        onConfigUpdated({ ...config, users: res.users });
      }
      onStatusChanged();
      setNewUsername('');
      setNewPassword('');
      setUserMessage({
        type: 'ok',
        text: 'Proxy user saved. Passwords are stored as SHA-256 digests and never shown again.',
      });
    } catch (err: unknown) {
      setUserMessage({ type: 'err', text: (err as Error).message || 'Could not add proxy user.' });
    } finally {
      setAddingUser(false);
    }
  };

  const handleDeleteUser = async (username: string) => {
    setUserMessage(null);
    try {
      const res = await api.deleteUser(username);
      if (config) {
        onConfigUpdated({ ...config, users: res.users });
      }
      onStatusChanged();
      setUserMessage({ type: 'ok', text: `Removed user "${username}".` });
    } catch (err: unknown) {
      setUserMessage({
        type: 'err',
        text: (err as Error).message || `Could not remove user "${username}".`,
      });
    }
  };

  if (loading && !config) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 bg-[#E2E6EC] rounded animate-pulse" />
        <div className="h-64 bg-white border border-[#E2E6EC] rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827] tracking-tight">
          Users & Security
        </h1>
        <p className="mt-1 text-sm text-[#4B5563]">
          Manage credentials, auth enforcement, limits, and domain rules.
        </p>
      </div>

      <section className="bg-white border border-[#E2E6EC] rounded-lg p-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-[#111827]">Allowed Proxy Users</h2>
        </div>

        <form onSubmit={handleAddUser} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-4">
            <label htmlFor="new-proxy-user" className="block text-xs font-medium text-[#374151] mb-1.5">
              Username
            </label>
            <input
              id="new-proxy-user"
              type="text"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="e.g. goatbot1"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
            />
          </div>
          <div className="sm:col-span-5">
            <label htmlFor="new-proxy-pass" className="block text-xs font-medium text-[#374151] mb-1.5">
              Password
            </label>
            <input
              id="new-proxy-pass"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Use a strong unique password"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={addingUser}
              className="w-full h-10 inline-flex items-center justify-center gap-1.5 px-4 text-sm font-medium text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>{addingUser ? 'Saving...' : 'Add User'}</span>
            </button>
          </div>
        </form>

        {userMessage && (
          <div
            role={userMessage.type === 'err' ? 'alert' : 'status'}
            className={`p-3 text-sm rounded-md border ${
              userMessage.type === 'ok'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            {userMessage.text}
          </div>
        )}

        <div className="border-t border-[#E2E6EC] pt-4">
          {config && config.users.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-[#E2E6EC] text-xs font-medium text-[#6B7280]">
                    <th className="py-2.5 pr-4">Username</th>
                    <th className="py-2.5 px-4">Access</th>
                    <th className="py-2.5 pl-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1F5]">
                  {config.users.map((user) => (
                    <tr key={user.username} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 pr-4 font-mono text-[#111827]">{user.username}</td>
                      <td className="py-3 px-4 text-[#15803D] font-medium">
                        {user.enabled ? 'Allowed' : 'Disabled'}
                      </td>
                      <td className="py-3 pl-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(user.username)}
                          aria-label={`Remove user '${user.username}'`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B91C1C] bg-white border border-[#FECACA] rounded-md hover:bg-[#FEF2F2] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-[#6B7280]">
              No proxy users added yet. Add a username and password above before turning on authentication.
            </p>
          )}
        </div>
      </section>

      <form onSubmit={handleSaveSettings} className="bg-white border border-[#E2E6EC] rounded-lg p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-[#E2E6EC]">
          <div>
            <h2 className="text-lg font-semibold text-[#111827]">Authentication & Limits</h2>
            <p className="mt-1 text-sm text-[#4B5563]">
              Listener bound to <span className="font-mono text-xs text-[#111827]">{config?.bindHost ?? '127.0.0.1'}:{config?.port ?? 8080}</span>. Port and bind host are configured via environment variables when running standalone.
            </p>
          </div>
          <label className="inline-flex items-center gap-3 cursor-pointer shrink-0 select-none">
            <input
              type="checkbox"
              checked={requireAuth}
              onChange={(e) => setRequireAuth(e.target.checked)}
              className="w-4 h-4 accent-[#0F4C81] rounded cursor-pointer"
            />
            <span className="text-sm font-medium text-[#111827] whitespace-nowrap">
              Require Proxy Auth (407)
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="sec-timeout" className="block text-sm font-medium text-[#111827] mb-1.5">
              Socket Timeout (ms)
            </label>
            <input
              id="sec-timeout"
              type="number"
              min={2000}
              max={300000}
              value={socketTimeoutMs}
              onChange={(e) => setSocketTimeoutMs(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div>
            <label htmlFor="sec-max-conn" className="block text-sm font-medium text-[#111827] mb-1.5">
              Max Connections per IP
            </label>
            <input
              id="sec-max-conn"
              type="number"
              min={1}
              max={1000}
              value={maxConnectionsPerIp}
              onChange={(e) => setMaxConnectionsPerIp(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div>
            <label htmlFor="sec-rate-limit" className="block text-sm font-medium text-[#111827] mb-1.5">
              Rate Limit (req / min / IP)
            </label>
            <input
              id="sec-rate-limit"
              type="number"
              min={0}
              max={100000}
              value={rateLimitPerMinute}
              onChange={(e) => setRateLimitPerMinute(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-[#E2E6EC] space-y-4">
          <div className="max-w-xs">
            <label htmlFor="sec-domain-mode" className="block text-sm font-medium text-[#111827] mb-1.5">
              Domain Filter Mode
            </label>
            <select
              id="sec-domain-mode"
              value={domainMode}
              onChange={(e) => setDomainMode(e.target.value as DomainMode)}
              className="w-full h-10 px-3 text-sm bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
            >
              <option value="off">Off (allow all public domains)</option>
              <option value="allowlist">Allowlist only</option>
              <option value="blocklist">Blocklist specific domains</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sec-allowlist" className="block text-xs font-medium text-[#374151] mb-1.5">
                Allowed Domains (one per line)
              </label>
              <textarea
                id="sec-allowlist"
                rows={4}
                value={allowlistText}
                onChange={(e) => setAllowlistText(e.target.value)}
                placeholder={'facebook.com\nmessenger.com\napi.ipify.org'}
                className="w-full p-3 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
              />
            </div>

            <div>
              <label htmlFor="sec-blocklist" className="block text-xs font-medium text-[#374151] mb-1.5">
                Blocked Domains (one per line)
              </label>
              <textarea
                id="sec-blocklist"
                rows={4}
                value={blocklistText}
                onChange={(e) => setBlocklistText(e.target.value)}
                placeholder={'example-blocked.com'}
                className="w-full p-3 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81]"
              />
            </div>
          </div>

          <p className="text-xs text-[#6B7280]">
            Private, loopback, CGNAT, link-local metadata (<code className="font-mono">169.254.169.254</code>), and IPv4-mapped local IPv6 addresses are always blocked automatically regardless of domain filter mode.
          </p>
        </div>

        {settingsMessage && (
          <div
            role={settingsMessage.type === 'err' ? 'alert' : 'status'}
            className={`p-3 text-sm rounded-md border ${
              settingsMessage.type === 'ok'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            {settingsMessage.text}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingSettings}
            className="h-10 px-5 text-sm font-medium text-white bg-[#0F4C81] hover:bg-[#0C3D68] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {savingSettings ? 'Saving Settings...' : 'Save Security Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
