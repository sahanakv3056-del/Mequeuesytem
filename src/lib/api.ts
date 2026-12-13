import type {
  ArchivedPatientRecord,
  AuthStatusResponse,
  DailyQueueArchiveSummary,
  DashboardMetrics,
  Doctor,
  DoctorQueueSummary,
  Esp32ConfigStatus,
  Esp32DeviceStatus,
  FcmConfigStatus,
  FcmPublicWebConfig,
  HospitalSettings,
  PatientToken,
  PublicQueueToken,
  PushEventType,
  PushNotificationRecord,
  PushNotificationStatus,
  SmsConfigStatus,
  SmsDeliveryStatus,
  SmsDiagnosticReport,
  SmsNotificationRecord,
} from '../types/hospital';

export interface PublicOverviewResponse {
  currentHospitalDate: string;
  settings: {
    hospitalName: string;
    hospitalTagline: string;
    timezone: string;
    closingTime: string;
    demoModeActive: boolean;
  };
  doctors: Doctor[];
  queues: DoctorQueueSummary[];
  metrics: {
    doctorsOnDuty: number;
    serving: number;
    waiting: number;
    completed: number;
  };
}

export interface TokenLookupResponse {
  token: PublicQueueToken;
  queuePosition: number | null;
  confirmationSmsStatus: SmsDeliveryStatus;
  confirmationSmsNote?: string | null;
  confirmationSmsRequestId?: string | null;
  confirmationSmsMissingFields?: string[];
  confirmationSmsProvider?: 'mock' | 'fast2sms' | 'msg91' | null;
  reminderSmsSent: boolean;
  subscribedDeviceCount: number;
  pushNotifications: Array<{
    id: string;
    eventType: PushEventType;
    title: string;
    body: string;
    status: PushNotificationStatus;
    fcmMessageId?: string;
    errorMessage?: string;
    note?: string;
    createdAt: string;
    sentAt?: string;
    confirmedDeliveredAt?: string;
  }>;
  doctorRoom: string;
  avgConsultationMinutes: number;
  currentlyServingToken: string | null;
  totalWaitingForDoctor: number;
}

export interface AdminDashboardResponse {
  currentHospitalDate: string;
  metrics: DashboardMetrics;
  doctors: Doctor[];
  doctorQueues: DoctorQueueSummary[];
  tokens: PatientToken[];
  notifications: SmsNotificationRecord[];
  pushNotifications: PushNotificationRecord[];
  fcmConfig: FcmConfigStatus;
  fcmSubscribedTokenCount: number;
  devices: Esp32DeviceStatus[];
  patientHistory: ArchivedPatientRecord[];
  dailyQueueArchives: DailyQueueArchiveSummary[];
  settings: HospitalSettings;
  smsConfig: SmsConfigStatus;
  esp32Config: Esp32ConfigStatus;
}

export interface PatientHistoryQueryResponse {
  currentHospitalDate: string;
  availableDates: string[];
  totalCount: number;
  records: ArchivedPatientRecord[];
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

let sessionExpiredHandler: ((message: string) => void) | null = null;

export function setSessionExpiredHandler(handler: ((message: string) => void) | null) {
  sessionExpiredHandler = handler;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  authToken?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    const code = typeof data.code === 'string' ? data.code : undefined;
    if (res.status === 401 && authToken) {
      sessionExpiredHandler?.(message);
    }
    throw new ApiError(message, res.status, code);
  }
  return data as T;
}

