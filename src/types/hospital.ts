export type RegistrationType = 'ONLINE' | 'HOSPITAL';

export type TokenStatus = 'WAITING' | 'SERVING' | 'COMPLETED' | 'CANCELLED';

export type SmsType = 'REGISTRATION_CONFIRMATION' | 'FIVE_MINUTE_REMINDER' | 'TOKEN_CALLED';

export type SmsDeliveryStatus = 'DEMO_SENT' | 'SENT' | 'QUEUED' | 'FAILED' | 'UNCONFIGURED' | 'DISABLED_DEMO';

export type SmsProvider = 'mock' | 'fast2sms' | 'msg91';

export type PushEventType = 'REGISTRATION_CONFIRMATION' | 'FIVE_MINUTE_REMINDER' | 'TOKEN_CALLED';

export type PushNotificationStatus =
  | 'FCM_DELIVERED_CONFIRMED'
  | 'FCM_ACCEPTED'
  | 'FCM_UNCONFIGURED'
  | 'NO_DEVICE_SUBSCRIBED'
  | 'FCM_FAILED';

export interface Doctor {
  id: string;
  name: string;
  department: string;
  qualification: string;
  roomNumber: string;
  tokenPrefix: string; // e.g., "C", "G", "P", "O" (department code)
  avgConsultationMinutes: number;
  active: boolean;
  dailyCounter: number; // legacy per-doctor field; hospital-wide daily counter is 001, 002, 003...
  buzzerSequence: number;
  createdAt: string;
  updatedAt: string;
}

export interface PatientToken {
  id: string;
  tokenNumber: string; // 3-digit sequential daily token e.g., "001", "002", "003"
  tokenSeq: number; // numeric sequence e.g., 1, 2, 3
  patientName: string;
  mobileNumber: string;
  age: number;
  doctorId: string;
  doctorName: string;
  department: string;
  registrationDate: string; // YYYY-MM-DD
  registrationType: RegistrationType;
  status: TokenStatus;
  patientsAhead: number;
  estimatedWaitMinutes: number;
  createdAt: string;
  calledAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  reminderSmsSent: boolean;
  reminderScheduledFor?: string;
  confirmationSmsStatus: SmsDeliveryStatus;
  isDemo?: boolean;
}

export interface PublicQueueToken {
  id: string;
  tokenNumber: string;
  tokenSeq: number;
  patientFirstName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  registrationDate: string;
  registrationType: RegistrationType;
  status: TokenStatus;
  patientsAhead: number;
  estimatedWaitMinutes: number;
  createdAt: string;
  calledAt?: string;
}

export interface SmsNotificationRecord {
  id: string;
  tokenId: string;
  tokenNumber: string;
  patientName: string;
  mobileNumber: string;
  doctorName: string;
  type: SmsType;
  provider: SmsProvider;
  message: string;
  status: SmsDeliveryStatus;
  requestId?: string;
  gatewayResponse?: string;
  errorMessage?: string;
  missingConfigFields?: string[];
  attempts: number;
  createdAt: string;
  sentAt?: string;
  isDemo?: boolean;
}

export interface PushNotificationRecord {
  id: string;
  tokenId: string;
  tokenNumber: string;
  patientName: string;
  doctorName: string;
  roomNumber: string;
  eventType: PushEventType;
  channel: 'FCM';
  title: string;
  body: string;
  status: PushNotificationStatus;
  fcmMessageId?: string;
  deviceCount: number;
  acceptedCount: number;
  failedCount: number;
  missingConfigFields?: string[];
  errorMessage?: string;
  note?: string;
  createdAt: string;
  sentAt?: string;
  confirmedDeliveredAt?: string;
}

export interface FcmPublicWebConfig {
  webConfigured: boolean;
  apiKey: string;
  authDomain: string;
  projectId: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
  missingWebFields: string[];
}

export interface FcmConfigStatus {
  webConfigured: boolean;
  serverConfigured: boolean;
  fullyConfigured: boolean;
  projectId: string | null;
  missingWebFields: string[];
  missingServerFields: string[];
  modeLabel: string;
}

