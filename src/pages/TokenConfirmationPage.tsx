import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Stethoscope,
  Volume2,
} from 'lucide-react';
import { hospitalApi, type TokenLookupResponse } from '../lib/api';
import {
  getChromePushDiagnostics,
  listenToForegroundFcm,
  subscribeBrowserToFcm,
  type FcmForegroundMessage,
} from '../lib/fcmClient';
import {
  PushStatusLabel,
  RegistrationTypeLabel,
  SmsStatusLabel,
  TokenStatusLabel,
  formatTimeShort,
  formatWaitMinutes,
} from '../components/StatusIndicator';
import type { AppPage } from '../components/Layout';
import type { FcmPublicWebConfig, PushEventType } from '../types/hospital';

interface TokenConfirmationPageProps {
  initialTokenLookup: string | null;
  realtimeVersion: number;
  onNavigate: (page: AppPage) => void;
}

function formatPushEventLabel(eventType: PushEventType): string {
  if (eventType === 'TOKEN_CALLED') return 'Token Called Alert';
  if (eventType === 'FIVE_MINUTE_REMINDER') return '5-Minute Reminder';
  return 'Registration Confirmation';
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.55);
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export function TokenConfirmationPage({
  initialTokenLookup,
  realtimeVersion,
  onNavigate,
}: TokenConfirmationPageProps) {
  const [searchInput, setSearchInput] = useState(initialTokenLookup || '');
  const [activeLookup, setActiveLookup] = useState(initialTokenLookup || '');
  const [details, setDetails] = useState<TokenLookupResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Free FCM Push Notification state
  const [fcmConfig, setFcmConfig] = useState<FcmPublicWebConfig | null>(null);
  const [subscribingPush, setSubscribingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
  const [foregroundBanner, setForegroundBanner] = useState<FcmForegroundMessage | null>(null);
  const [liveAudioAlerts, setLiveAudioAlerts] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [chromeDiag, setChromeDiag] = useState(() => getChromePushDiagnostics());
  const previousStatusRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialTokenLookup) {
      setSearchInput(initialTokenLookup);
      setActiveLookup(initialTokenLookup);
    }
  }, [initialTokenLookup]);

  useEffect(() => {
    hospitalApi
      .getFcmPublicConfig()
      .then((cfg) => setFcmConfig(cfg))
      .catch(() => setFcmConfig(null));
  }, []);

  const fetchToken = useCallback(async (lookupCode: string) => {
    const clean = lookupCode.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const data = await hospitalApi.lookupToken(clean);
      setDetails(data);
    } catch (err) {
      setDetails(null);
      setError(err instanceof Error ? err.message : 'Unable to find that token.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeLookup) {
      void fetchToken(activeLookup);
    }
  }, [activeLookup, realtimeVersion, fetchToken]);

  // Listen for real-time status transition to SERVING (token called)
  useEffect(() => {
    if (!details) return;
    const currentStatus = details.token.status;
    if (previousStatusRef.current && previousStatusRef.current !== 'SERVING' && currentStatus === 'SERVING') {
      if (liveAudioAlerts) {
        playGentleChime();
      }
    }
    previousStatusRef.current = currentStatus;
  }, [details, liveAudioAlerts]);

  // Listen to foreground FCM push messages when configured & send confirmed delivery ACK
  useEffect(() => {
    if (!fcmConfig?.webConfigured) return;
    let unsub: (() => void) | null = null;
    let active = true;

    void listenToForegroundFcm(fcmConfig, (msg) => {
      if (!active) return;
      setForegroundBanner(msg);
      if (liveAudioAlerts) {
        playGentleChime();
      }
      if (msg.notificationId) {
        void hospitalApi.ackPushDelivery(msg.notificationId).then(() => {
          if (activeLookup) void fetchToken(activeLookup);
        }).catch(() => {});
      }
    }).then((fn) => {
      if (active) unsub = fn;
      else fn?.();
    });

    return () => {
      active = false;
      unsub?.();
    };
  }, [fcmConfig, activeLookup, fetchToken, liveAudioAlerts]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    setPushFeedback(null);
    previousStatusRef.current = null;
    setActiveLookup(searchInput.trim());
  };

  const handleEnableFcmPush = async () => {
    if (!details) return;
    setSubscribingPush(true);
    setPushFeedback(null);
    try {
      const cfg = fcmConfig || (await hospitalApi.getFcmPublicConfig());
      setFcmConfig(cfg);
      if (!cfg.webConfigured) {
        setPushFeedback({
          type: 'info',
          message: `Firebase Cloud Messaging is not configured yet (missing: ${cfg.missingWebFields.join(', ')}). Push alerts are not active until free Firebase Spark-plan keys are added in environment settings. Live on-page queue tracking still updates automatically below.`,
        });
        return;
      }

      const subResult = await subscribeBrowserToFcm(cfg);
      setChromeDiag(getChromePushDiagnostics());
      if (!subResult.ok) {
        setPushFeedback({ type: 'error', message: subResult.reason });
        return;
      }

      const saved = await hospitalApi.subscribeFcmPush(details.token.tokenNumber, subResult.fcmToken);
      const confirmationNote =
        saved.confirmationPushStatus === 'FCM_ACCEPTED'
          ? ' A token confirmation push request has been submitted to FCM (status will update to DELIVERED (CONFIRMED) once Chrome receives it).'
          : '';
      setPushFeedback({
        type: 'success',
        message: `Subscribed this Chrome browser to free FCM push alerts for Token ${saved.tokenNumber} (${saved.subscribedDeviceCount} device subscribed).${confirmationNote}`,
      });
      await fetchToken(details.token.tokenNumber);
    } catch (err) {
      setChromeDiag(getChromePushDiagnostics());
      setPushFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to enable FCM push notifications.',
      });
    } finally {
      setSubscribingPush(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!details) return;
    const shareUrl = `${window.location.origin}/?token=${encodeURIComponent(details.token.tokenNumber)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setPushFeedback({
        type: 'info',
        message: `Direct tracking URL: ${shareUrl}`,
      });
    }
  };

  const queuePositionDisplay = !details
    ? '—'
    : details.token.status === 'SERVING'
      ? 'Now Serving'
      : details.token.status === 'COMPLETED'
        ? 'Completed'
        : details.token.status === 'CANCELLED'
          ? 'Cancelled'
          : details.queuePosition !== null
            ? `#${details.queuePosition}`
            : `#${details.token.patientsAhead + 1}`;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-blue-700 tracking-wide">
            Live Patient Token Tracker · Real-Time Queue Position &amp; Free FCM Push
          </p>
          <h1 className="text-3xl font-bold text-slate-950 mt-1">Track Your Outpatient Queue Token</h1>
        </div>
        <form onSubmit={handleLookupSubmit} className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Enter token (e.g. 001)"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            className="h-10 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Track
          </button>
        </form>
      </div>

      {foregroundBanner && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 p-4 rounded-xl bg-blue-950 text-white border border-blue-800"
        >
          <div className="flex items-start gap-3">
            <BellRing className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold">{foregroundBanner.title}</p>
              <p className="text-xs text-blue-100 mt-0.5">{foregroundBanner.body}</p>
              <p className="text-[11px] text-emerald-300 mt-1 font-medium">
                Push delivery confirmed by this browser.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setForegroundBanner(null)}
            className="text-xs text-blue-200 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {!details && !loading && !error && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
          <Stethoscope className="w-10 h-10 text-blue-700 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">Enter Your Token Number to Track Live Status</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              After online or reception registration, enter your 3-digit token number (such as{' '}
              <span className="font-mono font-semibold">001</span>) to see live queue position, estimated waiting time, and subscribe to free Firebase push notifications.
            </p>
          </div>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('register')}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Register as New Patient
            </button>
            <button
              type="button"
              onClick={() => onNavigate('queue')}
              className="px-5 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              View Live Queue Board
            </button>
          </div>
        </div>
      )}

      {details && (
        <div className="space-y-6">
          {/* Immediate Call Banner when Token is Called */}
          {details.token.status === 'SERVING' && (
            <div
              role="alert"
              className="rounded-xl bg-emerald-600 text-white px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <BellRing className="w-6 h-6 shrink-0 mt-0.5" />
                <div>
                  <p className="text-base font-bold">
                    Your Token {details.token.tokenNumber} Is Being Called Now!
                  </p>
                  <p className="text-sm text-emerald-50">
                    Please proceed immediately to <strong>{details.doctorRoom}</strong> for{' '}
                    <strong>{details.token.doctorName}</strong>.
                  </p>
                </div>
              </div>
              <span className="font-mono text-lg font-bold px-3 py-1 rounded-lg bg-emerald-700 whitespace-nowrap self-start sm:self-center">
                {details.doctorRoom}
              </span>
            </div>
          )}

          {/* Completed Banner when Consultation is Marked Completed */}
          {details.token.status === 'COMPLETED' && (
            <div
              role="status"
              className="rounded-xl bg-blue-50 border border-blue-200 text-blue-950 px-6 py-4 flex items-start gap-3"
            >
              <CheckCircle2 className="w-6 h-6 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <p className="text-base font-bold">
                  Token {details.token.tokenNumber} Consultation Completed
                </p>
                <p className="text-sm text-blue-900 mt-0.5">
                  Your consultation with <strong>{details.token.doctorName}</strong> ({details.doctorRoom}) has been marked completed. Thank you for visiting.
                </p>
              </div>
            </div>
          )}

          {/* Cancelled Banner */}
          {details.token.status === 'CANCELLED' && (
            <div
              role="status"
              className="rounded-xl bg-slate-100 border border-slate-300 text-slate-900 px-6 py-4 flex items-start gap-3"
            >
              <AlertCircle className="w-6 h-6 text-slate-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-base font-bold">
                  Token {details.token.tokenNumber} Cancelled
                </p>
                <p className="text-sm text-slate-700 mt-0.5">
                  This token is no longer active in today’s waiting queue. Please register again or speak with hospital reception if you need a new token.
                </p>
              </div>
            </div>
          )}

          {/* Main Token Tracking Card */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-blue-950 text-white px-6 sm:px-8 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Live Queue Tracker · Updates Automatically Without Refresh</span>
                </div>
                <p className="text-sm text-blue-100">
                  Patient: <span className="font-semibold text-white">{details.token.patientFirstName}</span> · Doctor:{' '}
                  <span className="font-semibold text-white">{details.token.doctorName}</span> · Date:{' '}
                  <span className="font-mono">{details.token.registrationDate}</span>
                </p>
              </div>
              <div className="text-left sm:text-right">
                <p className="text-xs text-blue-200">Token Number</p>
                <p className="text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight text-white">
                  {details.token.tokenNumber}
                </p>
              </div>
            </div>

            {/* Core Queue Position & Waiting Time Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
              <div className="bg-white p-5">
                <p className="text-xs text-slate-500">Queue Position</p>
                <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
                  {queuePositionDisplay}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {details.token.status === 'WAITING'
                    ? `${details.token.patientsAhead} patient${details.token.patientsAhead === 1 ? '' : 's'} ahead`
                    : `Now Serving: ${details.currentlyServingToken || '—'}`}
                </p>
              </div>

              <div className="bg-white p-5">
                <p className="text-xs text-slate-500">Current Queue Status</p>
                <div className="mt-2">
                  <TokenStatusLabel status={details.token.status} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Now Serving:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {details.currentlyServingToken || '—'}
                  </span>
                </p>
              </div>

              <div className="bg-white p-5">
                <p className="text-xs text-slate-500">Estimated Waiting Time</p>
                <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-950">
                  {formatWaitMinutes(details.token.estimatedWaitMinutes, details.token.status)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {details.avgConsultationMinutes} min avg · {details.totalWaitingForDoctor} waiting
                </p>
              </div>

              <div className="bg-white p-5">
                <p className="text-xs text-slate-500">Assigned Room</p>
                <p className="mt-1.5 text-xl font-bold text-slate-900">{details.doctorRoom}</p>
                <p className="mt-1 text-xs text-slate-500 truncate">{details.token.department}</p>
              </div>
            </div>

            {/* Free Push Alerts Subscription Bar (FCM) */}
            {(details.token.status === 'WAITING' || details.token.status === 'SERVING') && (
              <div className="px-6 sm:px-8 py-5 bg-slate-50 border-b border-slate-200 space-y-3 print:hidden">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-blue-700" />
                      <h2 className="text-sm font-bold text-slate-900">
                        Free Browser Push Notifications (Firebase Cloud Messaging)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600">
                      Get alerted at zero cost for 5-minute reminders and immediately when Token{' '}
                      <span className="font-mono font-semibold">{details.token.tokenNumber}</span> is called.
                      {details.subscribedDeviceCount > 0 && (
                        <span className="ml-1.5 font-semibold text-emerald-700">
                          ({details.subscribedDeviceCount} device subscribed)
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={subscribingPush}
                      onClick={handleEnableFcmPush}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      {subscribingPush ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <BellRing className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {details.subscribedDeviceCount > 0 ? 'Re-Subscribe Device (FCM)' : 'Enable Push Alerts (FCM)'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !liveAudioAlerts;
                        setLiveAudioAlerts(next);
                        if (next) playGentleChime();
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                        liveAudioAlerts
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{liveAudioAlerts ? 'Page Chime ON' : 'Enable Page Chime'}</span>
                    </button>
                  </div>
                </div>

                {pushFeedback && (
                  <p
                    className={`text-xs rounded-lg px-3 py-2 border ${
                      pushFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : pushFeedback.type === 'error'
                          ? 'bg-red-50 border-red-200 text-red-900'
                          : 'bg-amber-50 border-amber-200 text-amber-950'
                    }`}
                  >
                    {pushFeedback.message}
                  </p>
                )}

                {fcmConfig?.webConfigured && !chromeDiag.canRequest && chromeDiag.reason && !pushFeedback && (
                  <p className="text-xs text-amber-950 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <strong>Chrome Push Requirement:</strong> {chromeDiag.reason}
                  </p>
                )}

                {fcmConfig && !fcmConfig.webConfigured && !pushFeedback && (
                  <p className="text-xs text-slate-700 bg-slate-100 border border-slate-200 rounded-lg px-3 py-2">
                    <strong>Optional FCM Push (Demo Mode):</strong> Firebase push credentials are not configured yet, so browser push notifications are currently inactive (never faked). Live queue position, waiting time, and "Now Serving" alerts still update automatically on this page.
                  </p>
                )}
              </div>
            )}

            {/* Consultation Details & Notification Status */}
            <div className="p-6 sm:p-8 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-slate-900">Consultation Details</h2>
                  <dl className="space-y-2 text-sm">
                    <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                      <dt className="text-slate-500">Selected Doctor</dt>
                      <dd className="font-semibold text-slate-900 text-right">{details.token.doctorName}</dd>
                    </div>
                    <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                      <dt className="text-slate-500">Department</dt>
                      <dd className="font-medium text-slate-800 text-right">{details.token.department}</dd>
                    </div>
                    <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                      <dt className="text-slate-500">Registration Channel</dt>
                      <dd className="text-right">
                        <RegistrationTypeLabel type={details.token.registrationType} />
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4 py-1.5">
                      <dt className="text-slate-500">Registered At</dt>
                      <dd className="font-mono text-xs text-slate-700">{formatTimeShort(details.token.createdAt)}</dd>
                    </div>
                  </dl>
                </div>

                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-slate-900">Notification Summary</h2>
                  <dl className="space-y-2 text-sm">
                    <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                      <dt className="text-slate-500">Demo SMS Status</dt>
                      <dd>
                        <SmsStatusLabel status={details.confirmationSmsStatus} />
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                      <dt className="text-slate-500">5-Minute Arrival Reminder</dt>
                      <dd className="text-xs font-semibold text-slate-700">
                        {details.reminderSmsSent
                          ? details.confirmationSmsStatus === 'SENT'
                            ? 'Request Accepted'
                            : 'DEMO SENT – NO REAL SMS'
                          : details.token.status === 'WAITING'
                            ? 'Scheduled Automatically'
                            : 'Not Needed'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4 py-1.5">
                      <dt className="text-slate-500">FCM Push Devices</dt>
                      <dd className="font-mono text-xs font-semibold text-slate-800">
                        {details.subscribedDeviceCount > 0
                          ? `${details.subscribedDeviceCount} Subscribed`
                          : 'None Subscribed Yet'}
                      </dd>
                    </div>
                  </dl>
                  {(details.confirmationSmsStatus === 'DEMO_SENT' ||
                    details.confirmationSmsStatus === 'DISABLED_DEMO') && (
                    <p className="text-xs text-indigo-950 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                      <strong>DEMO SENT – NO REAL SMS:</strong> Paid SMS is disabled in Demonstration Mode. Use this live token tracker and free Firebase Cloud Messaging (FCM) push notifications for real-time queue alerts.
                    </p>
                  )}
                  <div className="flex items-start gap-2 text-xs text-slate-500 pt-1">
                    <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      Waiting time is an estimate based on average consultation duration and recalculates automatically whenever a patient is completed or called.
                    </span>
                  </div>
                </div>
              </div>

              {/* Token Push Notification Activity Log */}
              {details.pushNotifications && details.pushNotifications.length > 0 && (
                <div className="pt-5 border-t border-slate-200 space-y-3">
                  <h2 className="text-sm font-bold text-slate-900">
                    Push Notification Log for Token {details.token.tokenNumber}
                  </h2>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                    {details.pushNotifications.map((p) => (
                      <div key={p.id} className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{formatPushEventLabel(p.eventType)}</span>
                            <span className="font-mono text-slate-400">{formatTimeShort(p.createdAt)}</span>
                          </div>
                          <p className="text-slate-700">{p.body}</p>
                          {(p.errorMessage || p.note) && (
                            <p className="text-slate-500">{p.errorMessage || p.note}</p>
                          )}
                        </div>
                        <div className="shrink-0">
                          <PushStatusLabel status={p.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 print:hidden">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Token Slip</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    <span>{copiedLink ? 'Tracking Link Copied' : 'Copy Tracking Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void fetchToken(activeLookup)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('queue')}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Open Live Queue Board
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
