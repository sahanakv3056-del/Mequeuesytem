import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  RotateCcw,
  Save,
  Shield,
  Trash2,
} from 'lucide-react';
import { hospitalApi, type AdminDashboardResponse } from '../lib/api';
import {
  FIREBASE_COLLECTION_BLUEPRINT,
  FIREBASE_LATER_SETUP_STEPS,
} from '../config/firebaseSchemaGuide';

interface SystemSettingsPageProps {
  authToken: string;
  data: AdminDashboardResponse | null;
  onRefresh: () => Promise<void>;
}

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Asia/Dubai',
  'Asia/Singapore',
];

export function SystemSettingsPage({ authToken, data, onRefresh }: SystemSettingsPageProps) {
  const s = data?.settings;
  const [hospitalName, setHospitalName] = useState(s?.hospitalName || '');
  const [hospitalTagline, setHospitalTagline] = useState(s?.hospitalTagline || '');
  const [timezone, setTimezone] = useState(s?.timezone || 'Asia/Kolkata');
  const [closingTime, setClosingTime] = useState(s?.closingTime || '20:00');
  const [autoDailyResetEnabled, setAutoDailyResetEnabled] = useState(s?.autoDailyResetEnabled ?? true);
  const [unattendedPolicy, setUnattendedPolicy] = useState<'CANCELLED' | 'ARCHIVED_UNATTENDED'>(
    s?.unattendedPolicy || 'ARCHIVED_UNATTENDED',
  );
  const [smsProvider, setSmsProvider] = useState<'mock' | 'fast2sms' | 'msg91'>(s?.smsProvider || 'mock');
  const [smsEnabled, setSmsEnabled] = useState<boolean>(s?.smsEnabled ?? false);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (!s) return;
    setHospitalName(s.hospitalName);
    setHospitalTagline(s.hospitalTagline);
    setTimezone(s.timezone);
    setClosingTime(s.closingTime);
    setAutoDailyResetEnabled(s.autoDailyResetEnabled);
    setUnattendedPolicy(s.unattendedPolicy);
    setSmsProvider(s.smsProvider || 'mock');
    setSmsEnabled(Boolean(s.smsEnabled));
  }, [s]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('save');
    setFeedback(null);
    try {
      await hospitalApi.updateSettings(authToken, {
        hospitalName,
        hospitalTagline,
        timezone,
        closingTime,
        autoDailyResetEnabled,
        unattendedPolicy,
        smsProvider,
        smsEnabled,
      });
      setFeedback({ type: 'success', message: 'Hospital settings and daily queue schedule saved.' });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to save settings.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualDailyReset = async () => {
    setBusyAction('reset');
    setFeedback(null);
    try {
      const res = await hospitalApi.runDailyReset(authToken);
      setFeedback({
        type: 'success',
        message: `Daily queue reset completed for ${res.summary.date}: archived ${res.summary.totalRegistered} patient record(s) and reset doctor token counters for the next working day.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Daily reset failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadDemo = async () => {
    setBusyAction('demo-load');
    setFeedback(null);
    try {
      const res = await hospitalApi.loadDemoData(authToken);
      setFeedback({
        type: 'success',
        message: `Loaded ${res.createdTokens} sample demonstration patients across doctors. Demo entries are flagged separately and can be cleared anytime.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load demo data.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearDemo = async () => {
    setBusyAction('demo-clear');
    setFeedback(null);
    try {
      await hospitalApi.clearDemoData(authToken);
      setFeedback({ type: 'success', message: 'Cleared all demonstration data. Production queue is clean.' });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to clear demo data.' });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <p className="text-xs font-semibold text-blue-700">Hospital Configuration &amp; Integrations</p>
        <h1 className="text-2xl font-bold text-slate-950 mt-0.5">System Settings</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure hospital identity, automatic daily queue reset timezone and closing hours, demonstration mode, and external gateway setup steps.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2.5 p-4 rounded-xl border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Hospital Profile & Daily Reset Policy */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <Clock className="w-4 h-4 text-blue-700" />
          <h2 className="text-base font-bold text-slate-900">Hospital Identity &amp; Automatic Daily Queue Reset</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="set-hname" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Hospital Name
            </label>
            <input
              id="set-hname"
              type="text"
              required
              value={hospitalName}
              onChange={(e) => setHospitalName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="set-htag" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tagline / Subtitle
            </label>
            <input
              id="set-htag"
              type="text"
              value={hospitalTagline}
              onChange={(e) => setHospitalTagline(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="set-tz" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Hospital Timezone (IANA)
            </label>
            <select
              id="set-tz"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white font-mono"
            >
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="set-close" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Daily Closing Time (24-Hour Format)
            </label>
            <input
              id="set-close"
              type="time"
              required
              value={closingTime}
              onChange={(e) => setClosingTime(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="set-policy" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Unattended Waiting Patients Policy at Closing
            </label>
            <select
              id="set-policy"
              value={unattendedPolicy}
              onChange={(e) => setUnattendedPolicy(e.target.value as 'CANCELLED' | 'ARCHIVED_UNATTENDED')}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="ARCHIVED_UNATTENDED">Archive as Unattended (Preserve Record)</option>
              <option value="CANCELLED">Archive as Cancelled (Preserve Record)</option>
            </select>
          </div>

          <div>
            <label htmlFor="set-sms-provider" className="block text-xs font-semibold text-slate-700 mb-1.5">
              SMS Provider Mode (SMS_PROVIDER)
            </label>
            <select
              id="set-sms-provider"
              value={smsProvider}
              onChange={(e) => setSmsProvider(e.target.value as 'mock' | 'fast2sms' | 'msg91')}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="mock">mock — DEMONSTRATION MODE (Simulated DEMO SENT, No Real SMS)</option>
              <option value="fast2sms">fast2sms — Fast2SMS Live DLT (Requires TRAI DLT Approval)</option>
              <option value="msg91">msg91 — MSG91 Live Flow (Requires TRAI DLT Approval)</option>
            </select>
          </div>

          <div className="space-y-3 pt-2 md:col-span-2">
            <div className="flex items-center gap-3">
              <input
                id="set-auto-reset"
                type="checkbox"
                checked={autoDailyResetEnabled}
                onChange={(e) => setAutoDailyResetEnabled(e.target.checked)}
                className="w-4 h-4 accent-blue-700"
              />
              <label htmlFor="set-auto-reset" className="text-sm font-medium text-slate-800">
                Enable automatic daily queue close &amp; counter reset at closing time
              </label>
            </div>

            <div className="flex items-center gap-3">
              <input
                id="set-sms-enabled"
                type="checkbox"
                checked={smsEnabled}
                onChange={(e) => setSmsEnabled(e.target.checked)}
                className="w-4 h-4 accent-blue-700"
              />
              <label htmlFor="set-sms-enabled" className="text-sm font-medium text-slate-800">
                Enable live Normal SMS dispatch via Fast2SMS / MSG91 (used only when SMS Provider is set to fast2sms/msg91 with approved DLT credentials)
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
          <span className="text-xs text-slate-500">
            Last reset date: <strong className="font-mono text-slate-700">{s?.lastResetDate || 'Never'}</strong>
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleManualDailyReset}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Run Daily Queue Reset Now</span>
            </button>
            <button
              type="submit"
              disabled={busyAction !== null}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              {busyAction === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Settings</span>
            </button>
          </div>
        </div>
      </form>

      {/* Demonstration Mode Control */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-blue-700" />
          <h2 className="text-base font-bold text-slate-900">Demonstration Mode (Sample Patient Data)</h2>
        </div>
        <p className="text-sm text-slate-600">
          Production databases remain empty of fake patients by default. Use Demonstration Mode only for training or testing queues, waiting-time math, and the ESP32 simulator. Demo records never transmit paid SMS messages.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleLoadDemo}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span>Load Sample Demo Queue</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleClearDemo}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear All Demo Records</span>
          </button>
        </div>
      </section>

      {/* Honest Integration Readiness & Setup Guides (Firebase + SMS + ESP32) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
          <Shield className="w-4 h-4 text-blue-700" />
          <h2 className="text-base font-bold text-slate-900">
            External Integration Status &amp; Future Configuration Guide
          </h2>
        </div>

        {/* Honest connection status summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-slate-900">Firebase Cloud Messaging (FCM)</p>
            <p className={`font-semibold ${data?.fcmConfig?.fullyConfigured ? 'text-emerald-700' : 'text-slate-700'}`}>
              {data?.fcmConfig?.fullyConfigured
                ? 'Configured (Free Spark Plan — Ready)'
                : 'Optional · Not Configured (Demo Mode)'}
            </p>
            <p className="text-slate-600">
              Completely optional until Firebase Spark setup is done. No Firebase credentials or billing account required to run Demo Mode. See the 5-step guide in <strong>Push (FCM) &amp; Demo SMS</strong>.
            </p>
          </div>
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-slate-900">SMS Notification Service</p>
            <p className="font-semibold text-indigo-800">
              {data?.smsConfig?.configured && data?.smsConfig?.smsEnabled
                ? 'Configured (Fast2SMS Live DLT Active)'
                : data?.smsConfig?.provider === 'mock'
                  ? 'DEMO SENT – NO REAL SMS'
                  : 'Paused (DLT Credentials Required)'}
            </p>
            <p className="text-slate-600">
              Default <code className="font-mono">SMS_PROVIDER={data?.smsConfig?.provider || 'mock'}</code> requires zero Fast2SMS API keys or TRAI DLT template variables.
            </p>
          </div>
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-bold text-slate-900">ESP32 Hardware Boards</p>
            <p className="font-semibold text-slate-700">
              {data?.devices?.some((d) => d.online && !d.isSimulated)
                ? 'Physical Board Connected'
                : 'Optional · Bench Simulator Ready'}
            </p>
            <p className="text-slate-600">
              Backend endpoints <code className="font-mono">/api/esp32/status</code> and{' '}
              <code className="font-mono">/api/esp32/next-call</code> are ready for future hardware flashing without blocking Demo Mode.
            </p>
          </div>
        </div>

        {/* Firebase Preparation Blueprint */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">
            1. Firebase Integration Preparation (For Later Migration)
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            The data model and API contracts are structured around the 7 planned Firestore collections so you can connect Firebase cleanly whenever you are ready:
          </p>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-2 px-3">Collection</th>
                  <th className="py-2 px-3">Purpose</th>
                  <th className="py-2 px-3">Security Rule Policy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {FIREBASE_COLLECTION_BLUEPRINT.map((col) => (
                  <tr key={col.collection}>
                    <td className="py-2 px-3 font-mono font-semibold text-blue-800 whitespace-nowrap">
                      {col.collection}
                    </td>
                    <td className="py-2 px-3 text-slate-700">{col.purpose}</td>
                    <td className="py-2 px-3 text-slate-600">{col.accessPolicy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600">
            {FIREBASE_LATER_SETUP_STEPS.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">2. Fast2SMS Gateway (Ready for Future DLT Approval)</h3>
            <p>
              Set these variables securely in server environment secrets when approved. Never expose them in frontend code:
            </p>
            <ul className="list-disc pl-4 space-y-1 font-mono text-[11px] text-slate-800">
              <li>SMS_PROVIDER=fast2sms (currently mock)</li>
              <li>SMS_API_KEY=&lt;your Fast2SMS API key&gt;</li>
              <li>SMS_SENDER_ID=&lt;approved 6-char TRAI DLT sender ID&gt;</li>
              <li>SMS_DLT_ENTITY_ID=&lt;TRAI DLT Principal Entity ID&gt;</li>
              <li>SMS_DLT_REG_TEMPLATE_ID=&lt;approved registration template ID&gt;</li>
              <li>SMS_DLT_REMINDER_TEMPLATE_ID=&lt;approved 5-min reminder template ID&gt;</li>
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">3. ESP32 Hardware API Key &amp; Admin Passcode</h3>
            <p>
              Protect hardware and production console endpoints with dedicated server environment secrets:
            </p>
            <ul className="list-disc pl-4 space-y-1 font-mono text-[11px] text-slate-800">
              <li>ESP32_DEVICE_KEY=&lt;random 32-char secret&gt;</li>
              <li>ADMIN_PASSCODE=&lt;optional env override admin passcode&gt;</li>
            </ul>
            <p className="text-slate-500">
              Physical ESP32 boards authenticate using the <code className="font-mono">X-Device-Key</code> header against{' '}
              <code className="font-mono">GET /api/esp32/status</code> and{' '}
              <code className="font-mono">POST /api/esp32/next-call</code>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
