import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  Copy,
  Cpu,
  Download,
  Radio,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { hospitalApi, type AdminDashboardResponse } from '../lib/api';
import { ESP32_CIRCUIT_WIRING, generateEsp32ArduinoCode } from '../data/esp32Firmware';
import { formatTimeShort } from '../components/StatusIndicator';

const HARDWARE_IMAGE_PATH = '/src/assets/images/esp32_hardware_bench_1796918010527.jpg';

interface Esp32HardwarePageProps {
  authToken: string;
  data: AdminDashboardResponse | null;
  onRefresh: () => Promise<void>;
}

export function Esp32HardwarePage({ authToken, data, onRefresh }: Esp32HardwarePageProps) {
  const devices = data?.devices || [];
  const doctors = data?.doctors || [];
  const esp32Config = data?.esp32Config;

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(devices[0]?.deviceId || 'ESP32-OPD-01');
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [buzzerFlash, setBuzzerFlash] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const selectedDevice = useMemo(() => {
    return devices.find((d) => d.deviceId === selectedDeviceId) || devices[0] || null;
  }, [devices, selectedDeviceId]);

  const firmwareCode = useMemo(() => {
    return generateEsp32ArduinoCode({
      serverBaseUrl: esp32Config?.endpointBaseUrl || window.location.origin,
      deviceId: selectedDevice?.deviceId || 'ESP32-OPD-01',
      doctorId: selectedDevice?.doctorId || doctors[0]?.id || 'doc-cardiology-1',
    });
  }, [esp32Config?.endpointBaseUrl, selectedDevice, doctors]);

  const handleAssignDoctor = async (deviceId: string, doctorId: string) => {
    setBusyAction(`assign-${deviceId}`);
    setFeedback(null);
    try {
      await hospitalApi.assignEsp32Doctor(authToken, deviceId, doctorId);
      setFeedback(`Assigned ${deviceId} to updated doctor queue.`);
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to assign doctor.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulateHeartbeat = async () => {
    if (!selectedDevice) return;
    setBusyAction('heartbeat');
    setFeedback(null);
    try {
      await hospitalApi.simulateEsp32Heartbeat(authToken, selectedDevice.deviceId, selectedDevice.doctorId);
      setFeedback(`Test heartbeat received for ${selectedDevice.deviceId}. Device marked online for 45 seconds.`);
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Heartbeat test failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulatePhysicalButton = async () => {
    if (!selectedDevice) return;
    setBusyAction('button');
    setFeedback(null);
    try {
      const res = await hospitalApi.simulateEsp32Button(authToken, selectedDevice.deviceId);
      if (res.calledToken) {
        setBuzzerFlash(true);
        setTimeout(() => setBuzzerFlash(false), 1200);
        setFeedback(
          `Push-button NEXT CALL executed: LCD updated to ${res.calledToken.tokenNumber} and buzzer triggered (seq #${res.buzzerSequence}).`,
        );
      } else {
        setFeedback('Push-button received, but no waiting patients are currently queued for this doctor.');
      }
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Button simulation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyFirmware = async () => {
    try {
      await navigator.clipboard.writeText(firmwareCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback('Unable to copy automatically; select the code block manually.');
    }
  };

  const handleDownloadFirmware = () => {
    const blob = new Blob([firmwareCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MedQueue_${selectedDevice?.deviceId || 'ESP32'}.ino`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const lcdLine1 = `NOW: ${selectedDevice?.currentToken || '---'}`.padEnd(16, ' ').slice(0, 16);
  const lcdLine2 = `${(selectedDevice?.roomNumber || 'OPD').slice(0, 7)} WAIT:${selectedDevice?.waitingCount ?? 0}`
    .padEnd(16, ' ')
    .slice(0, 16);

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold text-blue-700">IoT Room Display &amp; Audio Buzzer Integration</p>
        <h1 className="text-2xl font-bold text-slate-950 mt-0.5">ESP32 Hardware Status, Wiring &amp; Firmware</h1>
        <p className="text-sm text-slate-600 mt-1">
          ESP32 units connect over Wi-Fi to authenticated backend HTTPS endpoints—never embedding admin database credentials or SMS API keys in firmware.
        </p>
      </div>

      {/* Hardware Security Configuration Notice */}
      <div
        className={`rounded-xl border p-4 flex items-start gap-3 text-sm ${
          esp32Config?.deviceKeyConfigured
            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
            : 'bg-blue-50/70 border-blue-200 text-blue-950'
        }`}
      >
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
        <div>
          <p className="font-semibold">
            {esp32Config?.deviceKeyConfigured
              ? 'ESP32_DEVICE_KEY is configured on the server — authenticated hardware polling endpoints are locked and active.'
              : 'Demo Mode Active — No ESP32 credentials required to preview or test hardware endpoints.'}
          </p>
          <p className="text-xs mt-0.5 opacity-90">
            Test the live 16×2 LCD display, buzzer triggers, and GPIO 19 push button below right away. When deploying physical boards in production, set <code className="font-mono font-semibold">ESP32_DEVICE_KEY</code> in server environment secrets and paste the same key into the Arduino sketch.
          </p>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900">
          {feedback}
        </div>
      )}

      {/* Connected Devices Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {devices.map((dev) => {
          const isSelected = selectedDevice?.deviceId === dev.deviceId;
          return (
            <div
              key={dev.deviceId}
              onClick={() => setSelectedDeviceId(dev.deviceId)}
              className={`bg-white border rounded-xl p-5 space-y-4 cursor-pointer transition-colors ${
                isSelected ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-blue-700" />
                    <span className="font-mono font-bold text-sm text-slate-950">{dev.deviceId}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{dev.label}</p>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    dev.online && !dev.isSimulated
                      ? 'text-emerald-700'
                      : dev.online && dev.isSimulated
                        ? 'text-indigo-700'
                        : 'text-slate-500'
                  }`}
                >
                  {dev.online && !dev.isSimulated ? (
                    <Wifi className="w-3.5 h-3.5" />
                  ) : (
                    <WifiOff className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {dev.online
                      ? dev.isSimulated
                        ? 'Simulator Only (No Physical ESP32)'
                        : 'Physical ESP32 Connected'
                      : 'Not Connected'}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500 block">LCD Token</span>
                  <strong className="font-mono text-base text-blue-700">{dev.currentToken}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Buzzer Count</span>
                  <strong className="font-mono text-base text-slate-900 tabular-nums">
                    {dev.buzzerTriggerCount}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Wi-Fi RSSI</span>
                  <strong className="font-mono text-base text-slate-900 tabular-nums">
                    {dev.wifiRssi !== null ? `${dev.wifiRssi} dBm` : '—'}
                  </strong>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <label htmlFor={`assign-${dev.deviceId}`} className="text-slate-500 shrink-0">
                    Assigned Queue:
                  </label>
                  <select
                    id={`assign-${dev.deviceId}`}
                    value={dev.doctorId}
                    disabled={busyAction !== null}
                    onChange={(e) => handleAssignDoctor(dev.deviceId, e.target.value)}
                    className="h-8 px-2 rounded border border-slate-300 text-xs bg-white text-slate-800"
                  >
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.roomNumber})
                      </option>
                    ))}
                  </select>
                </div>
                <span className="text-slate-400 font-mono">
                  Last ping: {formatTimeShort(dev.lastHeartbeatAt)}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Live 16x2 I2C LCD Bench Preview + Hardware Photo */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-6 bg-slate-950 text-white rounded-xl p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-blue-300">Live 16×2 I2C LCD &amp; Buzzer Mirror</p>
            <h2 className="text-lg font-bold">
              {selectedDevice?.deviceId || 'ESP32-OPD-01'} — {selectedDevice?.doctorName || 'Unassigned'}
            </h2>
          </div>

          {/* Realistic 16x2 Blue Backlit Character LCD */}
          <div className="bg-slate-900 border-4 border-slate-700 rounded-lg p-4">
            <div className="bg-[#0B4FD6] border-2 border-[#08399B] rounded px-4 py-4 font-mono text-xl sm:text-2xl tracking-[0.14em] text-blue-50 shadow-inner select-all">
              <div className="whitespace-pre leading-snug">{lcdLine1}</div>
              <div className="whitespace-pre leading-snug mt-1">{lcdLine2}</div>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-400 font-mono">
              <span>I2C 0x27 · SDA 21 / SCL 22</span>
              <span className={buzzerFlash ? 'text-amber-400 font-bold' : ''}>
                {buzzerFlash ? 'BUZZER ACTIVE (2 BEEPS)' : `BUZZER SEQ #${selectedDevice?.buzzerSequence ?? 0}`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSimulatePhysicalButton}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg cursor-pointer"
            >
              <BellRing className="w-4 h-4" />
              <span>Test Push Button (GPIO 19 NEXT CALL)</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSimulateHeartbeat}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg cursor-pointer"
            >
              <Radio className="w-4 h-4" />
              <span>Simulate Device Heartbeat</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="relative h-64 lg:flex-1 bg-slate-100">
            {!imgFailed ? (
              <img
                src={HARDWARE_IMAGE_PATH}
                alt="ESP32 development board wired on breadboard to 16x2 I2C LCD, piezo buzzer, and tactile push button"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-600">
                <Cpu className="w-10 h-10 text-blue-700 mb-2" />
                <p className="font-semibold">ESP32 + 16×2 I2C LCD + Buzzer + Push Button</p>
              </div>
            )}
          </div>
          <div className="p-4 border-t border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>Components: ESP32 DevKit v1 · 16×2 I2C LCD · Active Buzzer · Tactile Switch · Breadboard</span>
            <span className="font-mono text-slate-500">3.3V Logic / 5V LCD VIN</span>
          </div>
        </div>
      </section>

      {/* Circuit Connections Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">ESP32 Circuit Wiring &amp; Pinout Guide</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Wire the breadboard exactly as listed below before powering the ESP32 over USB.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Hardware Component</th>
                <th className="py-3 px-4">Component Pin</th>
                <th className="py-3 px-4">ESP32 Pin</th>
                <th className="py-3 px-4">Recommended Wire</th>
                <th className="py-3 px-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ESP32_CIRCUIT_WIRING.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">{row.component}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-800 whitespace-nowrap">{row.componentPin}</td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-blue-700 whitespace-nowrap">
                    {row.esp32Pin}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">{row.wireColor}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Complete Arduino IDE Source Code */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Complete Arduino IDE Firmware (.ino)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pre-filled with your active backend URL, Device ID ({selectedDevice?.deviceId || 'ESP32-OPD-01'}), and assigned Doctor ID.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyFirmware}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Code'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadFirmware}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .ino</span>
            </button>
          </div>
        </div>
        <pre className="p-5 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto max-h-[460px] leading-relaxed">
          <code>{firmwareCode}</code>
        </pre>
      </section>
    </div>
  );
}
