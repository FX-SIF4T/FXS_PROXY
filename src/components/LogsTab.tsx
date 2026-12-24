import { useMemo, useState } from 'react';
import { RefreshCw, Search, Trash2 } from 'lucide-react';
import type { ProxyLogEntry } from '../types';
import { formatBytes, formatTimestamp } from '../utils/botConfig';

interface LogsTabProps {
  logs: ProxyLogEntry[];
  loading: boolean;
  onRefresh: () => void;
  onClear: () => void;
}

function getStatusColor(status: number): string {
  if (status >= 200 && status < 300) return 'text-[#15803D]';
  if (status >= 300 && status < 500) return 'text-[#B45309]';
  return 'text-[#B91C1C]';
}

export function LogsTab({ logs, loading, onRefresh, onClear }: LogsTabProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (entry) =>
        entry.targetHost.toLowerCase().includes(q) ||
        entry.method.toLowerCase().includes(q) ||
        String(entry.status).includes(q),
    );
  }, [logs, query]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827] tracking-tight">
            Connection Logs
          </h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Logs show time, method, target, status, duration, and bytes only.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 text-sm font-medium text-[#111827] bg-white border border-[#D4DAE3] rounded-md hover:bg-[#F3F5F8] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 text-sm font-medium text-[#B91C1C] bg-white border border-[#FECACA] rounded-md hover:bg-[#FEF2F2] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>Clear Logs</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[#E2E6EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="logs-filter" className="sr-only">
              Filter logs by domain, method, or status
            </label>
            <input
              id="logs-filter"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by domain, method, or status"
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-[#D4DAE3] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0F4C81]"
            />
          </div>
          <div className="text-xs text-[#6B7280] tabular-nums whitespace-nowrap">
            {filtered.length} of {logs.length} {logs.length === 1 ? 'entry' : 'entries'}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#111827]">
              {logs.length === 0 ? 'No proxy connections recorded yet' : 'No matching log entries'}
            </p>
            <p className="mt-1 text-sm text-[#6B7280]">
              {logs.length === 0
                ? 'Run "Test Proxy" on the Overview tab or send traffic through your proxy to see live entries here.'
                : 'Try clearing the filter text to inspect all recent connections.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E2E6EC] text-xs font-medium text-[#6B7280]">
                  <th className="py-2.5 px-4 whitespace-nowrap">Time</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Method</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Target Domain</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Status</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Duration</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Transferred</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1F5]">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-2.5 px-4 font-mono text-xs text-[#4B5563] tabular-nums whitespace-nowrap">
                      {formatTimestamp(entry.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-[#111827] whitespace-nowrap">
                      {entry.method}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-[#111827] max-w-[280px] truncate">
                      {entry.targetHost}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono text-xs font-semibold tabular-nums text-right whitespace-nowrap ${getStatusColor(
                        entry.status,
                      )}`}
                    >
                      {entry.status}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-[#4B5563] tabular-nums text-right whitespace-nowrap">
                      {entry.durationMs} ms
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-[#4B5563] tabular-nums text-right whitespace-nowrap">
                      {formatBytes(entry.bytesIn + entry.bytesOut)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
