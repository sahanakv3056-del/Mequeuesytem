import { useMemo, useState } from 'react';
import { Clock, MonitorPlay, UserPlus } from 'lucide-react';
import type { PublicOverviewResponse } from '../lib/api';
import { TokenStatusLabel, formatWaitMinutes } from '../components/StatusIndicator';
import type { AppPage } from '../components/Layout';

interface LiveQueuePageProps {
  overview: PublicOverviewResponse | null;
  sseConnected: boolean;
  onNavigate: (page: AppPage) => void;
  onTrackToken: (tokenNumber: string) => void;
}

export function LiveQueuePage({
  overview,
  sseConnected,
  onNavigate,
  onTrackToken,
}: LiveQueuePageProps) {
  const [selectedDept, setSelectedDept] = useState<string>('ALL');

  const queues = overview?.queues || [];
  const departments = useMemo(() => {
    return ['ALL', ...Array.from(new Set(queues.map((q) => q.doctor.department))).sort()];
  }, [queues]);

  const filteredQueues = useMemo(() => {
    if (selectedDept === 'ALL') return queues;
    return queues.filter((q) => q.doctor.department === selectedDept);
  }, [queues, selectedDept]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-blue-700">
            <span
              className={`w-2 h-2 rounded-full ${sseConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
              aria-hidden="true"
            />
            <span>{sseConnected ? 'Live Synchronized Waiting-Room Board' : 'Reconnecting to Queue Stream'}</span>
            {overview?.currentHospitalDate && (
              <span className="font-mono text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                {overview.currentHospitalDate} · {overview.settings.timezone || 'Asia/Kolkata'}
              </span>
            )}
          </div>
          <h1 className="text-3xl font-bold text-slate-950">Live Patient Queue Display</h1>
          <p className="text-sm text-slate-600">
            Showing active waiting and currently serving tokens for today’s hospital date only. Estimated waiting times update automatically in real time.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('register')}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>Get New Token</span>
        </button>
      </div>

      {/* Department Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-lg w-fit">
        {departments.map((dept) => (
          <button
            key={dept}
            type="button"
            onClick={() => setSelectedDept(dept)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              selectedDept === dept
                ? 'bg-white text-blue-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {dept === 'ALL' ? 'All Departments' : dept}
          </button>
        ))}
      </div>

      {/* Doctor Queue Boards */}
      {filteredQueues.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
          <MonitorPlay className="w-9 h-9 text-slate-400 mx-auto" />
          <p className="text-base font-semibold text-slate-800">No active doctor queues in this department</p>
          <p className="text-sm text-slate-500">Select another department or check back during outpatient hours.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredQueues.map((q) => (
            <section
              key={q.doctor.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
            >
              {/* Doctor Header + Large Serving Token */}
              <div className="p-6 bg-slate-950 text-white flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-blue-300">
                    {q.doctor.department} · {q.doctor.roomNumber}
                  </p>
                  <h2 className="text-lg font-bold text-white truncate mt-0.5">{q.doctor.name}</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Avg. {q.doctor.avgConsultationMinutes} min / consultation · {q.waitingCount} waiting
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-xs font-medium text-blue-300">Now Serving</p>
                  <p className="text-4xl font-bold font-mono tabular-nums tracking-tight text-white mt-0.5">
                    {q.currentlyServing ? q.currentlyServing.tokenNumber : '—'}
                  </p>
                </div>
              </div>

              {/* Upcoming Tokens Table */}
              <div className="p-5 flex-1">
                {q.upcomingTokens.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500">
                    No patients currently waiting in {q.doctor.name}’s queue.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                          <th className="py-2 pr-3">Token</th>
                          <th className="py-2 px-3">Patient</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 pl-3 text-right">Est. Wait</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {q.upcomingTokens.map((tok) => (
                          <tr
                            key={tok.id}
                            onClick={() => onTrackToken(tok.tokenNumber)}
                            className="hover:bg-blue-50/50 transition-colors cursor-pointer"
                          >
                            <td className="py-3 pr-3 font-mono font-bold tabular-nums text-slate-900">
                              {tok.tokenNumber}
                            </td>
                            <td className="py-3 px-3 text-slate-700">{tok.patientFirstName}</td>
                            <td className="py-3 px-3">
                              <TokenStatusLabel status={tok.status} />
                            </td>
                            <td className="py-3 pl-3 text-right font-mono text-xs tabular-nums text-slate-700">
                              {formatWaitMinutes(tok.estimatedWaitMinutes, tok.status)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>Wait times are estimates and may vary</span>
                </span>
                <span className="font-mono tabular-nums">Completed: {q.completedCount}</span>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
