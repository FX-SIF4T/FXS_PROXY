import { useMemo, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { generateBotConfigs } from '../utils/botConfig';
import { CopyButton } from './CopyButton';

interface BotConfigsTabProps {
  defaultPort: number;
}

type SnippetKey = 'goatBotV2' | 'miraiFca' | 'curl' | 'nodeAxios' | 'pythonRequests';

const SNIPPET_META: { key: SnippetKey; title: string; subtitle: string }[] = [
  {
    key: 'goatBotV2',
    title: 'GoatBot V2',
    subtitle: 'Paste inside config.json under facebookAccount.proxy',
  },
  {
    key: 'miraiFca',
    title: 'Mirai / FCA Bots',
    subtitle: 'Works with fca-unofficial, ws3-fca, and compatible forks',
  },
  {
    key: 'curl',
    title: 'cURL Quick Test',
    subtitle: 'Run from your terminal to confirm your outbound VPS IP',
  },
  {
    key: 'nodeAxios',
    title: 'Node.js (Axios)',
    subtitle: 'Requires npm install axios https-proxy-agent',
  },
  {
    key: 'pythonRequests',
    title: 'Python (requests)',
    subtitle: 'Requires pip install requests',
  },
];

export function BotConfigsTab({ defaultPort }: BotConfigsTabProps) {
  const [host, setHost] = useState('203.0.113.10');
  const [port, setPort] = useState(String(defaultPort || 8080));
  const [username, setUsername] = useState('botuser');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  const generated = useMemo(
    () =>
      generateBotConfigs({
        host,
        port,
        username,
        password,
        protocol: 'http',
      }),
    [host, port, username, password],
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827] tracking-tight">
          Bot Config Generator
        </h1>
        <p className="mt-1 text-sm text-[#4B5563]">
          Generates URL-encoded proxy configs for GoatBot V2, Mirai/FCA, cURL, Axios, and Python.
        </p>
      </div>

      <section className="bg-white border border-[#E2E6EC] rounded-lg p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="cfg-host" className="block text-sm font-medium text-[#111827] mb-1.5">
              VPS IP or Domain
            </label>
            <input
              id="cfg-host"
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="e.g. 203.0.113.10"
              className="w-full h-11 px-3 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15"
            />
          </div>

          <div>
            <label htmlFor="cfg-port" className="block text-sm font-medium text-[#111827] mb-1.5">
              Proxy Port
            </label>
            <input
              id="cfg-port"
              type="text"
              inputMode="numeric"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              placeholder="8080"
              className="w-full h-11 px-3 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] tabular-nums focus:outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15"
            />
          </div>

          <div>
            <label htmlFor="cfg-user" className="block text-sm font-medium text-[#111827] mb-1.5">
              Proxy Username
            </label>
            <input
              id="cfg-user"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Optional if auth off"
              className="w-full h-11 px-3 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15"
            />
          </div>

          <div>
            <label htmlFor="cfg-pass" className="block text-sm font-medium text-[#111827] mb-1.5">
              Proxy Password
            </label>
            <div className="relative">
              <input
                id="cfg-pass"
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full h-11 pl-3 pr-10 text-sm font-mono bg-white border border-[#D4DAE3] rounded-md text-[#111827] focus:outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide proxy password' : 'Show proxy password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                {showPass ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </div>

        {!generated.valid ? (
          <div
            role="alert"
            className="p-3.5 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md"
          >
            {generated.error}
          </div>
        ) : (
          <div className="pt-4 border-t border-[#E2E6EC] space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#6B7280]">Generated Proxy URI</div>
                <div
                  data-testid="generated-proxy-url"
                  className="mt-1 font-mono text-sm text-[#111827] break-all"
                >
                  {generated.proxyUrl}
                </div>
              </div>
              <CopyButton text={generated.proxyUrl} label="Copy URI" variant="primary" />
            </div>

            {generated.hasSpecialChars && (
              <p className="text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 rounded-md">
                Special characters detected in your credentials — they have been URL-encoded automatically so bots parse the proxy address safely.
              </p>
            )}

            {username.trim().length > 0 && password.length === 0 && (
              <p className="text-xs text-[#6B7280]">
                Enter a proxy password to complete authentication, or clear the username for an unauthenticated URI.
              </p>
            )}
          </div>
        )}
      </section>

      {generated.valid && (
        <div className="grid grid-cols-1 gap-5">
          {SNIPPET_META.map((item) => {
            const code = generated[item.key];
            return (
              <section
                key={item.key}
                className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[#E2E6EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#111827]">{item.title}</h2>
                    <p className="text-xs text-[#6B7280] mt-0.5">{item.subtitle}</p>
                  </div>
                  <CopyButton text={code} label={`Copy ${item.title}`} />
                </div>
                <pre className="p-5 bg-[#0F172A] text-[#E2E8F0] text-xs leading-relaxed overflow-x-auto font-mono">
                  <code>{code}</code>
                </pre>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
