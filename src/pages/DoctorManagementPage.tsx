import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Edit3, Plus, Stethoscope, Trash2, X } from 'lucide-react';
import { hospitalApi, type AdminDashboardResponse } from '../lib/api';
import type { Doctor } from '../types/hospital';

interface DoctorManagementPageProps {
  authToken: string;
  data: AdminDashboardResponse | null;
  onRefresh: () => Promise<void>;
}

export function DoctorManagementPage({ authToken, data, onRefresh }: DoctorManagementPageProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState<Doctor | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Add form state
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('');
  const [qualification, setQualification] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [tokenPrefix, setTokenPrefix] = useState('');
  const [avgMinutes, setAvgMinutes] = useState('15');
  const [saving, setSaving] = useState(false);

  const handleAddDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await hospitalApi.createDoctor(authToken, {
        name,
        department,
        qualification,
        roomNumber,
        tokenPrefix,
        avgConsultationMinutes: Number(avgMinutes) || 15,
      });
      setName('');
      setDepartment('');
      setQualification('');
      setRoomNumber('');
      setTokenPrefix('');
      setAvgMinutes('15');
      setShowAddForm(false);
      setFeedback({ type: 'success', message: 'Doctor added with an independent daily queue.' });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to add doctor.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoctor) return;
    setSaving(true);
    setFeedback(null);
    try {
      await hospitalApi.updateDoctor(authToken, editingDoctor.id, {
        name: editingDoctor.name,
        department: editingDoctor.department,
        qualification: editingDoctor.qualification,
        roomNumber: editingDoctor.roomNumber,
        avgConsultationMinutes: editingDoctor.avgConsultationMinutes,
        active: editingDoctor.active,
      });
      setEditingDoctor(null);
      setFeedback({
        type: 'success',
        message: 'Doctor profile updated. All estimated waiting times for this queue have been recalculated.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to update doctor.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (doc: Doctor) => {
    setFeedback(null);
    try {
      await hospitalApi.updateDoctor(authToken, doc.id, { active: !doc.active });
      setFeedback({
        type: 'success',
        message: `${doc.name} is now ${!doc.active ? 'Active' : 'Inactive'}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to change status.' });
    }
  };

  const handleDeleteDoctor = async (doc: Doctor) => {
    setFeedback(null);
    try {
      await hospitalApi.deleteDoctor(authToken, doc.id);
      setFeedback({ type: 'success', message: `Removed ${doc.name}.` });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Cannot remove doctor.' });
    }
  };

  const doctorQueues = data?.doctorQueues || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-blue-700">Specialist &amp; Consultation Settings</p>
          <h1 className="text-2xl font-bold text-slate-950 mt-0.5">Doctor Management</h1>
          <p className="text-sm text-slate-600 mt-1">
            Configure doctors, departments, rooms, and per-doctor average consultation duration for automatic wait estimation.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{showAddForm ? 'Close Form' : 'Add New Doctor'}</span>
        </button>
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

      {showAddForm && (
        <form
          onSubmit={handleAddDoctor}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-bold text-slate-900">Add Outpatient Doctor</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Doctor Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Dr. Siddharth Rao"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <input
                type="text"
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Dermatology"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Qualification</label>
              <input
                type="text"
                value={qualification}
                onChange={(e) => setQualification(e.target.value)}
                placeholder="MBBS, MD"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Room Number</label>
              <input
                type="text"
                required
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                placeholder="OPD 301"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Token Prefix (1–3 letters)</label>
              <input
                type="text"
                required
                maxLength={3}
                value={tokenPrefix}
                onChange={(e) => setTokenPrefix(e.target.value.toUpperCase())}
                placeholder="D"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Avg. Consultation Duration (min)
              </label>
              <input
                type="number"
                required
                min={5}
                max={120}
                value={avgMinutes}
                onChange={(e) => setAvgMinutes(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Doctor'}
            </button>
          </div>
        </form>
      )}

      {editingDoctor && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-blue-50/60 border border-blue-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Edit {editingDoctor.name}</h2>
            <button
              type="button"
              onClick={() => setEditingDoctor(null)}
              className="text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Doctor Name</label>
              <input
                type="text"
                required
                value={editingDoctor.name}
                onChange={(e) => setEditingDoctor({ ...editingDoctor, name: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <input
                type="text"
                required
                value={editingDoctor.department}
                onChange={(e) => setEditingDoctor({ ...editingDoctor, department: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Qualification</label>
              <input
                type="text"
                value={editingDoctor.qualification}
                onChange={(e) => setEditingDoctor({ ...editingDoctor, qualification: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Room</label>
              <input
                type="text"
                required
                value={editingDoctor.roomNumber}
                onChange={(e) => setEditingDoctor({ ...editingDoctor, roomNumber: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Avg. Consultation (min)</label>
              <input
                type="number"
                required
                min={5}
                max={120}
                value={editingDoctor.avgConsultationMinutes}
                onChange={(e) =>
                  setEditingDoctor({ ...editingDoctor, avgConsultationMinutes: Number(e.target.value) || 15 })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingDoctor(null)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-white rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              {saving ? 'Updating...' : 'Save Changes & Recalculate Wait Times'}
            </button>
          </div>
        </form>
      )}

      {/* Doctor Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Doctor &amp; Qualification</th>
                <th className="py-3 px-4">Department · Room</th>
                <th className="py-3 px-4">Code · Token Series</th>
                <th className="py-3 px-4 text-right">Avg. Duration</th>
                <th className="py-3 px-4">Currently Serving</th>
                <th className="py-3 px-4 text-right">Waiting / Done</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {doctorQueues.map((q) => (
                <tr key={q.doctor.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-900">{q.doctor.name}</div>
                    <div className="text-xs text-slate-500">{q.doctor.qualification}</div>
                  </td>
                  <td className="py-3.5 px-4 text-slate-700">
                    <div>{q.doctor.department}</div>
                    <div className="text-xs text-slate-500 font-mono">{q.doctor.roomNumber}</div>
                  </td>
                  <td className="py-3.5 px-4 font-mono font-bold text-slate-900">{q.doctor.tokenPrefix} · 001+</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                    {q.doctor.avgConsultationMinutes} min
                  </td>
                  <td className="py-3.5 px-4 font-mono font-bold tabular-nums text-blue-700">
                    {q.currentlyServing ? q.currentlyServing.tokenNumber : '—'}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                    {q.waitingCount} waiting · {q.completedCount} done
                  </td>
                  <td className="py-3.5 px-4">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(q.doctor)}
                      className={`text-xs font-semibold cursor-pointer ${
                        q.doctor.active ? 'text-emerald-700 hover:underline' : 'text-slate-400 hover:underline'
                      }`}
                    >
                      {q.doctor.active ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingDoctor(q.doctor)}
                        className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-md cursor-pointer"
                        title="Edit doctor"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDoctor(q.doctor)}
                        className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                        title="Remove doctor"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {doctorQueues.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    <Stethoscope className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    No doctors configured yet. Click “Add New Doctor” to create your first outpatient queue.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
