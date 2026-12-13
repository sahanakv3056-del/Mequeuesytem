import { ArrowRight, BellRing, Clock, Cpu, MonitorPlay, ShieldCheck, UserPlus } from 'lucide-react';
import { useState } from 'react';
import type { PublicOverviewResponse } from '../lib/api';
import type { AppPage } from '../components/Layout';
import { formatWaitMinutes } from '../components/StatusIndicator';

const HERO_IMAGE_PATH = '/src/assets/images/hospital_reception_hero_1796918007992.jpg';

interface HomePageProps {
  overview: PublicOverviewResponse | null;
  loading: boolean;
  isAuthenticated: boolean;
  onNavigate: (page: AppPage) => void;
  onSelectDoctorForRegistration: (doctorId: string) => void;
}

export function HomePage({
  overview,
  loading,
  isAuthenticated,
  onNavigate,
  onSelectDoctorForRegistration,
}: HomePageProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const metrics = overview?.metrics ?? {
    doctorsOnDuty: 0,
    serving: 0,
    waiting: 0,
    completed: 0,
  };

  return (
    <div className="space-y-16 pb-10">
      {/* Hero Section */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="text-xs font-semibold text-blue-700 tracking-wide">
                Outpatient Queue Automation · Normal SMS Alerts · ESP32 Room Displays
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-950 leading-[1.12]">
                Smart Hospital Queue &amp; Real-Time Token Management
              </h1>
              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                Register online before arriving or check in at the hospital reception desk. Receive an
                instant token number, live doctor-wise wait estimates, automated SMS reminders, and
                synchronized OPD display updates.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('register')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Register Online for Token</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('queue')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MonitorPlay className="w-4 h-4 text-blue-700" />
                  <span>View Live Queue Board</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs text-slate-500">
                <span>Online &amp; Walk-in Unified Queue</span>
                <span aria-hidden="true">·</span>
                <span>Independent Doctor Queues</span>
                <span aria-hidden="true">·</span>
                <span>5-Minute Arrival SMS Reminder</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-72 sm:h-96 lg:h-full min-h-[320px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                {!imgFailed ? (
                  <img
                    src={HERO_IMAGE_PATH}
                    alt="Modern hospital outpatient reception hall with digital queue board"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-blue-50 to-slate-100 text-blue-900 p-8 text-center">
                    <MonitorPlay className="w-12 h-12 text-blue-700 mb-3" />
                    <p className="font-semibold text-lg">Outpatient Reception &amp; Smart Queue</p>
                    <p className="text-sm text-slate-600 mt-1">Real-time doctor display synchronization</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full-width 4-column Live KPI Strip below the hero split */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden mt-12">
            <div className="bg-white p-5 sm:p-6">
              <p className="text-xs font-medium text-slate-500">Doctors On Duty</p>
              <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900">
                {loading ? '—' : metrics.doctorsOnDuty}
              </p>
              <p className="mt-1 text-xs text-slate-500">Active outpatient departments</p>
            </div>
            <div className="bg-white p-5 sm:p-6">
              <p className="text-xs font-medium text-slate-500">Currently Serving</p>
              <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-blue-700">
                {loading ? '—' : metrics.serving}
              </p>
              <p className="mt-1 text-xs text-slate-500">In consultation rooms now</p>
            </div>
            <div className="bg-white p-5 sm:p-6">
              <p className="text-xs font-medium text-slate-500">Patients Waiting</p>
              <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-amber-700">
                {loading ? '—' : metrics.waiting}
              </p>
              <p className="mt-1 text-xs text-slate-500">Across all doctor queues</p>
            </div>
            <div className="bg-white p-5 sm:p-6">
              <p className="text-xs font-medium text-slate-500">Completed Today</p>
              <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-emerald-700">
                {loading ? '—' : metrics.completed}
              </p>
              <p className="mt-1 text-xs text-slate-500">Consultations finished</p>
            </div>
          </div>
        </div>
      </section>

      {/* Doctor-Wise Live Availability */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-slate-950">Outpatient Doctors &amp; Live Wait Estimates</h2>
            <p className="text-sm text-slate-600 mt-1">
              Each specialist operates an independent queue. Estimated waiting times recalculate in real time.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('queue')}
            className="text-sm font-semibold text-blue-700 hover:text-blue-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>Open Full Waiting-Room Display</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {(overview?.queues || []).map((q) => (
            <div
              key={q.doctor.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-5"
            >
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
                  <span>{q.doctor.department}</span>
                  <span aria-hidden="true">·</span>
                  <span>{q.doctor.roomNumber}</span>
                </div>
                <h3 className="text-base font-bold text-slate-900">{q.doctor.name}</h3>
                <p className="text-xs text-slate-500">{q.doctor.qualification}</p>
              </div>

              <div className="py-3 border-y border-slate-100 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-slate-500">Serving Now</p>
                  <p className="mt-0.5 text-xl font-bold font-mono tabular-nums text-blue-700">
                    {q.currentlyServing ? q.currentlyServing.tokenNumber : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Waiting</p>
                  <p className="mt-0.5 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {q.waitingCount}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Next Est. Wait</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {formatWaitMinutes(q.nextEstimatedWaitMinutes)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectDoctorForRegistration(q.doctor.id)}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                >
                  Book Token with {q.doctor.name.split(' ').slice(0, 2).join(' ')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Core Capabilities & Portals */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-slate-950">Integrated Hospital Workflow</h2>
          <p className="text-sm text-slate-600 mt-1">
            Connected across patient smartphones, hospital reception counters, doctor consoles, SMS gateways, and ESP32 hardware.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <UserPlus className="w-5 h-5 text-blue-700" />
            <h3 className="text-base font-bold text-slate-900">Online &amp; Walk-In Sync</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Online patients and manual hospital reception entries share one atomic token generator with clear ONLINE / HOSPITAL tracking.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <Clock className="w-5 h-5 text-blue-700" />
            <h3 className="text-base font-bold text-slate-900">Live Wait Estimation</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Automatically computes estimated waiting time from patients ahead and each doctor’s configurable consultation duration.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <BellRing className="w-5 h-5 text-blue-700" />
            <h3 className="text-base font-bold text-slate-900">Normal SMS Alerts</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Sends standard mobile SMS confirmation at registration plus an automated 5-minute arrival reminder via Fast2SMS or MSG91.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <Cpu className="w-5 h-5 text-blue-700" />
            <h3 className="text-base font-bold text-slate-900">ESP32 LCD &amp; Buzzer</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              When staff press NEXT CALL, connected ESP32 boards immediately update their 16×2 I2C LCD screens and ring the buzzer.
            </p>
          </div>
        </div>

        {/* Staff / Admin Entry Banner */}
        <div className="bg-blue-950 text-white rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-200">
              <ShieldCheck className="w-4 h-4" />
              <span>Hospital Staff &amp; Administration</span>
            </div>
            <h3 className="text-xl font-bold text-white">Reception Counter &amp; Queue Control Console</h3>
            <p className="text-sm text-blue-100/85">
              Authorized staff can register walk-in patients, call the next token with atomic locking, monitor SMS delivery logs, and manage ESP32 hardware displays.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'reception' : 'login')}
              className="px-4 py-2.5 text-sm font-semibold bg-white text-blue-950 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {isAuthenticated ? 'Open Reception Desk' : 'Staff / Admin Sign In'}
            </button>
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                className="px-4 py-2.5 text-sm font-semibold border border-blue-400/50 text-white hover:bg-blue-900 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Admin Dashboard
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
