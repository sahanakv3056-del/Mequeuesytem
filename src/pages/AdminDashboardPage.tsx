import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  FlaskConical,
  Loader2,
  MessageSquareText,
  PhoneCall,
  Search,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { hospitalApi, type AdminDashboardResponse } from '../lib/api';
import {
  PushStatusLabel,
  RegistrationTypeLabel,
  SmsStatusLabel,
  TokenStatusLabel,
  formatTimeShort,
  formatWaitMinutes,
} from '../components/StatusIndicator';
import type { AppPage } from '../components/Layout';
import type { TokenStatus } from '../types/hospital';

interface AdminDashboardPageProps {
  authToken: string;
  data: AdminDashboardResponse | null;
  onRefresh: () => Promise<void>;
  onNavigate: (page: AppPage) => void;
}

export function AdminDashboardPage({
  authToken,
  data,
  onRefresh,
  onNavigate,
}: AdminDashboardPageProps) {
  const activeDoctors = useMemo(() => (data?.doctors || []).filter((d) => d.active), [data?.doctors]);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('');
  const [filterDoctor, setFilterDoctor] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (!selectedDoctorId && activeDoctors.length > 0) {
      setSelectedDoctorId(activeDoctors[0].id);
    }
  }, [activeDoctors, selectedDoctorId]);

  const selectedDoctorQueue = useMemo(() => {
    return (data?.doctorQueues || []).find((q) => q.doctor.id === selectedDoctorId) || null;
  }, [data?.doctorQueues, selectedDoctorId]);

  const selectedServingFullToken = useMemo(() => {
    if (!selectedDoctorQueue?.currentlyServing) return null;
    return (data?.tokens || []).find((t) => t.id === selectedDoctorQueue.currentlyServing?.id) || null;
  }, [data?.tokens, selectedDoctorQueue]);

  const currentHospitalDate = data?.currentHospitalDate || '';
  const hospitalTimezone = data?.settings.timezone || 'Asia/Kolkata';

  const activeTodayTokens = useMemo(() => {
    const tokens = data?.tokens || [];
    return tokens.filter(
      (t) =>
        (t.status === 'WAITING' || t.status === 'SERVING') &&
        (!currentHospitalDate || t.registrationDate === currentHospitalDate),
    );
  }, [data?.tokens, currentHospitalDate]);

  const filteredTokens = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeTodayTokens
      .filter((t) => (filterDoctor === 'ALL' ? true : t.doctorId === filterDoctor))
      .filter((t) => (filterStatus === 'ALL' ? true : t.status === (filterStatus as TokenStatus)))
      .filter((t) => (filterType === 'ALL' ? true : t.registrationType === filterType))
      .filter((t) => {
        if (!q) return true;
        return (
          t.tokenNumber.toLowerCase().includes(q) ||
          t.patientName.toLowerCase().includes(q) ||
          t.mobileNumber.toLowerCase().includes(q) ||
          t.doctorName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const order: Record<TokenStatus, number> = { SERVING: 0, WAITING: 1, COMPLETED: 2, CANCELLED: 3 };
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return a.tokenSeq - b.tokenSeq;
      });
  }, [activeTodayTokens, filterDoctor, filterStatus, filterType, searchQuery]);

  const handleNextCall = async () => {
    if (!selectedDoctorId) return;
    setBusyAction('next-call');
    setFeedback(null);
    try {
      const res = await hospitalApi.nextCall(authToken, selectedDoctorId);
      if (res.calledToken) {
        setFeedback({
          type: 'success',
          message: `Called ${res.calledToken.tokenNumber} (${res.calledToken.patientName}). ESP32 display & buzzer sequence #${res.buzzerSequence} updated.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.message || 'No waiting patients in this doctor’s queue.',
        });
      }
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to call next patient.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteToken = async (tokenId: string, tokenNumber: string) => {
    setBusyAction(`complete-${tokenId}`);
    setFeedback(null);
    try {
      await hospitalApi.completeToken(authToken, tokenId);
      setFeedback({
        type: 'success',
        message: `Token ${tokenNumber} marked COMPLETED, removed from the live queue, and moved to Patient History. Waiting times recalculated.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to mark completed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelToken = async (tokenId: string, tokenNumber: string) => {
    setBusyAction(`cancel-${tokenId}`);
    setFeedback(null);
    try {
      await hospitalApi.cancelToken(authToken, tokenId);
      setFeedback({
        type: 'success',
        message: `Token ${tokenNumber} marked CANCELLED, removed from the live queue, and archived in Patient History. Waiting times recalculated.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to cancel token.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadDemo = async () => {
    setBusyAction('load-demo');
    setFeedback(null);
    try {
      const res = await hospitalApi.loadDemoData(authToken);
      setFeedback({
        type: 'success',
        message: `Loaded ${res.createdTokens} demonstration tokens across doctor queues. You can clear demo records anytime from System Settings.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to load demo data.' });
    } finally {
      setBusyAction(null);
    }
  };

  const metrics = data?.metrics ?? {
    totalRegistered: 0,
    waiting: 0,
    serving: 0,
    completed: 0,
    cancelled: 0,
    onlineCount: 0,
    hospitalCount: 0,
  };

  return (
    <div className="space-y-8">
      {/* 5 Core KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Registered</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-950">
            {metrics.totalRegistered}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.onlineCount} online · {metrics.hospitalCount} hospital
          </p>
        </div>
        <div className="bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Waiting</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-600">{metrics.waiting}</p>
          <p className="mt-1 text-xs text-slate-500">In doctor queues</p>
        </div>
        <div className="bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Currently Serving</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">{metrics.serving}</p>
          <p className="mt-1 text-xs text-slate-500">Active consultations</p>
        </div>
        <div className="bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Completed</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {metrics.completed}
          </p>
          <p className="mt-1 text-xs text-slate-500">Finished today</p>
        </div>
        <div className="bg-white p-5 col-span-2 sm:col-span-1">
          <p className="text-xs font-medium text-slate-500">Cancelled</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-600">{metrics.cancelled}</p>
          <p className="mt-1 text-xs text-slate-500">Cancelled tokens</p>
        </div>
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

      {/* Prominent NEXT CALL Control Desk */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <p className="text-xs font-semibold text-blue-700">Atomic Queue Controller &amp; ESP32 Dispatch</p>
            <h2 className="text-xl font-bold text-slate-950 mt-0.5">Doctor Queue Action Desk</h2>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <label htmlFor="active-doctor-select" className="sr-only">
              Select Doctor Queue
            </label>
            <select
              id="active-doctor-select"
              value={selectedDoctorId}
              onChange={(e) => setSelectedDoctorId(e.target.value)}
              className="h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 min-w-[260px]"
            >
              {activeDoctors.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name} — {doc.department} ({doc.roomNumber})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Current Serving Display */}
          <div className="lg:col-span-5 bg-slate-950 text-white rounded-xl p-6 flex items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-medium text-blue-300">Currently Serving Token</p>
              <p className="text-4xl font-bold font-mono tabular-nums tracking-tight text-white">
                {selectedServingFullToken ? selectedServingFullToken.tokenNumber : '---'}
              </p>
              <p className="text-sm text-slate-300 truncate">
                {selectedServingFullToken
                  ? `${selectedServingFullToken.patientName} · Age ${selectedServingFullToken.age}`
                  : 'No active consultation'}
              </p>
            </div>
            <div className="text-right shrink-0 space-y-1">
              <p className="text-xs text-slate-400">Waiting Next</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-400">
                {selectedDoctorQueue?.waitingCount ?? 0}
              </p>
              <p className="text-xs text-slate-400 font-mono">
                {selectedDoctorQueue?.upcomingTokens[0]?.tokenNumber || 'None'}
              </p>
            </div>
          </div>

          {/* Primary Action Buttons */}
          <div className="lg:col-span-7 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
            <button
              type="button"
              disabled={busyAction !== null || !selectedDoctorId || (selectedDoctorQueue?.waitingCount ?? 0) === 0}
              onClick={handleNextCall}
              className="flex-1 min-w-[210px] h-14 px-6 inline-flex items-center justify-center gap-2.5 text-base font-bold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
            >
              {busyAction === 'next-call' ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <BellRing className="w-5 h-5" />
              )}
              <span>NEXT CALL</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null || !selectedServingFullToken}
              onClick={() =>
                selectedServingFullToken &&
                handleCompleteToken(selectedServingFullToken.id, selectedServingFullToken.tokenNumber)
              }
              className="h-14 px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>MARK AS COMPLETED</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null || !selectedServingFullToken}
              onClick={() =>
                selectedServingFullToken &&
                handleCancelToken(selectedServingFullToken.id, selectedServingFullToken.tokenNumber)
              }
              className="h-14 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-45 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <XCircle className="w-4 h-4" />
              <span>Cancel Serving</span>
            </button>
          </div>
        </div>
      </section>

      {/* Doctor-Wise Queue Summary Grid */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">Doctor-Wise Queue Overview</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {(data?.doctorQueues || [])
            .filter((q) => q.doctor.active)
            .map((q) => {
              const isSelected = q.doctor.id === selectedDoctorId;
              return (
                <button
                  key={q.doctor.id}
                  type="button"
                  onClick={() => setSelectedDoctorId(q.doctor.id)}
                  className={`text-left bg-white border rounded-xl p-4 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-600 ring-1 ring-blue-600'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="truncate">{q.doctor.department}</span>
                    <span className="font-mono shrink-0">{q.doctor.roomNumber}</span>
                  </div>
                  <p className="font-bold text-sm text-slate-900 mt-1 truncate">{q.doctor.name}</p>
                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span>
                      Serving:{' '}
                      <strong className="font-mono text-blue-700">
                        {q.currentlyServing?.tokenNumber || '—'}
                      </strong>
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      Wait: <strong>{q.waitingCount}</strong> · {q.doctor.avgConsultationMinutes}m
                    </span>
                  </div>
                </button>
              );
            })}
        </div>
      </section>

      {/* Live Patient Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">Live Patient Queue Table</h2>
              {currentHospitalDate && (
                <span className="font-mono text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                  {currentHospitalDate} · {hospitalTimezone}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Showing today’s active WAITING and SERVING patients only. Completed and cancelled tokens move automatically to{' '}
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Patient History
              </button>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search token, name, mobile..."
                className="h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900 w-52 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              value={filterDoctor}
              onChange={(e) => setFilterDoctor(e.target.value)}
              aria-label="Filter by doctor"
              className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-800 bg-white"
            >
              <option value="ALL">All Doctors</option>
              {(data?.doctors || []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              aria-label="Filter by status"
              className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-800 bg-white"
            >
              <option value="ALL">All Active (Serving &amp; Waiting)</option>
              <option value="SERVING">SERVING</option>
              <option value="WAITING">WAITING</option>
            </select>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              aria-label="Filter by registration type"
              className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-800 bg-white"
            >
              <option value="ALL">All Types</option>
              <option value="ONLINE">ONLINE</option>
              <option value="HOSPITAL">HOSPITAL</option>
            </select>
          </div>
        </div>

        {filteredTokens.length === 0 ? (
          <div className="p-12 text-center space-y-4">
            <PhoneCall className="w-9 h-9 text-slate-300 mx-auto" />
            <div className="space-y-1">
              <p className="text-base font-semibold text-slate-900">
                {activeTodayTokens.length === 0
                  ? metrics.completed > 0 || metrics.cancelled > 0
                    ? 'All patients in today’s live queue have been completed or cancelled'
                    : 'No active patients in today’s live queue yet'
                  : 'No active patients match the selected filters'}
              </p>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                {activeTodayTokens.length === 0
                  ? metrics.completed > 0 || metrics.cancelled > 0
                    ? `Today’s ${metrics.completed} completed and ${metrics.cancelled} cancelled records are preserved in Patient History.`
                    : 'Register a walk-in patient, use online registration, or load sample demonstration data to test workflows.'
                  : 'Try clearing the search bar or switching the doctor/status filter.'}
              </p>
            </div>
            {activeTodayTokens.length === 0 && (
              <div className="flex flex-wrap justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('reception')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Register Walk-In Patient</span>
                </button>
                {(metrics.completed > 0 || metrics.cancelled > 0) && (
                  <button
                    type="button"
                    onClick={() => onNavigate('history')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    <span>View Patient History</span>
                  </button>
                )}
                {metrics.totalRegistered === 0 && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleLoadDemo}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    {busyAction === 'load-demo' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FlaskConical className="w-4 h-4 text-blue-700" />
                    )}
                    <span>Load Sample Demonstration Data</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Token</th>
                  <th className="py-3 px-4">Patient Name</th>
                  <th className="py-3 px-4">Mobile Number</th>
                  <th className="py-3 px-3 text-right">Age</th>
                  <th className="py-3 px-4">Doctor Name</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Est. Wait Time</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTokens.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold tabular-nums text-slate-950 whitespace-nowrap">
                      {t.tokenNumber}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {t.patientName}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {t.mobileNumber}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {t.age}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      <div>{t.doctorName}</div>
                      <div className="text-xs text-slate-400">{t.department}</div>
                    </td>
                    <td className="py-3 px-4">
                      <RegistrationTypeLabel type={t.registrationType} />
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {formatWaitMinutes(t.estimatedWaitMinutes, t.status)}
                    </td>
                    <td className="py-3 px-4">
                      <TokenStatusLabel status={t.status} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {t.status === 'SERVING' && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => handleCompleteToken(t.id, t.tokenNumber)}
                            className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                          >
                            Complete
                          </button>
                        )}
                        {(t.status === 'WAITING' || t.status === 'SERVING') && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => handleCancelToken(t.id, t.tokenNumber)}
                            className="px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                        {t.status === 'COMPLETED' || t.status === 'CANCELLED' ? (
                          <span className="text-xs text-slate-400">—</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Notifications Overview (Free FCM Push + Demo SMS) on Admin Dashboard */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-bold text-slate-900">
                Notification Activity — FCM Push ({(data?.pushNotifications || []).length}) &amp; Demo SMS ({(data?.notifications || []).length})
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Tracks Registration Confirmation, 5-Minute Reminder, and Token Called alerts in real time. Paid SMS is disabled.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-mono text-slate-600">
              FCM:{' '}
              <strong className={data?.fcmConfig?.fullyConfigured ? 'text-emerald-700' : 'text-amber-700'}>
                {data?.fcmConfig?.fullyConfigured ? 'READY' : 'SETUP NEEDED'}
              </strong>
              {' · '}SMS: <strong className="uppercase text-slate-900">{data?.smsConfig?.provider || 'mock'}</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('sms')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <span>FCM Setup &amp; Full Notification Log</span>
            </button>
          </div>
        </div>

        <div className="px-5 py-3 bg-indigo-50 border-b border-indigo-200 text-xs text-indigo-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2">
            <FlaskConical className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
            <span>
              <strong>DEMO SENT – NO REAL SMS:</strong> Paid SMS stays in mock mode. Free{' '}
              <strong>Firebase Cloud Messaging (FCM)</strong> push alerts cover registration, reminders, and token calls on Firebase Spark Plan ($0, no billing required).
            </span>
          </div>
          <span className="font-mono text-[11px] text-indigo-900 whitespace-nowrap">
            Subscribed Tokens: {data?.fcmSubscribedTokenCount || 0}
          </span>
        </div>

        {/* Recent FCM Push Alerts */}
        {(data?.pushNotifications || []).length > 0 && (
          <div className="border-b border-slate-200">
            <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">Recent Firebase Cloud Messaging (FCM) Push Events</span>
              <span className="text-slate-500">Never marked delivered until device confirms receipt</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-white border-b border-slate-100 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4">Token &amp; Patient</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">FCM Status</th>
                    <th className="py-2.5 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.pushNotifications || []).slice(0, 6).map((p) => (
                    <tr key={p.id} className="align-top hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {formatTimeShort(p.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-mono font-bold text-slate-950 mr-2">{p.tokenNumber}</span>
                        <span className="text-slate-800 font-medium">{p.patientName}</span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {p.eventType === 'TOKEN_CALLED'
                          ? 'Token Called'
                          : p.eventType === 'FIVE_MINUTE_REMINDER'
                            ? '5-Min Reminder'
                            : 'Registration'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <PushStatusLabel status={p.status} />
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-md">
                        {p.errorMessage || p.note || p.title}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Recent Demo SMS Logs */}
        {(data?.notifications || []).length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <MessageSquareText className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">No notifications recorded yet</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Register a patient online or at Hospital Reception, or click NEXT CALL to log FCM push and simulated demo SMS events here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Token &amp; Patient</th>
                  <th className="py-3 px-4">Mobile</th>
                  <th className="py-3 px-4">Event</th>
                  <th className="py-3 px-4">Ref ID</th>
                  <th className="py-3 px-4">Demo SMS Status</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.notifications || []).slice(0, 8).map((n) => (
                  <tr key={n.id} className="align-top hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {formatTimeShort(n.createdAt)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono font-bold text-slate-950 mr-2">{n.tokenNumber}</span>
                      <span className="text-slate-800 font-medium">{n.patientName}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {n.mobileNumber}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {n.type === 'TOKEN_CALLED'
                        ? 'Token Called'
                        : n.type === 'FIVE_MINUTE_REMINDER'
                          ? '5-Min Reminder'
                          : 'Registration'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {n.requestId || '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <SmsStatusLabel status={n.status} />
                    </td>
                    <td className="py-3 px-4 text-xs max-w-sm">
                      {n.status === 'SENT' ? (
                        <span className="text-emerald-800">
                          Accepted by {n.provider.toUpperCase()} (handset delivery pending carrier/DLT).
                        </span>
                      ) : n.status === 'DEMO_SENT' || n.status === 'DISABLED_DEMO' ? (
                        <span className="text-indigo-800 font-medium">
                          DEMO SENT – NO REAL SMS
                        </span>
                      ) : (
                        <span className={n.status === 'FAILED' ? 'text-red-700' : 'text-amber-800'}>
                          {n.errorMessage || n.gatewayResponse || 'Not sent'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
