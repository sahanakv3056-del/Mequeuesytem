import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BellRing, Calendar, CheckCircle2, Clock, Loader2, Stethoscope, User } from 'lucide-react';
import { hospitalApi, type PublicOverviewResponse } from '../lib/api';
import { getChromePushDiagnostics, subscribeBrowserToFcm } from '../lib/fcmClient';
import { formatWaitMinutes } from '../components/StatusIndicator';
import type { FcmPublicWebConfig, PublicQueueToken, SmsDeliveryStatus } from '../types/hospital';

interface PatientRegistrationPageProps {
  overview: PublicOverviewResponse | null;
  preselectedDoctorId?: string;
  onRegistered: (result: {
    token: PublicQueueToken;
    confirmationSmsStatus: SmsDeliveryStatus;
    confirmationSmsNote: string | null;
  }) => void;
}

export function PatientRegistrationPage({
  overview,
  preselectedDoctorId,
  onRegistered,
}: PatientRegistrationPageProps) {
  const doctors = overview?.doctors || [];
  const queues = overview?.queues || [];

  const departments = useMemo(() => {
    return Array.from(new Set(doctors.map((d) => d.department))).sort();
  }, [doctors]);

  const todayIso = useMemo(() => {
    try {
      const tz = overview?.settings.timezone || 'Asia/Kolkata';
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, [overview?.settings.timezone]);

  const [patientName, setPatientName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [age, setAge] = useState('');
  const [department, setDepartment] = useState('');
  const [doctorId, setDoctorId] = useState(preselectedDoctorId || '');
  const [registrationDate, setRegistrationDate] = useState(todayIso);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fcmConfig, setFcmConfig] = useState<FcmPublicWebConfig | null>(null);
  const [optInPush, setOptInPush] = useState(true);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const pushDiag = useMemo(() => getChromePushDiagnostics(), []);

  useEffect(() => {
    setRegistrationDate(todayIso);
  }, [todayIso]);

  useEffect(() => {
    hospitalApi
      .getFcmPublicConfig()
      .then((cfg) => setFcmConfig(cfg))
      .catch(() => setFcmConfig(null));
  }, []);

  useEffect(() => {
    if (preselectedDoctorId) {
      const found = doctors.find((d) => d.id === preselectedDoctorId);
      if (found) {
        setDoctorId(found.id);
        setDepartment(found.department);
      }
    } else if (!doctorId && doctors.length > 0) {
      setDoctorId(doctors[0].id);
      setDepartment(doctors[0].department);
    }
  }, [preselectedDoctorId, doctors, doctorId]);

  const filteredDoctors = useMemo(() => {
    if (!department) return doctors;
    return doctors.filter((d) => d.department === department);
  }, [doctors, department]);

  const selectedQueueSummary = useMemo(() => {
    return queues.find((q) => q.doctor.id === doctorId) || null;
  }, [queues, doctorId]);

  const handleDepartmentChange = (dept: string) => {
    setDepartment(dept);
    const matching = dept ? doctors.filter((d) => d.department === dept) : doctors;
    if (matching.length > 0 && !matching.some((d) => d.id === doctorId)) {
      setDoctorId(matching[0].id);
    }
  };

  const handleDoctorChange = (id: string) => {
    setDoctorId(id);
    const found = doctors.find((d) => d.id === id);
    if (found) setDepartment(found.department);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = patientName.trim();
    const digits = mobileNumber.replace(/\D/g, '');
    const parsedAge = Number(age);

    if (trimmedName.length < 2) {
      setError('Please enter the patient’s full name (at least 2 characters).');
      return;
    }
    if (digits.length < 10 || digits.length > 15) {
      setError('Please enter a valid 10–15 digit mobile number to receive SMS token updates.');
      return;
    }
    if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      setError('Please enter a valid age between 0 and 120.');
      return;
    }
    if (!doctorId) {
      setError('Please select a doctor.');
      return;
    }

    setSubmitting(true);
    setPushNotice(null);
    try {
      // Optional: if real Firebase Spark Web Push is configured and the patient opted in,
      // request Chrome permission and attach the FCM device token so Registration Confirmation
      // push arrives immediately (never blocks registration if denied or unavailable).
      let fcmToken: string | undefined;
      if (optInPush && fcmConfig?.webConfigured && pushDiag.canRequest) {
        const sub = await subscribeBrowserToFcm(fcmConfig);
        if (sub.ok) {
          fcmToken = sub.fcmToken;
        } else {
          setPushNotice(sub.reason);
        }
      }

      const result = await hospitalApi.registerOnline({
        patientName: trimmedName,
        mobileNumber: mobileNumber.trim(),
        age: parsedAge,
        doctorId,
        department,
        registrationDate,
        fcmToken,
      });
      onRegistered(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register patient. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-2">
        <p className="text-xs font-semibold text-blue-700 tracking-wide">Online Outpatient Registration</p>
        <h1 className="text-3xl font-bold text-slate-950">Register for an Instant Queue Token</h1>
        <p className="text-sm sm:text-base text-slate-600 max-w-2xl">
          Complete the patient details below to receive a unique token number, live estimated waiting time,
          and normal SMS alerts when your turn approaches.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5"
        >
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="reg-name" className="block text-sm font-semibold text-slate-800 mb-1.5">
              Patient Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              maxLength={80}
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="e.g., Rohan Kulkarni"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="reg-mobile" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Mobile Number (for SMS)
              </label>
              <input
                id="reg-mobile"
                type="tel"
                required
                maxLength={16}
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                placeholder="e.g., 9876543210"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="reg-age" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Age (Years)
              </label>
              <input
                id="reg-age"
                type="number"
                required
                min={0}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="e.g., 34"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="reg-dept" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Select Department
              </label>
              <select
                id="reg-dept"
                value={department}
                onChange={(e) => handleDepartmentChange(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              >
                <option value="">All Departments</option>
                {departments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reg-date" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Registration Date
              </label>
              <input
                id="reg-date"
                type="date"
                required
                value={registrationDate}
                onChange={(e) => setRegistrationDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-doctor" className="block text-sm font-semibold text-slate-800 mb-1.5">
              Select Doctor
            </label>
            <select
              id="reg-doctor"
              required
              value={doctorId}
              onChange={(e) => handleDoctorChange(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            >
              {filteredDoctors.length === 0 ? (
                <option value="">No active doctors available</option>
              ) : (
                filteredDoctors.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.name} — {doc.department} ({doc.roomNumber})
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Free Chrome Push Notifications Opt-In */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="flex items-start gap-2.5">
              <BellRing className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="text-xs font-bold text-slate-900">
                  Free Chrome Push Alerts (Firebase Cloud Messaging)
                </p>
                {fcmConfig?.webConfigured ? (
                  pushDiag.canRequest ? (
                    <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={optInPush}
                        onChange={(e) => setOptInPush(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-blue-700"
                      />
                      <span>
                        Enable free Chrome notifications for token confirmation, 5-minute turn reminder, and when my token is called (no medical details included).
                      </span>
                    </label>
                  ) : (
                    <p className="text-xs text-amber-900">
                      {pushDiag.reason || 'Browser push notifications are currently unavailable in this browser context.'}
                    </p>
                  )
                ) : (
                  <p className="text-xs text-slate-600">
                    Running in <strong>DEMO MODE</strong> without Firebase push credentials yet. Live on-page queue tracking and simulated Demo SMS (<span className="font-mono font-semibold">DEMO SENT – NO REAL SMS</span>) work immediately.
                  </p>
                )}
                {pushNotice && (
                  <p className="text-xs text-amber-900">{pushNotice}</p>
                )}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || filteredDoctors.length === 0}
            className="w-full h-12 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating Token...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Register &amp; Generate Token</span>
              </>
            )}
          </button>
        </form>

        {/* Live Selected Doctor Queue Preview */}
        <aside className="lg:col-span-5 space-y-5">
          {selectedQueueSummary ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-blue-700">Selected Doctor Queue</p>
                  <h2 className="text-lg font-bold text-slate-900 mt-1">
                    {selectedQueueSummary.doctor.name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedQueueSummary.doctor.department} · {selectedQueueSummary.doctor.roomNumber} ·{' '}
                    {selectedQueueSummary.doctor.qualification}
                  </p>
                </div>
                <Stethoscope className="w-5 h-5 text-blue-700 shrink-0" />
              </div>

              <div className="grid grid-cols-2 gap-4 py-4 border-y border-slate-100">
                <div>
                  <p className="text-xs text-slate-500">Currently Serving</p>
                  <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-700">
                    {selectedQueueSummary.currentlyServing?.tokenNumber || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Waiting in Queue</p>
                  <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {selectedQueueSummary.waitingCount}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-slate-400" />
                    <span>Avg. Consultation</span>
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {selectedQueueSummary.doctor.avgConsultationMinutes} min / patient
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <User className="w-4 h-4 text-slate-400" />
                    <span>Your Est. Wait Time</span>
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-blue-700">
                    {formatWaitMinutes(selectedQueueSummary.nextEstimatedWaitMinutes)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-slate-400" />
                    <span>Registration Type</span>
                  </span>
                  <span className="font-semibold text-sky-700">ONLINE</span>
                </div>
              </div>

              <p className="text-xs text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
                Note: Estimated waiting time is calculated as (Patients Ahead × Average Consultation Duration)
                and updates automatically as consultations progress. Actual consultation duration may vary.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-500">
              Select a doctor to inspect their live queue and estimated waiting time.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
