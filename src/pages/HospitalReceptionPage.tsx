import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Loader2, Printer, UserPlus } from 'lucide-react';
import { ApiError, hospitalApi, type AdminDashboardResponse } from '../lib/api';
import {
  RegistrationTypeLabel,
  SmsStatusLabel,
  formatWaitMinutes,
} from '../components/StatusIndicator';
import type { PatientToken, SmsNotificationRecord } from '../types/hospital';

interface HospitalReceptionPageProps {
  authToken: string;
  data: AdminDashboardResponse | null;
  onRefresh: () => Promise<void>;
}

export function HospitalReceptionPage({ authToken, data, onRefresh }: HospitalReceptionPageProps) {
  const activeDoctors = useMemo(() => (data?.doctors || []).filter((d) => d.active), [data?.doctors]);
  const departments = useMemo(() => Array.from(new Set(activeDoctors.map((d) => d.department))).sort(), [activeDoctors]);

  const [patientName, setPatientName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [age, setAge] = useState('');
  const [department, setDepartment] = useState('');
  const [doctorId, setDoctorId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastIssued, setLastIssued] = useState<{ token: PatientToken; smsRecord: SmsNotificationRecord } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!doctorId && activeDoctors.length > 0) {
      setDoctorId(activeDoctors[0].id);
      setDepartment(activeDoctors[0].department);
    }
  }, [activeDoctors, doctorId]);

  const filteredDoctors = useMemo(() => {
    if (!department) return activeDoctors;
    return activeDoctors.filter((d) => d.department === department);
  }, [activeDoctors, department]);

  const handleDepartmentChange = (dept: string) => {
    setDepartment(dept);
    const matches = dept ? activeDoctors.filter((d) => d.department === dept) : activeDoctors;
    if (matches.length > 0 && !matches.some((d) => d.id === doctorId)) {
      setDoctorId(matches[0].id);
    }
  };

  const handleDoctorChange = (id: string) => {
    setDoctorId(id);
    const found = activeDoctors.find((d) => d.id === id);
    if (found) setDepartment(found.department);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedAge = Number(age);
    if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      setError('Enter a valid patient age between 0 and 120.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await hospitalApi.registerHospital(authToken, {
        patientName: patientName.trim(),
        mobileNumber: mobileNumber.trim(),
        age: parsedAge,
        doctorId,
        department,
      });
      setLastIssued(res);
      setPatientName('');
      setMobileNumber('');
      setAge('');
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to register walk-in patient.');
    } finally {
      setSubmitting(false);
    }
  };

  const recentHospitalTokens = useMemo(() => {
    return (data?.tokens || [])
      .filter((t) => t.registrationType === 'HOSPITAL')
      .slice()
      .reverse()
      .slice(0, 8);
  }, [data?.tokens]);

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold text-blue-700">Hospital Front Desk</p>
        <h1 className="text-2xl font-bold text-slate-950 mt-0.5">Manual Walk-In Patient Registration</h1>
        <p className="text-sm text-slate-600 mt-1">
          Register walk-in patients directly into the shared real-time queue. Entries are tagged as{' '}
          <strong className="text-indigo-700">HOSPITAL</strong> and synchronized with online tokens without duplicate numbers.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          {!data && (
            <div className="flex items-center gap-2.5 p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900">
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-blue-700" />
              <span>Loading hospital doctors and live queue state...</span>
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

          <div>
            <label htmlFor="rec-name" className="block text-sm font-semibold text-slate-800 mb-1.5">
              Patient Full Name
            </label>
            <input
              id="rec-name"
              type="text"
              required
              maxLength={80}
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="Enter patient name"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rec-mobile" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Mobile Number
              </label>
              <input
                id="rec-mobile"
                type="tel"
                required
                maxLength={16}
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="rec-age" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Age
              </label>
              <input
                id="rec-age"
                type="number"
                required
                min={0}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="Age in years"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rec-dept" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Department
              </label>
              <select
                id="rec-dept"
                value={department}
                onChange={(e) => handleDepartmentChange(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rec-doctor" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Assign Doctor
              </label>
              <select
                id="rec-doctor"
                required
                value={doctorId}
                onChange={(e) => handleDoctorChange(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {filteredDoctors.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.name} ({doc.roomNumber})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || filteredDoctors.length === 0}
            className="w-full h-12 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
            <span>{submitting ? 'Issuing Token...' : 'Register Walk-In & Generate Token'}</span>
          </button>
        </form>

        {/* Issued Token Receipt */}
        <aside className="lg:col-span-5 space-y-5">
          {lastIssued ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-blue-950 text-white p-5 flex items-center justify-between gap-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs text-emerald-300 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Walk-In Token Issued</span>
                  </div>
                  <p className="text-base font-bold mt-1">{lastIssued.token.patientName}</p>
                  <p className="text-xs text-blue-200 font-mono">{lastIssued.token.mobileNumber}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-blue-200">Token</p>
                  <p className="text-3xl font-bold font-mono tabular-nums">{lastIssued.token.tokenNumber}</p>
                </div>
              </div>
              <div className="p-5 space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500">Registration Date</span>
                  <span className="font-mono font-semibold text-slate-900">{lastIssued.token.registrationDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Doctor</span>
                  <span className="font-semibold text-slate-900">{lastIssued.token.doctorName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Registration Type</span>
                  <RegistrationTypeLabel type={lastIssued.token.registrationType} />
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Patients Ahead</span>
                  <span className="font-mono font-semibold tabular-nums">{lastIssued.token.patientsAhead}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Est. Wait Time</span>
                  <span className="font-mono font-semibold text-blue-700">
                    {formatWaitMinutes(lastIssued.token.estimatedWaitMinutes)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Confirmation SMS</span>
                  <SmsStatusLabel status={lastIssued.smsRecord.status} />
                </div>
                {lastIssued.smsRecord.requestId && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">SMS Request ID</span>
                    <span className="font-mono text-xs text-slate-700">{lastIssued.smsRecord.requestId}</span>
                  </div>
                )}
                {lastIssued.smsRecord.status === 'SENT' ? (
                  <p className="text-xs rounded-lg px-2.5 py-1.5 border text-emerald-900 bg-emerald-50 border-emerald-200">
                    Request accepted by {lastIssued.smsRecord.provider.toUpperCase()}. Handset delivery depends on telecom carrier and DLT routing.
                  </p>
                ) : lastIssued.smsRecord.status === 'DEMO_SENT' || lastIssued.smsRecord.status === 'DISABLED_DEMO' ? (
                  <p className="text-xs rounded-lg px-2.5 py-1.5 border text-indigo-950 bg-indigo-50 border-indigo-200">
                    <strong>DEMO SENT – NO REAL SMS:</strong> Paid SMS is disabled. Share the live tracking link below so the patient can view live queue position and enable free FCM push alerts.
                  </p>
                ) : (
                  <div
                    className={`text-xs rounded-lg px-2.5 py-1.5 border space-y-1 ${
                      lastIssued.smsRecord.status === 'FAILED'
                        ? 'text-red-900 bg-red-50 border-red-200'
                        : lastIssued.smsRecord.status === 'UNCONFIGURED'
                          ? 'text-amber-950 bg-amber-50 border-amber-200'
                          : 'text-slate-700 bg-slate-100 border-slate-200'
                    }`}
                  >
                    <p>
                      {lastIssued.smsRecord.errorMessage ||
                        'Real SMS was not sent (SMS dispatch paused or DLT configuration incomplete).'}
                    </p>
                    {lastIssued.smsRecord.missingConfigFields && lastIssued.smsRecord.missingConfigFields.length > 0 && (
                      <p className="font-mono text-[11px]">
                        Missing: {lastIssued.smsRecord.missingConfigFields.join(', ')}
                      </p>
                    )}
                  </div>
                )}
                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="w-full py-2 px-3 inline-flex items-center justify-center gap-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Token Slip</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const url = `${window.location.origin}/?token=${encodeURIComponent(lastIssued.token.tokenNumber)}`;
                      try {
                        await navigator.clipboard.writeText(url);
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2500);
                      } catch {
                        // ignore clipboard failure
                      }
                    }}
                    className="w-full py-2 px-3 inline-flex items-center justify-center gap-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedLink ? 'Link Copied' : 'Copy Tracker Link'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600 space-y-2">
              <p className="font-semibold text-slate-900">Ready for Reception Entry</p>
              <p>
                After submitting the form, the generated token number, waiting estimate, and confirmation SMS status appear here immediately for printing.
              </p>
            </div>
          )}

          {/* Recent Hospital Walk-Ins */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Recent Walk-In Registrations Today</h2>
            {recentHospitalTokens.length === 0 ? (
              <p className="text-xs text-slate-500">No hospital desk registrations recorded yet today.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentHospitalTokens.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between text-xs gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-slate-900 mr-2">{t.tokenNumber}</span>
                      <span className="text-slate-700 truncate">{t.patientName}</span>
                    </div>
                    <span className="text-slate-500 shrink-0">{t.doctorName.split(' ').slice(0, 2).join(' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
