import type {
  PushNotificationStatus,
  RegistrationType,
  SmsDeliveryStatus,
  TokenStatus,
} from '../types/hospital';

export function TokenStatusLabel({ status }: { status: TokenStatus | 'ARCHIVED_UNATTENDED' }) {
  const styles: Record<string, { text: string; bar: string; label: string }> = {
    WAITING: { text: 'text-amber-700', bar: 'bg-amber-500', label: 'WAITING' },
    SERVING: { text: 'text-blue-700', bar: 'bg-blue-600', label: 'SERVING' },
    COMPLETED: { text: 'text-emerald-700', bar: 'bg-emerald-600', label: 'COMPLETED' },
    CANCELLED: { text: 'text-red-700', bar: 'bg-red-600', label: 'CANCELLED' },
    ARCHIVED_UNATTENDED: { text: 'text-slate-600', bar: 'bg-slate-400', label: 'ARCHIVED' },
  };
  const cfg = styles[status] || styles.WAITING;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide whitespace-nowrap ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-sm shrink-0 ${cfg.bar}`} aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

export function RegistrationTypeLabel({ type }: { type: RegistrationType }) {
  const isOnline = type === 'ONLINE';
  return (
    <span
      className={`text-xs font-semibold tracking-wide whitespace-nowrap ${
        isOnline ? 'text-sky-700' : 'text-indigo-700'
      }`}
    >
      {isOnline ? 'ONLINE' : 'HOSPITAL'}
    </span>
  );
}

export function SmsStatusLabel({ status }: { status: SmsDeliveryStatus }) {
  const styles: Record<SmsDeliveryStatus, { text: string; bar: string; label: string }> = {
    DEMO_SENT: { text: 'text-indigo-700', bar: 'bg-indigo-600', label: 'DEMO SENT – NO REAL SMS' },
    SENT: { text: 'text-emerald-700', bar: 'bg-emerald-600', label: 'REQUEST ACCEPTED' },
    QUEUED: { text: 'text-blue-700', bar: 'bg-blue-600', label: 'QUEUED' },
    FAILED: { text: 'text-red-700', bar: 'bg-red-600', label: 'FAILED' },
    UNCONFIGURED: { text: 'text-amber-700', bar: 'bg-amber-500', label: 'FAILED (DLT MISSING)' },
    DISABLED_DEMO: { text: 'text-slate-600', bar: 'bg-slate-400', label: 'DEMO SENT – NO REAL SMS' },
  };
  const cfg = styles[status] || styles.DISABLED_DEMO;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide whitespace-nowrap ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-sm shrink-0 ${cfg.bar}`} aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

export function PushStatusLabel({ status }: { status: PushNotificationStatus }) {
  const styles: Record<PushNotificationStatus, { text: string; bar: string; label: string }> = {
    FCM_DELIVERED_CONFIRMED: {
      text: 'text-emerald-700',
      bar: 'bg-emerald-600',
      label: 'DELIVERED (CONFIRMED)',
    },
    FCM_ACCEPTED: {
      text: 'text-blue-700',
      bar: 'bg-blue-600',
      label: 'FCM ACCEPTED (UNCONFIRMED)',
    },
    FCM_UNCONFIGURED: {
      text: 'text-amber-700',
      bar: 'bg-amber-500',
      label: 'NOT SENT (FCM SETUP NEEDED)',
    },
    NO_DEVICE_SUBSCRIBED: {
      text: 'text-slate-600',
      bar: 'bg-slate-400',
      label: 'NOT SENT (NO DEVICE SUBSCRIBED)',
    },
    FCM_FAILED: {
      text: 'text-red-700',
      bar: 'bg-red-600',
      label: 'FCM FAILED',
    },
  };
  const cfg = styles[status] || styles.FCM_UNCONFIGURED;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide whitespace-nowrap ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-sm shrink-0 ${cfg.bar}`} aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

export function formatWaitMinutes(minutes: number, status?: TokenStatus): string {
  if (status === 'SERVING') return 'Serving Now';
  if (status === 'COMPLETED') return 'Completed';
  if (status === 'CANCELLED') return 'Cancelled';
  if (minutes <= 0) return 'Next in line (< 5 min est.)';
  if (minutes < 60) return `~${minutes} min est.`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `~${h} hr est.` : `~${h} hr ${m} min est.`;
}

export function formatTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