export interface Esp32DeviceStatus {
  deviceId: string;
  label: string;
  doctorId: string;
  doctorName: string;
  roomNumber: string;
  online: boolean;
  lastHeartbeatAt: string | null;
  ipAddress: string | null;
  wifiRssi: number | null;
  currentToken: string;
  waitingCount: number;
  buzzerTriggerCount: number;
  buzzerSequence: number;
  lastBuzzerAt: string | null;
  firmwareVersion: string;
  isSimulated?: boolean;
}

export interface ArchivedPatientRecord {
  id: string;
  tokenId?: string;
  tokenSeq?: number;
  archiveDate: string;
  tokenNumber: string;
  patientName: string;
  mobileNumber: string;
  age: number;
  doctorId: string;
  doctorName: string;
  department: string;
  registrationType: RegistrationType;
  finalStatus: TokenStatus | 'ARCHIVED_UNATTENDED';
  registeredAt: string;
  calledAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  archivedAt: string;
  isDemo?: boolean;
}

export interface DailyQueueArchiveSummary {
  id: string;
  date: string;
  closedAt: string;
  totalRegistered: number;
  completedCount: number;
  cancelledCount: number;
  archivedWaitingCount: number;
  triggeredBy: 'AUTOMATIC_SCHEDULE' | 'ADMIN_MANUAL' | 'NEW_DAY_ROLLOVER';
}

export interface HospitalSettings {
  hospitalName: string;
  hospitalTagline: string;
  timezone: string;
  closingTime: string; // HH:mm in 24h format e.g., "20:00"
  autoDailyResetEnabled: boolean;
  unattendedPolicy: 'CANCELLED' | 'ARCHIVED_UNATTENDED';
  lastResetDate: string | null;
  activeQueueDate?: string;
  demoModeActive: boolean;
  demoModeManuallyCleared?: boolean;
  demoBootstrapped?: boolean;
  smsProvider?: SmsProvider;
  smsEnabled: boolean;
}

export interface SmsConfigStatus {
  configured: boolean;
  dltReady: boolean;
  smsEnabled: boolean;
  provider: SmsProvider;
  endpointUrl: string;
  hasApiKey: boolean;
  hasSenderId: boolean;
  hasDltEntityId: boolean;
  hasRegTemplateId: boolean;
  hasReminderTemplateId: boolean;
  missingConfigFields: string[];
  defaultCountryCode: string;
  modeLabel: string;
}

export interface SmsDiagnosticReport {
  checkedAt: string;
  provider: SmsProvider;
  route: 'dlt';
  endpointUrl: string;
  smsEnabledInSettings: boolean;
  hasApiKey: boolean;
  hasSenderId: boolean;
  hasDltEntityId: boolean;
  hasRegTemplateId: boolean;
  hasReminderTemplateId: boolean;
  missingConfigFields: string[];
  dltReady: boolean;
  backendCallsFast2SmsOnRegister: boolean;
  blockingReasons: string[];
  fast2smsProbe?: {
    called: boolean;
    httpStatus?: number;
    fast2smsStatusCode?: number;
    returnFlag?: boolean;
    requestId?: string;
    exactError?: string;
    rawResponseSnippet?: string;
  };
  storageBackend: 'local-json' | 'firebase-firestore';
  storageNote: string;
}

export interface Esp32ConfigStatus {
  deviceKeyConfigured: boolean;
  demoModeOpen: boolean;
  endpointBaseUrl: string;
}

export interface DoctorQueueSummary {
  doctor: Doctor;
  currentlyServing: PublicQueueToken | null;
  waitingCount: number;
  completedCount: number;
  cancelledCount: number;
  nextEstimatedWaitMinutes: number;
  upcomingTokens: PublicQueueToken[];
}

export interface DashboardMetrics {
  totalRegistered: number;
  waiting: number;
  serving: number;
  completed: number;
  cancelled: number;
  onlineCount: number;
  hospitalCount: number;
}

export interface AuthStatusResponse {
  requiresSetup: boolean;
  envPasscodeActive: boolean;
  staffPasscodeActive?: boolean;
  demoModeActive: boolean;
  demoPreviewAllowed: boolean;
  authenticated: boolean;
  expiresAt?: number;
  sessionErrorCode?: 'SESSION_EXPIRED' | 'SESSION_INVALID';
  admin?: {
    name: string;
    email: string;
    role: string;
  };
}