export const hospitalApi = {
  getAuthStatus(authToken?: string | null) {
    return apiRequest<AuthStatusResponse>('/api/auth/status', {}, authToken);
  },

  refreshSession(authToken: string) {
    return apiRequest<{ token: string; expiresAt: number; admin: { name: string; email: string; role: string } }>(
      '/api/auth/refresh',
      { method: 'POST' },
      authToken,
    );
  },

  setupAdmin(payload: { name: string; email: string; password: string }) {
    return apiRequest<{ token: string; expiresAt?: number; admin: { name: string; email: string; role: string } }>(
      '/api/auth/setup',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  loginAdmin(payload: { email?: string; password: string; role?: 'admin' | 'staff' }) {
    return apiRequest<{ token: string; expiresAt?: number; admin: { name: string; email: string; role: string } }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },

  demoPreviewLogin(role: 'admin' | 'staff' = 'admin') {
    return apiRequest<{ token: string; expiresAt?: number; admin: { name: string; email: string; role: string } }>(
      '/api/auth/demo-preview',
      { method: 'POST', body: JSON.stringify({ role }) },
    );
  },

  getPublicOverview() {
    return apiRequest<PublicOverviewResponse>('/api/public/overview');
  },

  registerOnline(payload: {
    patientName: string;
    mobileNumber: string;
    age: number;
    doctorId: string;
    department: string;
    registrationDate: string;
    fcmToken?: string;
  }) {
    return apiRequest<{
      token: PublicQueueToken;
      confirmationSmsStatus: SmsDeliveryStatus;
      confirmationSmsNote: string | null;
      confirmationSmsRequestId?: string | null;
      confirmationSmsMissingFields?: string[];
      confirmationSmsProvider?: 'mock' | 'fast2sms' | 'msg91';
      confirmationPushStatus?: PushNotificationStatus | null;
    }>('/api/registrations/online', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  lookupToken(lookup: string) {
    return apiRequest<TokenLookupResponse>(`/api/public/token/${encodeURIComponent(lookup)}`);
  },

  getFcmPublicConfig() {
    return apiRequest<FcmPublicWebConfig>('/api/public/fcm-config');
  },

  subscribeFcmPush(lookup: string, fcmToken: string) {
    return apiRequest<{
      tokenId: string;
      tokenNumber: string;
      subscribedDeviceCount: number;
      confirmationPushStatus?: PushNotificationStatus;
    }>(
      `/api/public/token/${encodeURIComponent(lookup)}/push-subscribe`,
      { method: 'POST', body: JSON.stringify({ fcmToken }) },
    );
  },

  ackPushDelivery(notificationId: string) {
    return apiRequest<{ ok: boolean; status: PushNotificationStatus; confirmedDeliveredAt?: string }>(
      `/api/public/push/${encodeURIComponent(notificationId)}/ack`,
      { method: 'POST', body: JSON.stringify({ source: 'foreground_client' }) },
    );
  },

  registerHospital(
    authToken: string,
    payload: {
      patientName: string;
      mobileNumber: string;
      age: number;
      doctorId: string;
      department: string;
      registrationDate?: string;
    },
  ) {
    return apiRequest<{ token: PatientToken; smsRecord: SmsNotificationRecord }>(
      '/api/registrations/hospital',
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
  },

  getAdminDashboard(authToken: string) {
    return apiRequest<AdminDashboardResponse>('/api/admin/dashboard', {}, authToken);
  },

  getPatientHistory(
    authToken: string,
    params?: { date?: string; doctorId?: string; status?: string; search?: string },
  ) {
    const query = new URLSearchParams();
    if (params?.date && params.date !== 'ALL') query.set('date', params.date);
    if (params?.doctorId && params.doctorId !== 'ALL') query.set('doctorId', params.doctorId);
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.search?.trim()) query.set('search', params.search.trim());
    const qs = query.toString();
    return apiRequest<PatientHistoryQueryResponse>(
      `/api/admin/history${qs ? `?${qs}` : ''}`,
      {},
      authToken,
    );
  },

  nextCall(authToken: string, doctorId: string) {
    return apiRequest<{
      calledToken: PatientToken | null;
      completedPrevious?: PatientToken | null;
      buzzerSequence?: number;
      message?: string;
    }>(
      '/api/admin/queue/next-call',
      { method: 'POST', body: JSON.stringify({ doctorId }) },
      authToken,
    );
  },

  completeToken(authToken: string, tokenId: string) {
    return apiRequest<{ token: PatientToken }>(
      `/api/admin/tokens/${encodeURIComponent(tokenId)}/complete`,
      { method: 'POST' },
      authToken,
    );
  },

  cancelToken(authToken: string, tokenId: string) {
    return apiRequest<{ token: PatientToken }>(
      `/api/admin/tokens/${encodeURIComponent(tokenId)}/cancel`,
      { method: 'POST' },
      authToken,
    );
  },

  createDoctor(
    authToken: string,
    payload: {
      name: string;
      department: string;
      qualification: string;
      roomNumber: string;
      tokenPrefix: string;
      avgConsultationMinutes: number;
    },
  ) {
    return apiRequest<{ doctor: Doctor }>(
      '/api/admin/doctors',
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
  },

  updateDoctor(
    authToken: string,
    doctorId: string,
    patch: Partial<Pick<Doctor, 'name' | 'department' | 'qualification' | 'roomNumber' | 'avgConsultationMinutes' | 'active'>>,
  ) {
    return apiRequest<{ doctor: Doctor }>(
      `/api/admin/doctors/${encodeURIComponent(doctorId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      authToken,
    );
  },

  deleteDoctor(authToken: string, doctorId: string) {
    return apiRequest<{ ok: boolean }>(
      `/api/admin/doctors/${encodeURIComponent(doctorId)}`,
      { method: 'DELETE' },
      authToken,
    );
  },

  sendSms(
    authToken: string,
    payload: { tokenId: string; type: 'REGISTRATION_CONFIRMATION' | 'FIVE_MINUTE_REMINDER' },
  ) {
    return apiRequest<{ record: SmsNotificationRecord; smsConfig: SmsConfigStatus }>(
      '/api/admin/sms/send',
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
  },

  retrySms(authToken: string, notificationId: string) {
    return apiRequest<{ record: SmsNotificationRecord }>(
      `/api/admin/sms/${encodeURIComponent(notificationId)}/retry`,
      { method: 'POST' },
      authToken,
    );
  },

  runReminderCheck(authToken: string) {
    return apiRequest<{ sentCount: number }>(
      '/api/admin/sms/run-reminders',
      { method: 'POST' },
      authToken,
    );
  },

  diagnoseSms(authToken: string) {
    return apiRequest<SmsDiagnosticReport>(
      '/api/admin/sms/diagnose',
      { method: 'POST' },
      authToken,
    );
  },

  sendPush(authToken: string, payload: { tokenId: string; eventType: PushEventType }) {
    return apiRequest<{ record: PushNotificationRecord; fcmConfig: FcmConfigStatus }>(
      '/api/admin/push/send',
      { method: 'POST', body: JSON.stringify(payload) },
      authToken,
    );
  },

  updateSettings(authToken: string, patch: Partial<HospitalSettings>) {
    return apiRequest<{ settings: HospitalSettings }>(
      '/api/admin/settings',
      { method: 'PATCH', body: JSON.stringify(patch) },
      authToken,
    );
  },

  runDailyReset(authToken: string) {
    return apiRequest<{ summary: DailyQueueArchiveSummary }>(
      '/api/admin/daily-reset',
      { method: 'POST' },
      authToken,
    );
  },

  loadDemoData(authToken: string) {
    return apiRequest<{ createdTokens: number }>(
      '/api/admin/demo/load',
      { method: 'POST' },
      authToken,
    );
  },

  clearDemoData(authToken: string) {
    return apiRequest<{ ok: boolean }>(
      '/api/admin/demo/clear',
      { method: 'POST' },
      authToken,
    );
  },

  assignEsp32Doctor(authToken: string, deviceId: string, doctorId: string) {
    return apiRequest<{ device: Esp32DeviceStatus }>(
      `/api/admin/esp32/${encodeURIComponent(deviceId)}/assign`,
      { method: 'PATCH', body: JSON.stringify({ doctorId }) },
      authToken,
    );
  },

  simulateEsp32Heartbeat(authToken: string, deviceId: string, doctorId?: string) {
    return apiRequest<{ device: Esp32DeviceStatus }>(
      '/api/admin/esp32/simulate-heartbeat',
      { method: 'POST', body: JSON.stringify({ deviceId, doctorId }) },
      authToken,
    );
  },

  simulateEsp32Button(authToken: string, deviceId: string) {
    return apiRequest<{ calledToken: PatientToken | null; buzzerSequence: number }>(
      '/api/admin/esp32/simulate-button',
      { method: 'POST', body: JSON.stringify({ deviceId }) },
      authToken,
    );
  },
};
