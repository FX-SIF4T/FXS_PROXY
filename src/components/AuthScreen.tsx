import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { api, setSessionToken } from '../api';
import type { AuthMode } from '../types';

interface AuthScreenProps {
  mode: AuthMode;
  onAuthenticated: () => void;
}

export function AuthScreen({ mode, onAuthenticated }: AuthScreenProps) {
  const isSetup = mode === 'setup';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (isSetup) {
      if (password.length < 6) {
        setError('Choose an admin password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Both passwords must match.');
        return;
      }
    } else if (!password) {
      setError('Enter your admin password to continue.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isSetup
        ? await api.setupAdmin(password)
        : await api.loginAdmin(password);
      setSessionToken(result.token);
      onAuthenticated();
    } catch (err: unknown) {
      setError((err as Error).message || 'Unable to authenticate.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-[420px] bg-white border border-[#E2E6EC] rounded-lg p-8">
        <div className="mb-7">
          <div className="flex items-center gap-2.5 mb-4">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-[#0F4C81] text-white">
              <Lock className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-[#111827]">
              FXS PROXY
            </span>
          </div>
          <h1 className="text-xl font-semibold text-[#111827] tracking-tight">
            {isSetup ? 'Set Admin Password' : 'Sign In to Control Panel'}
          </h1>
          <p className="mt-1.5 text-sm text-[#4B5563] leading-relaxed">
            {isSetup
              ? 'Create an admin password to unlock the control panel.'
              : 'Enter your admin password to continue.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-password"
              className="block text-sm font-medium text-[#111827] mb-1.5"
            >
              {isSetup ? 'New Admin Password' : 'Admin Password'}
            </label>
            <div className="relative">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                placeholder={isSetup ? 'At least 6 characters' : 'Enter password'}
                className="w-full h-11 pl-3.5 pr-11 text-sm bg-white border border-[#D4DAE3] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {isSetup && (
            <div>
              <label
                htmlFor="confirm-password"
                className="block text-sm font-medium text-[#111827] mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="confirm-password"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Re-enter password"
                className="w-full h-11 px-3.5 text-sm bg-white border border-[#D4DAE3] rounded-md text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-md"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 bg-[#0F4C81] hover:bg-[#0C3D68] text-white text-sm font-medium rounded-md transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {submitting
              ? isSetup
                ? 'Saving Password...'
                : 'Signing In...'
              : isSetup
                ? 'Create Password & Open Panel'
                : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#E2E6EC] text-xs text-[#6B7280] flex items-center justify-between gap-2">
          <span>HTTP/HTTPS Forward Proxy</span>
          <span>
            SIFAT ·{' '}
            <a
              href="https://github.com/FX-SIF4T"
              target="_blank"
              rel="noreferrer"
              className="text-[#0F4C81] hover:underline"
            >
              FX-SIF4T
            </a>
          </span>
        </div>
      </div>
    </div>
  );
}
