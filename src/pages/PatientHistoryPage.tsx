import { useEffect, useMemo, useState } from 'react';
import { Calendar, Download, History, Loader2, Search } from 'lucide-react';
import { hospitalApi, type AdminDashboardResponse } from '../lib/api';
import {
  RegistrationTypeLabel,
  TokenStatusLabel,
  formatTimeShort,
} from '../components/StatusIndicator';
import type { ArchivedPatientRecord } from '../types/hospital';

interface PatientHistoryPageProps {
  authToken: string;
  data: AdminDashboardResponse | null;
  realtimeVersion: number;
}

function getPreviousDateIso(dateIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return '';
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

export function PatientHistoryPage({
  authToken,
  data,
  realtimeVersion,
}: PatientHistoryPageProps) {
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [doctorFilter, setDoctorFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [serverRecords, setServerRecords] = useState<ArchivedPatientRecord[] | null>(null);
  const [serverDates, setServerDates] = useState<string[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const currentHospitalDate = data?.currentHospitalDate || '';
  const yesterdayDate = useMemo(
    () => (currentHospitalDate ? getPreviousDateIso(currentHospitalDate) : ''),
    [currentHospitalDate],
  );
  const hospitalTimezone = data?.settings.timezone || 'Asia/Kolkata';
  const archives = data?.dailyQueueArchives || [];

  // Query persisted server-side patient history whenever filters or real-time updates change
  useEffect(() => {
    let active = true;
    const loadHistory = async () => {
      setLoadingHistory(true);
      try {
        const res = await hospitalApi.getPatientHistory(authToken, {
          date: dateFilter,
          doctorId: doctorFilter,
          status: statusFilter,
          search,
        });
        if (!active) return;
        setServerRecords(res.records);
        setServerDates(res.availableDates);
      } catch {
        if (!active) return;
        setServerRecords(null);
      } finally {
        if (active) setLoadingHistory(false);
      }
    };
    void loadHistory();
    return () => {
      active = false;
    };
  }, [authToken, dateFilter, doctorFilter, statusFilter, search, realtimeVersion]);

  const fallbackHistory = data?.patientHistory || [];

  const availableDates = useMemo(() => {
    const merged = new Set<string>([
      ...serverDates,
      ...fallbackHistory.map((h) => h.archiveDate),
      ...archives.map((a) => a.date),
    ]);
    if (currentHospitalDate) merged.add(currentHospitalDate);
    return Array.from(merged).filter(Boolean).sort().reverse();
  }, [serverDates, fallbackHistory, archives, currentHospitalDate]);

  const filtered = useMemo(() => {
    if (serverRecords !== null) return serverRecords;
    const q = search.trim().toLowerCase();
    return fallbackHistory
      .filter((h) => (dateFilter === 'ALL' ? true : h.archiveDate === dateFilter))
      .filter((h) => (doctorFilter === 'ALL' ? true : h.doctorId === doctorFilter))
      .filter((h) => (statusFilter === 'ALL' ? true : h.finalStatus === statusFilter))
      .filter((h) => {
        if (!q) return true;
        return (
          h.tokenNumber.toLowerCase().includes(q) ||
          h.patientName.toLowerCase().includes(q) ||
          h.mobileNumber.toLowerCase().includes(q) ||
          h.doctorName.toLowerCase().includes(q) ||
          h.department.toLowerCase().includes(q)
        );
      });
  }, [serverRecords, fallbackHistory, dateFilter, doctorFilter, statusFilter, search]);

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Token',
      'Patient Name',
      'Mobile',
      'Age',
      'Doctor',
      'Department',
      'Type',
      'Final Status',
      'Registered At',
      'Completed / Cancelled At',
    ];
    const rows = filtered.map((r) => [
      r.archiveDate,
      r.tokenNumber,
      `"${r.patientName.replace(/"/g, '""')}"`,
      r.mobileNumber,
      String(r.age),
      `"${r.doctorName.replace(/"/g, '""')}"`,
      `"${r.department.replace(/"/g, '""')}"`,
      r.registrationType,
      r.finalStatus,
      r.registeredAt,
      r.completedAt || r.cancelledAt || r.archivedAt || '',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medqueue-patient-history-${dateFilter === 'ALL' ? currentHospitalDate || 'all' : dateFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-blue-700">Preserved Clinical Archive · {hospitalTimezone}</p>
          <h1 className="text-2xl font-bold text-slate-950 mt-0.5">Patient History &amp; Daily Queue Archives</h1>
          <p className="text-sm text-slate-600 mt-1">
            Completed and cancelled patients move here immediately when finished—and previous days’ queues are preserved permanently across daily resets.
          </p>
        </div>

        <button
          type="button"
          disabled={filtered.length === 0}
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Download className="w-4 h-4" />
          <span>Download CSV</span>
        </button>
      </div>

      {/* Daily Queue Reset Summary Log */}
      {archives.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Daily Queue Reset Logs</h2>
            <span className="text-xs text-slate-500">Click any date to filter patient records below</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Closed At</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                  <th className="py-2.5 px-4 text-right">Completed</th>
                  <th className="py-2.5 px-4 text-right">Cancelled</th>
                  <th className="py-2.5 px-4 text-right">Unattended Archived</th>
                  <th className="py-2.5 px-4">Trigger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {archives.map((arc) => (
                  <tr
                    key={arc.id}
                    onClick={() => setDateFilter(arc.date)}
                    className={`cursor-pointer transition-colors ${
                      dateFilter === arc.date ? 'bg-blue-50/70' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono font-semibold text-blue-700">{arc.date}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{formatTimeShort(arc.closedAt)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{arc.totalRegistered}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">{arc.completedCount}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-700">{arc.cancelledCount}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">{arc.archivedWaitingCount}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {arc.triggeredBy === 'NEW_DAY_ROLLOVER'
                        ? 'Automatic New-Day Rollover (IST)'
                        : arc.triggeredBy === 'AUTOMATIC_SCHEDULE'
                          ? 'Automatic Closing Schedule'
                          : 'Admin Manual Reset'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Archived Patient Records */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Patient History Records ({filtered.length})
              </h2>
              {loadingHistory && <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />}
            </div>

            {/* Quick Hospital Date Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDateFilter('ALL')}
                className={`h-8 px-3 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                  dateFilter === 'ALL'
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                All Dates
              </button>
              {currentHospitalDate && (
                <button
                  type="button"
                  onClick={() => setDateFilter(currentHospitalDate)}
                  className={`h-8 px-3 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                    dateFilter === currentHospitalDate
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Today ({currentHospitalDate})
                </button>
              )}
              {yesterdayDate && (
                <button
                  type="button"
                  onClick={() => setDateFilter(yesterdayDate)}
                  className={`h-8 px-3 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                    dateFilter === yesterdayDate
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Yesterday ({yesterdayDate})
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search token, name, mobile..."
                className="h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs w-52 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="relative flex items-center">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                type="date"
                aria-label="Filter by specific hospital date"
                value={dateFilter === 'ALL' ? '' : dateFilter}
                max={currentHospitalDate || undefined}
                onChange={(e) => setDateFilter(e.target.value || 'ALL')}
                className="h-9 pl-8 pr-2.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Select archived date"
              className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
            >
              <option value="ALL">All Recorded Dates</option>
              {availableDates.map((d) => (
                <option key={d} value={d}>
                  {d === currentHospitalDate ? `${d} (Today)` : d === yesterdayDate ? `${d} (Yesterday)` : d}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by final status"
              className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
            >
              <option value="ALL">All Final Statuses</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="ARCHIVED_UNATTENDED">ARCHIVED_UNATTENDED</option>
            </select>

            <select
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              aria-label="Filter by doctor"
              className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
            >
              <option value="ALL">All Doctors</option>
              {(data?.doctors || []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <History className="w-9 h-9 text-slate-300 mx-auto" />
            <p className="text-base font-semibold text-slate-900">
              {dateFilter !== 'ALL'
                ? `No patient history records found for ${dateFilter}`
                : 'No patient history records match the selected filters'}
            </p>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Whenever an administrator marks a patient as COMPLETED or CANCELLED—or when a hospital day closes—records appear here immediately and remain preserved by date.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Token</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Mobile</th>
                  <th className="py-3 px-4">Doctor</th>
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-4">Updated At</th>
                  <th className="py-3 px-4">Final Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{rec.archiveDate}</td>
                    <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">{rec.tokenNumber}</td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {rec.patientName} <span className="text-xs text-slate-400">({rec.age}y)</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">{rec.mobileNumber}</td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      <div>{rec.doctorName}</div>
                      <div className="text-xs text-slate-400">{rec.department}</div>
                    </td>
                    <td className="py-3 px-4">
                      <RegistrationTypeLabel type={rec.registrationType} />
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatTimeShort(rec.completedAt || rec.cancelledAt || rec.archivedAt)}
                    </td>
                    <td className="py-3 px-4">
                      <TokenStatusLabel status={rec.finalStatus} />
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
