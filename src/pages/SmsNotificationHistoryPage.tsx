import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  MessageSquareText,
  RefreshCw,
  RotateCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { hospitalApi, type AdminDashboardResponse } from '../lib/api';
import { PushStatusLabel, SmsStatusLabel, formatTimeShort } from '../components/StatusIndicator';
import type { PushEventType, SmsDiagnosticReport } from '../types/hospital';

interface SmsNotificationHistoryPageProps {
  authToken: string;
  data: AdminDashboardResponse | null;
  onRefresh: () => Promise<void>;
}

const FREE_FCM_SPARK_SETUP_STEPS: Array<{ step: string; detail: string }> = [
  {
    step: '1. Create a Free Firebase Project (Spark Plan — $0, No Billing Required)',
    detail:
      'Open console.firebase.google.com, click "Create a project", name it (e.g. medqueue-hospital), and keep the default free Spark Plan. Do NOT upgrade to Blaze or enter a credit card—Firebase Cloud Messaging (FCM) is 100% free.',
  },
  {
    step: '2. Register a Web App (</>) & Copy Public Web Config',
    detail:
      'In Project Overview, click the Web icon (</>), register an app nickname, and copy the 5 firebaseConfig fields into environment variables: FCM_WEB_API_KEY (apiKey), FCM_WEB_AUTH_DOMAIN (authDomain), FCM_WEB_PROJECT_ID (projectId), FCM_WEB_MESSAGING_SENDER_ID (messagingSenderId), and FCM_WEB_APP_ID (appId).',
  },
  {
    step: '3. Enable Cloud Messaging & Generate the Free Web Push VAPID Key',
    detail:
      'Go to Project Settings -> Cloud Messaging tab. Verify "Firebase Cloud Messaging API (V1)" is Enabled. Scroll to "Web configuration -> Web Push certificates", click "Generate key pair", and copy the Key pair string into FCM_WEB_VAPID_KEY.',
  },
  {
    step: '4. Generate a Backend Service Account Key (Server-Side Secrets Only)',
    detail:
      'Go to Project Settings -> Service Accounts -> click "Generate new private key" to download the JSON file. Copy project_id -> FCM_PROJECT_ID, client_email -> FCM_CLIENT_EMAIL, and private_key -> FCM_PRIVATE_KEY into backend server secrets (NEVER expose in frontend code). Optional: create a free Spark Cloud Firestore database in Build -> Firestore Database to mirror FCM tokens in Firestore.',
  },
  {
    step: '5. Keep SMS in Free Demo Mode (No Paid SMS / No DLT Needed)',
    detail:
      'Keep SMS_PROVIDER=mock and DEMO_MODE=true. You do NOT need Fast2SMS API keys or TRAI DLT template IDs. All simulated SMS logs stay clearly labeled DEMO SENT – NO REAL SMS.',
  },
  {
    step: '6. Test Real Chrome Push Notifications End-to-End',
    detail:
      'Open the app over HTTPS (or http://localhost:3000) in Google Chrome. Register a patient online (or open Track Token -> /?token=001) and click "Enable Push Alerts (FCM)" -> click Allow in Chrome. Then open the Admin Dashboard in another tab, click "Call Next Patient", and verify the Chrome desktop notification appears (foreground & background), clicking it opens /?token=001, and the Push Log updates to DELIVERED (CONFIRMED).',
  },
];

function formatEventTypeLabel(type: string): string {
  if (type === 'TOKEN_CALLED') return 'Token Called';
  if (type === 'FIVE_MINUTE_REMINDER') return '5-Min Reminder';
  return 'Registration Confirmation';
}

