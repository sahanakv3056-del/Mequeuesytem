import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, KeyRound, Loader2, ShieldCheck, UserCheck } from 'lucide-react';
import { hospitalApi } from '../lib/api';
import type { AuthStatusResponse } from '../types/hospital';

interface AdminLoginPageProps {
  authStatus: AuthStatusResponse | null;
  sessionNotice?: string | null;
  onDismissSessionNotice?: () => void;
  onAuthenticated: (token: string, admin: { name: string; email: string; role: string }) => void;
}

export function AdminLoginPage({
  authStatus,
  sessionNotice,
  onDismissSessionNotice,
  onAuthenticated,
}: AdminLoginPageProps) {
  const requiresSetup = authStatus?.requiresSetup ?? false;
  const envPasscodeActive = authStatus?.envPasscodeActive ?? false;
  const demoModeActive = authStatus?.demoModeActive ?? false;
  const demoPreviewAllowed = authStatus?.demoPreviewAllowed ?? false;

  const [mode, setMode] = useState<'login' | 'setup'>(requiresSetup && !demoModeActive ? 'setup' : 'login');
  const [role, setRole] = useState<'admin' | 'staff'>('admin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState<'admin' | 'staff' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!requiresSetup && mode === 'setup') {
      setMode('login');
    }
  }, [requiresSetup, mode]);

  const handleDemoPreview = async (demoRole: 'admin' | 'staff') => {
    setError(null);
    onDismissSessionNotice?.();
    setDemoLoading(demoRole);
    try {
      const res = await hospitalApi.demoPreviewLogin(demoRole);
      onAuthenticated(res.token, res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enter Demo Mode.');
    } finally {
      setDemoLoading(null);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    onDismissSessionNotice?.();
    if (password.length < 8) {
      setError('Admin password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await hospitalApi.setupAdmin({ name, email, password });
      onAuthenticated(res.token, res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete admin setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    onDismissSessionNotice?.();
    if (!password.trim()) {
      setError('Please enter your administrator passcode or password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await hospitalApi.loginAdmin({
        email: email.trim() || undefined,
        password,
        role,
      });
      onAuthenticated(res.token, res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const showConfigNotice = authStatus !== null && !envPasscodeActive;

  return (
    <div className="max-w-md mx-auto px-4 py-12 space-y-5">
      {sessionNotice && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-950"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
          <div className="flex-1">
            <p className="font-semibold">Authentication Required</p>
            <p className="text-xs text-amber-900 mt-0.5 leading-relaxed">{sessionNotice}</p>
          </div>
        </div>
      )}

      {demoPreviewAllowed && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-5 space-y-3.5">
          <div>
            <p className="text-xs font-semibold text-blue-800">Demo Mode Active</p>
            <h2 className="text-base font-bold text-slate-950 mt-0.5">Preview Admin &amp; Reception Console</h2>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Use 1-click Demo Mode access below or sign in using the form with your configured server{' '}
              <span className="font-mono font-semibold">ADMIN_PASSCODE</span> or Demo Mode credentials.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={demoLoading !== null}
              onClick={() => handleDemoPreview('admin')}
              className="h-10 px-3 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {demoLoading === 'admin' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>{demoLoading === 'admin' ? 'Opening...' : 'Demo Admin (1-Click)'}</span>
            </button>
            <button
              type="button"
              disabled={demoLoading !== null}
              onClick={() => handleDemoPreview('staff')}
              className="h-10 px-3 inline-flex items-center justify-center gap-2 text-xs font-semibold text-blue-900 bg-white border border-blue-300 hover:bg-blue-100/60 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {demoLoading === 'staff' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
              <span>{demoLoading === 'staff' ? 'Opening...' : 'Demo Staff (1-Click)'}</span>
            </button>
          </div>
        </div>
      )}

      {showConfigNotice && (
        <div
          role="status"
          className="flex items-start gap-2.5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">ADMIN_PASSCODE is not configured in server environment variables</p>
            <p className="text-amber-800 mt-0.5">
              For production deployments, set <span className="font-mono font-semibold">ADMIN_PASSCODE</span> in server Secrets
              {requiresSetup ? ' or create a hospital administrator account using Initial Admin Setup below.' : '.'}
            </p>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
            {mode === 'setup' ? <KeyRound className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
          <h1 className="text-2xl font-bold text-slate-950">
            {mode === 'setup' ? 'Initial Hospital Admin Setup' : 'Admin & Staff Sign In'}
          </h1>
          <p className="text-sm text-slate-600">
            {mode === 'setup'
              ? 'Create the primary hospital administrator account to secure the dashboard, reception desk, SMS logs, and ESP32 settings.'
              : envPasscodeActive
                ? 'Sign in with your configured server ADMIN_PASSCODE (or STAFF_PASSCODE for reception staff).'
                : 'Sign in with your authorized hospital credentials or Demo Mode credentials while Demo Mode is active.'}
          </p>
        </div>

        {requiresSetup && (
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('setup');
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'setup' ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Initial Admin Setup
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'setup' && requiresSetup ? (
          <form onSubmit={handleSetup} className="space-y-4">
            <div>
              <label htmlFor="setup-name" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Administrator Full Name
              </label>
              <input
                id="setup-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Dr. Kavita Rao"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="setup-email" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Hospital Email
              </label>
              <input
                id="setup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@hospital.org"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="setup-password" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Create Password (min. 8 characters)
              </label>
              <input
                id="setup-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="setup-confirm" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Confirm Password
              </label>
              <input
                id="setup-confirm"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{submitting ? 'Securing Account...' : 'Create Admin Account & Continue'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <span className="block text-sm font-semibold text-slate-800 mb-1.5">Login Role</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRole('admin')}
                  className={`h-10 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    role === 'admin'
                      ? 'bg-blue-50 border-blue-600 text-blue-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Hospital Admin
                </button>
                <button
                  type="button"
                  onClick={() => setRole('staff')}
                  className={`h-10 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    role === 'staff'
                      ? 'bg-blue-50 border-blue-600 text-blue-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Reception Staff
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="login-email" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Hospital Email <span className="text-xs font-normal text-slate-500">(optional for server passcode)</span>
              </label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={role === 'staff' ? 'staff@hospital.org' : 'admin@hospital.org'}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-semibold text-slate-800 mb-1.5">
                {role === 'staff' ? 'Staff Passcode / Password' : 'Administrator Passcode / Password'}
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter passcode or password"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>
                {submitting
                  ? 'Verifying...'
                  : role === 'staff'
                    ? 'Sign In to Reception Desk'
                    : 'Sign In to Admin Console'}
              </span>
            </button>
          </form>
        )}

        <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-100 pt-4">
          All passcodes and passwords are verified strictly on the server with constant-time comparison and salted scrypt hashing. No credentials are stored in frontend code or browser storage.
        </p>
      </div>
    </div>
  );
}