export function SmsNotificationHistoryPage({
  authToken,
  data,
  onRefresh,
}: SmsNotificationHistoryPageProps) {
  const [filterType, setFilterType] = useState<'ALL' | 'REGISTRATION_CONFIRMATION' | 'FIVE_MINUTE_REMINDER' | 'TOKEN_CALLED'>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; message: string } | null>(null);
  const [diagnostic, setDiagnostic] = useState<SmsDiagnosticReport | null>(null);

  const smsConfig = data?.smsConfig;
  const fcmConfig = data?.fcmConfig;
  const notifications = data?.notifications || [];
  const pushNotifications = data?.pushNotifications || [];

  const filteredSms = useMemo(() => {
    return notifications
      .filter((n) => (filterType === 'ALL' ? true : n.type === filterType))
      .filter((n) => (filterStatus === 'ALL' ? true : n.status === filterStatus));
  }, [notifications, filterType, filterStatus]);

  const filteredPush = useMemo(() => {
    return pushNotifications.filter((p) => (filterType === 'ALL' ? true : p.eventType === filterType));
  }, [pushNotifications, filterType]);

  const upcomingReminders = useMemo(() => {
    return (data?.tokens || []).filter((t) => t.status === 'WAITING' && !t.reminderSmsSent);
  }, [data?.tokens]);

  const handleDiagnoseSms = async () => {
    setBusyId('diagnose');
    setFeedback(null);
    try {
      const report = await hospitalApi.diagnoseSms(authToken);
      setDiagnostic(report);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to check SMS mode.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendReminderNow = async (tokenId: string, tokenNumber: string) => {
    setBusyId(`send-${tokenId}`);
    setFeedback(null);
    try {
      const res = await hospitalApi.sendSms(authToken, {
        tokenId,
        type: 'FIVE_MINUTE_REMINDER',
      });
      setFeedback({
        type: res.record.status === 'SENT' || res.record.status === 'DEMO_SENT' ? 'info' : 'error',
        message:
          res.record.status === 'DEMO_SENT'
            ? `5-Minute Reminder logged for Token ${tokenNumber}: DEMO SENT – NO REAL SMS. FCM Push alert was also triggered (check Push Log for delivery status).`
            : res.record.status === 'SENT'
              ? `5-Minute Reminder accepted by ${res.record.provider.toUpperCase()} for Token ${tokenNumber}.`
              : `5-Minute Reminder for Token ${tokenNumber} (${res.record.status}): ${res.record.errorMessage || 'Not sent'}`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to trigger reminder notification.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleTriggerPush = async (tokenId: string, tokenNumber: string, eventType: PushEventType) => {
    setBusyId(`push-${tokenId}-${eventType}`);
    setFeedback(null);
    try {
      const res = await hospitalApi.sendPush(authToken, { tokenId, eventType });
      setFeedback({
        type: res.record.status === 'FCM_ACCEPTED' || res.record.status === 'FCM_DELIVERED_CONFIRMED' ? 'info' : 'error',
        message: `FCM Push (${formatEventTypeLabel(eventType)}) for Token ${tokenNumber}: ${res.record.status}${
          res.record.errorMessage ? ` — ${res.record.errorMessage}` : res.record.note ? ` — ${res.record.note}` : ''
        }`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to send FCM push alert.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRetry = async (id: string) => {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await hospitalApi.retrySms(authToken, id);
      setFeedback({
        type: res.record.status === 'SENT' || res.record.status === 'DEMO_SENT' ? 'info' : 'error',
        message: `Retry result for Token ${res.record.tokenNumber}: ${
          res.record.status === 'DEMO_SENT' ? 'DEMO SENT – NO REAL SMS' : res.record.status
        }${res.record.errorMessage ? ` — ${res.record.errorMessage}` : ''}`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Retry failed.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRunScheduler = async () => {
    setBusyId('scheduler');
    setFeedback(null);
    try {
      const res = await hospitalApi.runReminderCheck(authToken);
      setFeedback({
        type: 'info',
        message:
          res.sentCount > 0
            ? `Processed ${res.sentCount} 5-minute reminder notification(s) across FCM Push and Demo SMS.`
            : 'Scheduler checked all waiting queues — no patients are currently within the 5-minute window.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to run reminder check.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const provider = smsConfig?.provider || 'mock';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-blue-700">
            No-Cost Notification System · Firebase Cloud Messaging (Free Spark Plan) + Demo SMS
          </p>
          <h1 className="text-2xl font-bold text-slate-950 mt-0.5">
            Push (FCM) &amp; Demo SMS Notifications
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Monitors free FCM push alerts for Registration, 5-Minute Reminders, and Token Calls alongside simulated Demo SMS logs. Push alerts are never marked delivered until confirmed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            disabled={busyId !== null}
            onClick={handleDiagnoseSms}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
          >
            {busyId === 'diagnose' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4 text-blue-700" />}
            <span>Check SMS Mode</span>
          </button>

          <button
            type="button"
            disabled={busyId !== null}
            onClick={handleRunScheduler}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${busyId === 'scheduler' ? 'animate-spin' : ''}`} />
            <span>Run 5-Min Reminder Check</span>
          </button>
        </div>
      </div>

      {/* Dual Status Summary: Optional Free FCM Push + Mock Demo SMS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section
          className={`rounded-xl border p-5 space-y-3 ${
            fcmConfig?.fullyConfigured
              ? 'bg-emerald-50/70 border-emerald-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {fcmConfig?.fullyConfigured ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <BellRing className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
              )}
              <div>
                <h2 className="text-sm font-bold text-slate-950">
                  Firebase Cloud Messaging (FCM) — Optional (Free Spark Plan)
                </h2>
                <p className="text-xs text-slate-700 mt-0.5">
                  {fcmConfig?.modeLabel || 'Optional — Not Configured (Running in Demo Mode without FCM; no push alerts sent)'}
                </p>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-slate-800 whitespace-nowrap">
              {fcmConfig?.fullyConfigured ? '$0 · Active' : 'Optional · Demo Mode'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-200/80 text-xs">
            <div>
              <span className="text-slate-500 block">Web Push Config</span>
              <strong className={fcmConfig?.webConfigured ? 'text-emerald-700' : 'text-slate-700'}>
                {fcmConfig?.webConfigured ? 'Configured' : 'Optional (Unset)'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">Server HTTP v1</span>
              <strong className={fcmConfig?.serverConfigured ? 'text-emerald-700' : 'text-slate-700'}>
                {fcmConfig?.serverConfigured ? 'Configured' : 'Optional (Unset)'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">Subscribed Tokens</span>
              <strong className="font-mono text-slate-900">{data?.fcmSubscribedTokenCount || 0}</strong>
            </div>
          </div>

          {fcmConfig && !fcmConfig.fullyConfigured && (
            <p className="text-xs text-slate-600 pt-1 leading-relaxed">
              The app runs normally in <strong>DEMO MODE</strong> without Firebase or FCM credentials. Push alerts remain honestly marked <strong>NOT SENT</strong> (never faked) until you follow the optional 5-step Spark setup guide below.
            </p>
          )}
        </section>

        <section className="rounded-xl border p-5 space-y-3 bg-indigo-50/80 border-indigo-200">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FlaskConical className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-slate-950">DEMO SENT – NO REAL SMS</h2>
                <p className="text-xs text-slate-700 mt-0.5">
                  Default <code className="font-mono">SMS_PROVIDER={provider}</code> runs with zero Fast2SMS API keys or TRAI DLT credentials required. No paid SMS is sent.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-indigo-900 whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>SMS_PROVIDER={provider}</span>
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-indigo-200/70 text-xs">
            <div>
              <span className="text-slate-600 block">Paid SMS / DLT Vars</span>
              <strong className="text-indigo-900">Not Required</strong>
            </div>
            <div>
              <span className="text-slate-600 block">Demo SMS Label</span>
              <strong className="text-indigo-900">DEMO SENT – NO REAL SMS</strong>
            </div>
            <div>
              <span className="text-slate-600 block">Duplicate Guard</span>
              <strong className="text-emerald-700">Active</strong>
            </div>
          </div>
        </section>
      </div>

      {diagnostic && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-sm font-bold text-slate-900">SMS Mode Check</h2>
            <span className="text-xs font-mono text-slate-500">{formatTimeShort(diagnostic.checkedAt)}</span>
          </div>
          <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
            {diagnostic.blockingReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </section>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Pending 5-Minute Reminders */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm font-bold text-slate-900">
              Pending 5-Minute Arrival Reminders ({upcomingReminders.length})
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Auto-checked every 30s · Triggers both FCM Push &amp; Demo SMS without duplicates
          </span>
        </div>

        {upcomingReminders.length === 0 ? (
          <p className="text-xs text-slate-500">
            No pending 5-minute reminders remaining for today’s waiting queue.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {upcomingReminders.slice(0, 6).map((t) => (
              <div key={t.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-900">{t.tokenNumber}</span>
                  <span className="font-mono text-blue-700">~{t.estimatedWaitMinutes}m est.</span>
                </div>
                <p className="text-slate-700 font-medium">
                  {t.patientName} · <span className="font-mono">{t.mobileNumber}</span>
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-slate-500 truncate">{t.doctorName}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => handleTriggerPush(t.id, t.tokenNumber, 'FIVE_MINUTE_REMINDER')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded cursor-pointer whitespace-nowrap"
                    >
                      <BellRing className="w-3 h-3" />
                      <span>FCM Push</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => handleSendReminderNow(t.id, t.tokenNumber)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3 h-3" />
                      <span>5-Min Reminder</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Firebase Cloud Messaging (FCM) Push Notification History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-bold text-slate-900">
                Firebase Cloud Messaging (FCM) Push History ({filteredPush.length})
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatic push alerts for Registration, 5-Minute Reminders, and Token Called. Marked DELIVERED (CONFIRMED) only after browser receipt acknowledgement.
            </p>
          </div>
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as typeof filterType)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white self-start sm:self-auto"
          >
            <option value="ALL">All Event Types</option>
            <option value="REGISTRATION_CONFIRMATION">Registration Confirmation</option>
            <option value="FIVE_MINUTE_REMINDER">5-Minute Reminder</option>
            <option value="TOKEN_CALLED">Token Called</option>
          </select>
        </div>

        {filteredPush.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <BellRing className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">No FCM push events logged yet</p>
            <p className="text-xs text-slate-500">
              Register a patient or click NEXT CALL on the Admin Dashboard to record registration, reminder, and token-called push events here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Token &amp; Patient</th>
                  <th className="py-3 px-4">Event</th>
                  <th className="py-3 px-4">FCM Message ID</th>
                  <th className="py-3 px-4">Message &amp; Delivery Note</th>
                  <th className="py-3 px-4">Push Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPush.map((p) => (
                  <tr key={p.id} className="align-top hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {formatTimeShort(p.createdAt)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{p.tokenNumber}</div>
                      <div className="text-xs text-slate-700">{p.patientName}</div>
                      <div className="text-xs text-slate-500">{p.roomNumber}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {formatEventTypeLabel(p.eventType)}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600 max-w-[160px] truncate" title={p.fcmMessageId || ''}>
                      {p.fcmMessageId || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 max-w-md space-y-1">
                      <p className="font-semibold text-slate-900">{p.title}</p>
                      <p className="leading-relaxed">{p.body}</p>
                      {p.errorMessage && <p className="text-amber-800 font-medium">{p.errorMessage}</p>}
                      {!p.errorMessage && p.note && <p className="text-slate-500">{p.note}</p>}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <PushStatusLabel status={p.status} />
                      <div className="text-xs text-slate-400 mt-0.5">Devices: {p.deviceCount}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Demo SMS Notification History Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Demo SMS Notification History ({filteredSms.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              All demo SMS logs are labeled <strong>DEMO SENT – NO REAL SMS</strong>. Paid SMS transmission is disabled.
            </p>
          </div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white self-start sm:self-auto"
          >
            <option value="ALL">All SMS Statuses</option>
            <option value="DEMO_SENT">DEMO SENT – NO REAL SMS</option>
            <option value="SENT">REQUEST ACCEPTED (Live)</option>
            <option value="FAILED">FAILED</option>
          </select>
        </div>

        {filteredSms.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <MessageSquareText className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">No demo SMS logs recorded yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Token &amp; Patient</th>
                  <th className="py-3 px-4">Event / Provider</th>
                  <th className="py-3 px-4">Ref ID</th>
                  <th className="py-3 px-4">Message</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSms.map((n) => (
                  <tr key={n.id} className="align-top hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {formatTimeShort(n.createdAt)}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{n.tokenNumber}</div>
                      <div className="text-xs text-slate-700">{n.patientName}</div>
                      <div className="text-xs font-mono text-slate-500">{n.mobileNumber}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                      <div className="font-semibold text-slate-800">{formatEventTypeLabel(n.type)}</div>
                      <div className="text-slate-400 uppercase font-mono mt-0.5">{n.provider}</div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {n.requestId || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 max-w-md">
                      <p className="leading-relaxed">{n.message}</p>
                      {n.status === 'DEMO_SENT' || n.status === 'DISABLED_DEMO' ? (
                        <p className="mt-1 text-indigo-700 font-semibold">DEMO SENT – NO REAL SMS</p>
                      ) : n.errorMessage ? (
                        <p className="mt-1 text-red-700 font-medium">{n.errorMessage}</p>
                      ) : null}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <SmsStatusLabel status={n.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {n.status === 'DEMO_SENT' || n.status === 'DISABLED_DEMO' ? (
                        <span className="text-xs font-medium text-indigo-700">Simulated</span>
                      ) : n.status === 'SENT' ? (
                        <span className="text-xs font-medium text-emerald-700">Request Accepted</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => handleRetry(n.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                        >
                          <RotateCw className={`w-3.5 h-3.5 ${busyId === n.id ? 'animate-spin' : ''}`} />
                          <span>Retry</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Free Firebase Spark Plan FCM Setup Guide */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-blue-700" />
            <h2 className="text-base font-bold text-slate-900">
              Free Firebase Cloud Messaging (FCM) Setup Guide — Spark Plan ($0, No Billing Required)
            </h2>
          </div>
          <span className="text-xs font-mono text-emerald-700 font-semibold">100% Free Tier</span>
        </div>

        <ol className="space-y-3 text-xs text-slate-700">
          {FREE_FCM_SPARK_SETUP_STEPS.map((item) => (
            <li key={item.step} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
              <p className="font-bold text-slate-900">{item.step}</p>
              <p className="leading-relaxed">{item.detail}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
