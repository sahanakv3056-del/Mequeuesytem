import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { isDemoModeEnvEnabled, readConfiguredEnv, timingSafeStringEqual } from './env.ts';
import type {
  ArchivedPatientRecord,
  DailyQueueArchiveSummary,
  DashboardMetrics,
  Doctor,
  DoctorQueueSummary,
  Esp32DeviceStatus,
  HospitalSettings,
  PatientToken,
  PublicQueueToken,
  PushEventType,
  PushNotificationRecord,
  RegistrationType,
  SmsNotificationRecord,
} from '../src/types/hospital.ts';
import {
  buildPushMessageContent,
  dispatchFcmPushNotification,
  getFcmConfigStatus,
  syncFcmSubscriptionToFirestore,
  syncPushAuditToFirestore,
} from './fcm.ts';
import {
  buildRegistrationSmsText,
  buildReminderSmsText,
  buildTokenCalledSmsText,
  dispatchNormalSms,
  formatWaitDurationLabel,
  getSmsConfigStatus,
} from './sms.ts';

export interface StoredAdminAccount {
  name: string;
  email: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

export interface HospitalDatabaseState {
  adminAccount: StoredAdminAccount | null;
  doctors: Doctor[];
  tokens: PatientToken[];
  notifications: SmsNotificationRecord[];
  pushNotifications: PushNotificationRecord[];
  fcmSubscriptions: Record<string, string[]>; // tokenId -> FCM device registration tokens
  deviceStatus: Esp32DeviceStatus[];
  patientHistory: ArchivedPatientRecord[];
  dailyQueueArchives: DailyQueueArchiveSummary[];
  dailyTokenCounters: Record<string, number>; // YYYY-MM-DD (Asia/Kolkata) -> last issued sequence number
  settings: HospitalSettings;
}

export function formatSequentialTokenNumber(seq: number): string {
  return String(Math.max(1, Math.floor(seq))).padStart(3, '0');
}

export function parseSequentialTokenNumber(tokenNumber: string): number | null {
  const trimmed = tokenNumber.trim();
  if (!/^\d{3,}$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.resolve(DATA_DIR, 'hospital-state.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getTodayDateInTimezone(tz = 'Asia/Kolkata'): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date()); // YYYY-MM-DD
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getOffsetDateInTimezone(tz = 'Asia/Kolkata', offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(target); // YYYY-MM-DD
  } catch {
    return target.toISOString().slice(0, 10);
  }
}

export function getCurrentTimeHHMMInTimezone(tz: string): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return formatter.format(new Date()); // HH:mm
  } catch {
    return new Date().toISOString().slice(11, 16);
  }
}

function createInitialDoctors(): Doctor[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'doc-cardiology-1',
      name: 'Dr. Ananya Deshmukh',
      department: 'Cardiology',
      qualification: 'MD, DM (Cardiology)',
      roomNumber: 'OPD 101',
      tokenPrefix: 'C',
      avgConsultationMinutes: 20,
      active: true,
      dailyCounter: 0,
      buzzerSequence: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'doc-general-1',
      name: 'Dr. Rajeshwari Iyer',
      department: 'General Medicine',
      qualification: 'MBBS, MD (Internal Medicine)',
      roomNumber: 'OPD 104',
      tokenPrefix: 'G',
      avgConsultationMinutes: 15,
      active: true,
      dailyCounter: 0,
      buzzerSequence: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'doc-orthopedics-1',
      name: 'Dr. Vikram Kulkarni',
      department: 'Orthopedics',
      qualification: 'MS (Orthopedics)',
      roomNumber: 'OPD 202',
      tokenPrefix: 'O',
      avgConsultationMinutes: 25,
      active: true,
      dailyCounter: 0,
      buzzerSequence: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'doc-pediatrics-1',
      name: 'Dr. Meera Nair',
      department: 'Pediatrics',
      qualification: 'MBBS, MD (Pediatrics)',
      roomNumber: 'OPD 205',
      tokenPrefix: 'P',
      avgConsultationMinutes: 15,
      active: true,
      dailyCounter: 0,
      buzzerSequence: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function createInitialDevices(doctors: Doctor[]): Esp32DeviceStatus[] {
  return doctors.slice(0, 2).map((doc, idx) => ({
    deviceId: `ESP32-OPD-0${idx + 1}`,
    label: `${doc.roomNumber} Display & Buzzer`,
    doctorId: doc.id,
    doctorName: doc.name,
    roomNumber: doc.roomNumber,
    online: false,
    lastHeartbeatAt: null,
    ipAddress: null,
    wifiRssi: null,
    currentToken: '---',
    waitingCount: 0,
    buzzerTriggerCount: 0,
    buzzerSequence: 0,
    lastBuzzerAt: null,
    firmwareVersion: '1.0.0',
  }));
}

function createDefaultState(): HospitalDatabaseState {
  const doctors = createInitialDoctors();
  return {
    adminAccount: null,
    doctors,
    tokens: [], // Strictly empty in production by default — no fake patient data
    notifications: [],
    pushNotifications: [],
    fcmSubscriptions: {},
    deviceStatus: createInitialDevices(doctors),
    patientHistory: [],
    dailyQueueArchives: [],
    dailyTokenCounters: {},
    settings: {
      hospitalName: 'MedQueue Multispecialty Hospital',
      hospitalTagline: 'Smart Outpatient Queue & IoT Token Management',
      timezone: 'Asia/Kolkata',
      closingTime: '20:00',
      autoDailyResetEnabled: true,
      unattendedPolicy: 'ARCHIVED_UNATTENDED',
      lastResetDate: null,
      activeQueueDate: getTodayDateInTimezone('Asia/Kolkata'),
      demoModeActive: true,
      demoModeManuallyCleared: false,
      demoBootstrapped: false,
      smsProvider: 'mock',
      smsEnabled: false,
    },
  };
}

export class HospitalQueueStore {
  private state: HospitalDatabaseState;
  private doctorLocks = new Set<string>();
  private tokenTxTail: Promise<void> = Promise.resolve();
  private listeners = new Set<(event: string, payload?: unknown) => void>();

  private async withTokenTransaction<T>(fn: () => Promise<T> | T): Promise<T> {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.tokenTxTail;
    this.tokenTxTail = previous.then(() => gate);
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private getHighestSequentialForDate(date: string): number {
    let maxSeq =
      typeof this.state.dailyTokenCounters?.[date] === 'number' &&
      Number.isFinite(this.state.dailyTokenCounters[date])
        ? Math.max(0, Math.floor(this.state.dailyTokenCounters[date]))
        : 0;

    for (const token of this.state.tokens) {
      if (token.registrationDate !== date) continue;
      const parsed = parseSequentialTokenNumber(token.tokenNumber);
      if (parsed !== null && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }

    for (const record of this.state.patientHistory) {
      if (record.archiveDate !== date) continue;
      const parsed = parseSequentialTokenNumber(record.tokenNumber);
      if (parsed !== null && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }

    return maxSeq;
  }

  constructor() {
    this.state = this.loadState();
    this.ensureCurrentHospitalDay();
    this.recalculateAllQueues();
    // Auto-bootstrap Demo Mode sample data ONLY on a brand-new empty store (never resurrect completed patients)
    if (
      this.state.settings.demoModeActive &&
      !this.state.settings.demoModeManuallyCleared &&
      !this.state.settings.demoBootstrapped &&
      this.state.tokens.length === 0 &&
      this.state.patientHistory.length === 0
    ) {
      void this.loadDemonstrationData();
    }
  }

  private loadState(): HospitalDatabaseState {
    try {
      ensureDataDir();
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<HospitalDatabaseState>;
        const defaults = createDefaultState();
        const isUnconfiguredInitialFile =
          (parsed.tokens?.length ?? 0) === 0 &&
          (parsed.patientHistory?.length ?? 0) === 0 &&
          parsed.settings?.smsEnabled === undefined;

        return {
          ...defaults,
          ...parsed,
          tokens: parsed.tokens || [],
          notifications: parsed.notifications || [],
          pushNotifications: parsed.pushNotifications || [],
          fcmSubscriptions: parsed.fcmSubscriptions || {},
          dailyTokenCounters: {
            ...(parsed.dailyTokenCounters || {}),
          },
          settings: {
            ...defaults.settings,
            ...(parsed.settings || {}),
            smsProvider: parsed.settings?.smsProvider || 'mock',
            ...(isUnconfiguredInitialFile
              ? { demoModeActive: true, demoModeManuallyCleared: false, smsProvider: 'mock', smsEnabled: false }
              : {}),
          },
        };
      }
    } catch (err) {
      console.error('Failed to load hospital state, initializing clean store:', err);
    }
    const fresh = createDefaultState();
    this.persistState(fresh);
    return fresh;
  }

  private persistState(stateToSave: HospitalDatabaseState = this.state) {
    try {
      ensureDataDir();
      const tmpFile = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(stateToSave, null, 2), 'utf-8');
      fs.renameSync(tmpFile, DATA_FILE);
    } catch (err) {
      console.error('Failed to persist hospital state:', err);
    }
  }

  public subscribe(listener: (event: string, payload?: unknown) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: string, payload?: unknown) {
    for (const listener of this.listeners) {
      try {
        listener(event, payload);
      } catch {
        // ignore listener failure
      }
    }
  }

  public getState(): HospitalDatabaseState {
    // Refresh device online flags based on 45-second heartbeat timeout
    const now = Date.now();
    for (const dev of this.state.deviceStatus) {
      if (dev.lastHeartbeatAt) {
        const elapsed = now - new Date(dev.lastHeartbeatAt).getTime();
        dev.online = elapsed <= 45_000;
      } else {
        dev.online = false;
      }
    }
    return this.state;
  }

  // --- Admin Account & Auth ---
  public hasClaimedAdmin(): boolean {
    return this.state.adminAccount !== null;
  }

  public getAdminAccount(): StoredAdminAccount | null {
    return this.state.adminAccount;
  }

  public claimInitialAdmin(name: string, email: string, password: string): StoredAdminAccount {
    if (this.state.adminAccount) {
      throw new Error('Admin account has already been configured.');
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
    const account: StoredAdminAccount = {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      salt,
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    this.state.adminAccount = account;
    this.persistState();
    return account;
  }

  public verifyAdminPassword(password: string): boolean {
    const trimmed = password.trim();
    const envPasscode = readConfiguredEnv('ADMIN_PASSCODE');
    if (envPasscode && envPasscode.length > 0) {
      return timingSafeStringEqual(trimmed, envPasscode);
    }
    if (!this.state.adminAccount) return false;
    const derived = crypto.scryptSync(password, this.state.adminAccount.salt, 64);
    const stored = Buffer.from(this.state.adminAccount.passwordHash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  }

  public verifyStaffPasscode(password: string): boolean {
    const trimmed = password.trim();
    const staffPasscode = readConfiguredEnv('STAFF_PASSCODE');
    if (staffPasscode && staffPasscode.length > 0) {
      return timingSafeStringEqual(trimmed, staffPasscode);
    }
    const adminPasscode = readConfiguredEnv('ADMIN_PASSCODE');
    if (adminPasscode && adminPasscode.length > 0) {
      return timingSafeStringEqual(trimmed, adminPasscode);
    }
    return false;
  }

  /**
   * Server-side Demo Mode credential verification (strictly disabled when Demo Mode is off
   * or NODE_ENV === 'production'). Uses salted scrypt hashes on the server only.
   */
  public verifyDemoCredentials(params: {
    email: string;
    password: string;
    role: 'admin' | 'staff';
  }): { name: string; email: string; role: 'admin' | 'staff' } | null {
    if (!isDemoModeEnvEnabled(this.state.settings.demoModeActive)) {
      return null;
    }

    const demoAccounts: Array<{
      role: 'admin' | 'staff';
      name: string;
      email: string;
      salt: string;
      hashHex: string;
    }> = [
      {
        role: 'admin',
        name: 'Demo Hospital Admin',
        email: 'admin@medqueue.demo',
        salt: 'medqueue-demo-admin-salt-v1',
        hashHex:
          'bcb4b0464e9ec4769f0992b4b5f8dc86106f0580542a62988deb8b05974c318907c308ed5ed4e5a17cadf0692b43204af4519eecb3c53e8f08fee9eb6d16c80d',
      },
      {
        role: 'staff',
        name: 'Demo Reception Staff',
        email: 'staff@medqueue.demo',
        salt: 'medqueue-demo-staff-salt-v1',
        hashHex:
          '61f20373b5698cca17d4aa7cd33bd16dfa71bf7ac7f1b7eddf9f7329b000e1fb66511fd8d55da8bea73e11c9b60b5908d26efd5d2aac5e9d203c54f353c0a3a5',
      },
    ];

    const cleanEmail = params.email.trim().toLowerCase();
    const cleanPassword = params.password.trim();
    if (!cleanPassword) return null;

    for (const acc of demoAccounts) {
      if (cleanEmail && cleanEmail !== acc.email) continue;
      if (!cleanEmail && params.role !== acc.role) continue;
      const derived = crypto.scryptSync(cleanPassword, acc.salt, 64);
      const expected = Buffer.from(acc.hashHex, 'hex');
      if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
        return { name: acc.name, email: acc.email, role: acc.role };
      }
    }
    return null;
  }

  // --- Hospital Date & Automatic Day Rollover (Asia/Kolkata) ---
  public getHospitalTimezone(): string {
    return this.state.settings.timezone || 'Asia/Kolkata';
  }

  public getCurrentHospitalDate(): string {
    return getTodayDateInTimezone(this.getHospitalTimezone());
  }

  private archiveTokenToHistory(
    token: PatientToken,
    finalStatus: ArchivedPatientRecord['finalStatus'],
    archivedAt = new Date().toISOString(),
  ): ArchivedPatientRecord {
    const existing = this.state.patientHistory.find((h) => h.tokenId && h.tokenId === token.id);
    if (existing) {
      existing.finalStatus = finalStatus;
      existing.calledAt = token.calledAt || existing.calledAt;
      existing.completedAt = token.completedAt || existing.completedAt;
      existing.cancelledAt = token.cancelledAt || existing.cancelledAt;
      existing.archivedAt = archivedAt;
      return existing;
    }

    const record: ArchivedPatientRecord = {
      id: crypto.randomUUID(),
      tokenId: token.id,
      tokenSeq: token.tokenSeq,
      archiveDate: token.registrationDate || this.getCurrentHospitalDate(),
      tokenNumber: token.tokenNumber,
      patientName: token.patientName,
      mobileNumber: token.mobileNumber,
      age: token.age,
      doctorId: token.doctorId,
      doctorName: token.doctorName,
      department: token.department,
      registrationType: token.registrationType,
      finalStatus,
      registeredAt: token.createdAt,
      calledAt: token.calledAt,
      completedAt: token.completedAt,
      cancelledAt: token.cancelledAt,
      archivedAt,
      isDemo: token.isDemo,
    };
    this.state.patientHistory.unshift(record);
    return record;
  }

  /**
   * Enforces automatic hospital-date boundaries in Asia/Kolkata:
   * 1. Moves any lingering COMPLETED/CANCELLED tokens out of the active queue into Patient History.
   * 2. Archives any previous-day tokens (registrationDate < today) and resets doctor daily counters
   *    when a new hospital calendar day begins in Asia/Kolkata.
   */
  public ensureCurrentHospitalDay(): boolean {
    const today = this.getCurrentHospitalDate();
    const now = new Date().toISOString();
    let changed = false;

    // 1. Migrate any legacy COMPLETED/CANCELLED records still sitting in active tokens
    const finishedInActive = this.state.tokens.filter(
      (t) => t.status === 'COMPLETED' || t.status === 'CANCELLED',
    );
    if (finishedInActive.length > 0) {
      for (const token of finishedInActive) {
        this.archiveTokenToHistory(
          token,
          token.status,
          token.completedAt || token.cancelledAt || now,
        );
      }
      this.state.tokens = this.state.tokens.filter(
        (t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED',
      );
      changed = true;
    }

    // 2. Detect new hospital day rollover or stale previous-day tokens in Asia/Kolkata
    const previousDayTokens = this.state.tokens.filter((t) => t.registrationDate < today);
    const activeDateRolledOver =
      Boolean(this.state.settings.activeQueueDate) &&
      (this.state.settings.activeQueueDate as string) < today;

    if (previousDayTokens.length > 0 || activeDateRolledOver) {
      const affectedDates = new Set<string>();
      for (const token of previousDayTokens) {
        const tokenDate = token.registrationDate || this.state.settings.activeQueueDate || today;
        affectedDates.add(tokenDate);
        const finalStatus: ArchivedPatientRecord['finalStatus'] =
          token.status === 'COMPLETED' || token.status === 'CANCELLED'
            ? token.status
            : this.state.settings.unattendedPolicy;
        this.archiveTokenToHistory(token, finalStatus, now);
      }

      if (activeDateRolledOver && this.state.settings.activeQueueDate) {
        affectedDates.add(this.state.settings.activeQueueDate);
      }

      // Remove all previous-day tokens from today's active queue
      this.state.tokens = this.state.tokens.filter((t) => t.registrationDate >= today);

      // Write daily archive summaries for each rolled-over hospital date if not already summarized
      for (const prevDate of Array.from(affectedDates).sort()) {
        if (prevDate >= today) continue;
        const alreadyLogged = this.state.dailyQueueArchives.some((a) => a.date === prevDate);
        const dateRecords = this.state.patientHistory.filter((h) => h.archiveDate === prevDate);
        if (!alreadyLogged && dateRecords.length > 0) {
          this.state.dailyQueueArchives.unshift({
            id: crypto.randomUUID(),
            date: prevDate,
            closedAt: now,
            totalRegistered: dateRecords.length,
            completedCount: dateRecords.filter((r) => r.finalStatus === 'COMPLETED').length,
            cancelledCount: dateRecords.filter((r) => r.finalStatus === 'CANCELLED').length,
            archivedWaitingCount: dateRecords.filter((r) => r.finalStatus === 'ARCHIVED_UNATTENDED').length,
            triggeredBy: 'NEW_DAY_ROLLOVER',
          });
        }
      }

      // Initialize shared daily token counter for the new Asia/Kolkata hospital day
      // (starts at 0 so the first patient receives 001; preserves any tokens already issued for today)
      const todayHighest = this.getHighestSequentialForDate(today);
      this.state.dailyTokenCounters[today] = todayHighest;
      for (const doctor of this.state.doctors) {
        doctor.dailyCounter = 0;
      }

      this.state.settings.activeQueueDate = today;
      this.recalculateAllQueues();
      changed = true;
    } else if (!this.state.settings.activeQueueDate) {
      this.state.settings.activeQueueDate = today;
      changed = true;
    }

    if (changed) {
      this.persistState();
      this.emit('queue_updated', { action: 'DAY_SYNC', date: today });
    }
    return changed;
  }

  /**
   * Returns strictly today's active queue patients (WAITING or SERVING for the current Asia/Kolkata date).
   */
  public getActiveQueueTokensForToday(): PatientToken[] {
    this.ensureCurrentHospitalDay();
    const today = this.getCurrentHospitalDate();
    return this.state.tokens
      .filter(
        (t) =>
          t.registrationDate === today &&
          (t.status === 'WAITING' || t.status === 'SERVING'),
      )
      .sort((a, b) => a.tokenSeq - b.tokenSeq);
  }

  // --- Queue Recalculation (Exact Formula) ---
  // Estimated Waiting Time = Number of Patients Ahead * Average Consultation Duration
  public recalculateDoctorQueue(doctorId: string) {
    const doctor = this.state.doctors.find((d) => d.id === doctorId);
    if (!doctor) return;

    const today = this.getCurrentHospitalDate();
    const doctorTokens = this.state.tokens
      .filter(
        (t) =>
          t.doctorId === doctorId &&
          t.registrationDate === today &&
          (t.status === 'WAITING' || t.status === 'SERVING'),
      )
      .sort((a, b) => a.tokenSeq - b.tokenSeq);

    const servingToken = doctorTokens.find((t) => t.status === 'SERVING') || null;
    const waitingTokens = doctorTokens.filter((t) => t.status === 'WAITING');

    if (servingToken) {
      servingToken.patientsAhead = 0;
      servingToken.estimatedWaitMinutes = 0;
      servingToken.reminderScheduledFor = undefined;
    }

    const servingOffset = servingToken ? 1 : 0;
    const nowMs = Date.now();

    waitingTokens.forEach((token, idx) => {
      const patientsAhead = servingOffset + idx;
      const estimatedWaitMinutes = patientsAhead * doctor.avgConsultationMinutes;
      token.patientsAhead = patientsAhead;
      token.estimatedWaitMinutes = estimatedWaitMinutes;

      if (!token.reminderSmsSent) {
        const triggerOffsetMs = Math.max(0, (estimatedWaitMinutes - 5) * 60_000);
        token.reminderScheduledFor = new Date(nowMs + triggerOffsetMs).toISOString();
      } else {
        token.reminderScheduledFor = undefined;
      }
    });

    // Keep linked ESP32 devices synchronized
    for (const dev of this.state.deviceStatus) {
      if (dev.doctorId === doctorId) {
        dev.doctorName = doctor.name;
        dev.roomNumber = doctor.roomNumber;
        dev.currentToken = servingToken ? servingToken.tokenNumber : '---';
        dev.waitingCount = waitingTokens.length;
        dev.buzzerSequence = doctor.buzzerSequence;
      }
    }
  }

  public recalculateAllQueues() {
    for (const doctor of this.state.doctors) {
      this.recalculateDoctorQueue(doctor.id);
    }
  }

  // --- Public Privacy-Safe Projections ---
  public toPublicToken(token: PatientToken): PublicQueueToken {
    const firstName = token.patientName.trim().split(/\s+/)[0] || 'Patient';
    return {
      id: token.id,
      tokenNumber: token.tokenNumber,
      tokenSeq: token.tokenSeq,
      patientFirstName: firstName,
      doctorId: token.doctorId,
      doctorName: token.doctorName,
      department: token.department,
      registrationDate: token.registrationDate,
      registrationType: token.registrationType,
      status: token.status,
      patientsAhead: token.patientsAhead,
      estimatedWaitMinutes: token.estimatedWaitMinutes,
      createdAt: token.createdAt,
      calledAt: token.calledAt,
    };
  }

  public lookupPublicToken(lookupRaw: string): {
    token: PublicQueueToken;
    queuePosition: number | null;
    confirmationSmsStatus: PatientToken['confirmationSmsStatus'];
    confirmationSmsNote: string | null;
    confirmationSmsRequestId: string | null;
    confirmationSmsMissingFields: string[];
    confirmationSmsProvider: SmsNotificationRecord['provider'] | null;
    reminderSmsSent: boolean;
    subscribedDeviceCount: number;
    pushNotifications: Array<{
      id: string;
      eventType: PushEventType;
      title: string;
      body: string;
      status: PushNotificationRecord['status'];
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
  } | null {
    this.ensureCurrentHospitalDay();
    const today = this.getCurrentHospitalDate();
    const lookup = lookupRaw.trim().toUpperCase();
    const paddedLookup = /^\d{1,3}$/.test(lookup) ? lookup.padStart(3, '0') : lookup;
    const activeToday = this.getActiveQueueTokensForToday();

    const activeMatch = activeToday.find(
      (t) =>
        t.id.toUpperCase() === lookup ||
        t.tokenNumber.toUpperCase() === lookup ||
        t.tokenNumber.toUpperCase() === paddedLookup,
    );

    if (activeMatch) {
      const doctor = this.state.doctors.find((d) => d.id === activeMatch.doctorId);
      const servingToken =
        activeToday.find((t) => t.doctorId === activeMatch.doctorId && t.status === 'SERVING') || null;
      const totalWaitingForDoctor = activeToday.filter(
        (t) => t.doctorId === activeMatch.doctorId && t.status === 'WAITING',
      ).length;
      const savedRegSms = this.state.notifications.find(
        (n) =>
          n.type === 'REGISTRATION_CONFIRMATION' &&
          (n.tokenId === activeMatch.id || n.tokenNumber === activeMatch.tokenNumber),
      );
      const tokenPushLogs = (this.state.pushNotifications || [])
        .filter((p) => p.tokenId === activeMatch.id)
        .slice(0, 15)
        .map((p) => ({
          id: p.id,
          eventType: p.eventType,
          title: p.title,
          body: p.body,
          status: p.status,
          fcmMessageId: p.fcmMessageId,
          errorMessage: p.errorMessage,
          note: p.note,
          createdAt: p.createdAt,
          sentAt: p.sentAt,
          confirmedDeliveredAt: p.confirmedDeliveredAt,
        }));
      const queuePosition =
        activeMatch.status === 'SERVING'
          ? 0
          : activeMatch.status === 'WAITING'
            ? activeMatch.patientsAhead + 1
            : null;
      const subscribedDeviceCount = (this.state.fcmSubscriptions?.[activeMatch.id] || []).length;

      return {
        token: this.toPublicToken(activeMatch),
        queuePosition,
        confirmationSmsStatus: activeMatch.confirmationSmsStatus,
        confirmationSmsNote: savedRegSms?.errorMessage || savedRegSms?.gatewayResponse || null,
        confirmationSmsRequestId: savedRegSms?.requestId || null,
        confirmationSmsMissingFields: savedRegSms?.missingConfigFields || [],
        confirmationSmsProvider: savedRegSms?.provider || null,
        reminderSmsSent: activeMatch.reminderSmsSent,
        subscribedDeviceCount,
        pushNotifications: tokenPushLogs,
        doctorRoom: doctor?.roomNumber || 'OPD',
        avgConsultationMinutes: doctor?.avgConsultationMinutes || 15,
        currentlyServingToken: servingToken?.tokenNumber || null,
        totalWaitingForDoctor,
      };
    }

    // If completed or cancelled today, still allow the patient to verify their final token status
    const todayArchived = this.state.patientHistory.find(
      (h) =>
        h.archiveDate === today &&
        ((h.tokenId && h.tokenId.toUpperCase() === lookup) ||
          h.tokenNumber.toUpperCase() === lookup ||
          h.tokenNumber.toUpperCase() === paddedLookup),
    );

    if (!todayArchived) return null;

    const doctor = this.state.doctors.find((d) => d.id === todayArchived.doctorId);
    const servingToken =
      activeToday.find((t) => t.doctorId === todayArchived.doctorId && t.status === 'SERVING') || null;
    const totalWaitingForDoctor = activeToday.filter(
      (t) => t.doctorId === todayArchived.doctorId && t.status === 'WAITING',
    ).length;
    const firstName = todayArchived.patientName.trim().split(/\s+/)[0] || 'Patient';
    const mappedStatus: PatientToken['status'] =
      todayArchived.finalStatus === 'COMPLETED' ? 'COMPLETED' : 'CANCELLED';

    const savedRegSms = this.state.notifications.find(
      (n) =>
        n.type === 'REGISTRATION_CONFIRMATION' &&
        ((todayArchived.tokenId && n.tokenId === todayArchived.tokenId) ||
          n.tokenNumber === todayArchived.tokenNumber),
    );
    const savedReminderSms = this.state.notifications.some(
      (n) =>
        n.type === 'FIVE_MINUTE_REMINDER' &&
        (n.status === 'SENT' || n.status === 'DEMO_SENT') &&
        ((todayArchived.tokenId && n.tokenId === todayArchived.tokenId) ||
          n.tokenNumber === todayArchived.tokenNumber),
    );
    const archivedPushLogs = (this.state.pushNotifications || [])
      .filter(
        (p) =>
          (todayArchived.tokenId && p.tokenId === todayArchived.tokenId) ||
          p.tokenNumber === todayArchived.tokenNumber,
      )
      .slice(0, 15)
      .map((p) => ({
        id: p.id,
        eventType: p.eventType,
        title: p.title,
        body: p.body,
        status: p.status,
        fcmMessageId: p.fcmMessageId,
        errorMessage: p.errorMessage,
        note: p.note,
        createdAt: p.createdAt,
        sentAt: p.sentAt,
        confirmedDeliveredAt: p.confirmedDeliveredAt,
      }));

    return {
      token: {
        id: todayArchived.tokenId || todayArchived.id,
        tokenNumber: todayArchived.tokenNumber,
        tokenSeq: todayArchived.tokenSeq ?? 0,
        patientFirstName: firstName,
        doctorId: todayArchived.doctorId,
        doctorName: todayArchived.doctorName,
        department: todayArchived.department,
        registrationDate: todayArchived.archiveDate,
        registrationType: todayArchived.registrationType,
        status: mappedStatus,
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        createdAt: todayArchived.registeredAt,
        calledAt: todayArchived.calledAt,
      },
      queuePosition: null,
      confirmationSmsStatus: savedRegSms?.status || 'DISABLED_DEMO',
      confirmationSmsNote: savedRegSms?.errorMessage || savedRegSms?.gatewayResponse || null,
      confirmationSmsRequestId: savedRegSms?.requestId || null,
      confirmationSmsMissingFields: savedRegSms?.missingConfigFields || [],
      confirmationSmsProvider: savedRegSms?.provider || null,
      reminderSmsSent: savedReminderSms,
      subscribedDeviceCount: todayArchived.tokenId
        ? (this.state.fcmSubscriptions?.[todayArchived.tokenId] || []).length
        : 0,
      pushNotifications: archivedPushLogs,
      doctorRoom: doctor?.roomNumber || 'OPD',
      avgConsultationMinutes: doctor?.avgConsultationMinutes || 15,
      currentlyServingToken: servingToken?.tokenNumber || null,
      totalWaitingForDoctor,
    };
  }

  public getPatientHistoryFiltered(filters?: {
    date?: string;
    doctorId?: string;
    status?: string;
    search?: string;
  }): {
    currentHospitalDate: string;
    availableDates: string[];
    totalCount: number;
    records: ArchivedPatientRecord[];
  } {
    this.ensureCurrentHospitalDay();
    const currentHospitalDate = this.getCurrentHospitalDate();
    const allHistory = this.state.patientHistory;
    const availableDates = Array.from(new Set(allHistory.map((h) => h.archiveDate)))
      .sort()
      .reverse();

    const q = filters?.search?.trim().toLowerCase() || '';
    const records = allHistory
      .filter((h) => (!filters?.date || filters.date === 'ALL' ? true : h.archiveDate === filters.date))
      .filter((h) =>
        !filters?.doctorId || filters.doctorId === 'ALL' ? true : h.doctorId === filters.doctorId,
      )
      .filter((h) =>
        !filters?.status || filters.status === 'ALL' ? true : h.finalStatus === filters.status,
      )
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

    return {
      currentHospitalDate,
      availableDates,
      totalCount: records.length,
      records,
    };
  }

  public getDoctorQueueSummaries(onlyActive = true): DoctorQueueSummary[] {
    const activeToday = this.getActiveQueueTokensForToday();
    const today = this.getCurrentHospitalDate();
    const todayHistory = this.state.patientHistory.filter((h) => h.archiveDate === today);

    const docs = onlyActive ? this.state.doctors.filter((d) => d.active) : this.state.doctors;
    return docs.map((doctor) => {
      const docTokens = activeToday
        .filter((t) => t.doctorId === doctor.id)
        .sort((a, b) => a.tokenSeq - b.tokenSeq);
      const serving = docTokens.find((t) => t.status === 'SERVING') || null;
      const waiting = docTokens.filter((t) => t.status === 'WAITING');
      const docTodayHistory = todayHistory.filter((h) => h.doctorId === doctor.id);
      const completedCount = docTodayHistory.filter((h) => h.finalStatus === 'COMPLETED').length;
      const cancelledCount = docTodayHistory.filter((h) => h.finalStatus === 'CANCELLED').length;
      const nextPatientsAhead = (serving ? 1 : 0) + waiting.length;
      return {
        doctor,
        currentlyServing: serving ? this.toPublicToken(serving) : null,
        waitingCount: waiting.length,
        completedCount,
        cancelledCount,
        nextEstimatedWaitMinutes: nextPatientsAhead * doctor.avgConsultationMinutes,
        upcomingTokens: waiting.slice(0, 8).map((t) => this.toPublicToken(t)),
      };
    });
  }

  public getDashboardMetrics(): DashboardMetrics {
    const activeToday = this.getActiveQueueTokensForToday();
    const today = this.getCurrentHospitalDate();
    const todayHistory = this.state.patientHistory.filter((h) => h.archiveDate === today);

    const waiting = activeToday.filter((t) => t.status === 'WAITING').length;
    const serving = activeToday.filter((t) => t.status === 'SERVING').length;
    const completed = todayHistory.filter((h) => h.finalStatus === 'COMPLETED').length;
    const cancelled = todayHistory.filter((h) => h.finalStatus === 'CANCELLED').length;
    const onlineCount =
      activeToday.filter((t) => t.registrationType === 'ONLINE').length +
      todayHistory.filter((h) => h.registrationType === 'ONLINE').length;
    const hospitalCount =
      activeToday.filter((t) => t.registrationType === 'HOSPITAL').length +
      todayHistory.filter((h) => h.registrationType === 'HOSPITAL').length;

    return {
      totalRegistered: activeToday.length + todayHistory.length,
      waiting,
      serving,
      completed,
      cancelled,
      onlineCount,
      hospitalCount,
    };
  }

  // --- Atomic Patient Registration (ONLINE & HOSPITAL sharing one sequential 3-digit daily counter) ---
  public async registerPatient(input: {
    patientName: string;
    mobileNumber: string;
    age: number;
    doctorId: string;
    department?: string;
    registrationDate?: string;
    registrationType: RegistrationType;
    isDemo?: boolean;
    fcmToken?: string;
  }): Promise<{ token: PatientToken; smsRecord: SmsNotificationRecord; pushRecord?: PushNotificationRecord }> {
    // Phase 1: Atomic serialized token allocation (prevents duplicate tokens during simultaneous registrations)
    const { token, doctorId } = await this.withTokenTransaction(() => {
      this.ensureCurrentHospitalDay();
      const doctor = this.state.doctors.find((d) => d.id === input.doctorId && d.active);
      if (!doctor) {
        throw new Error('Selected doctor is not available or inactive.');
      }

      const normalizedMobile = input.mobileNumber.replace(/[^\d+]/g, '');
      const today = this.getCurrentHospitalDate();
      const regDate =
        input.registrationDate && /^\d{4}-\d{2}-\d{2}$/.test(input.registrationDate)
          ? input.registrationDate
          : today;

      if (regDate < today) {
        throw new Error(`Registration date cannot be earlier than today’s hospital date (${today}).`);
      }

      // Prevent duplicate active registration for same mobile + doctor + date
      const existingActive = this.state.tokens.find(
        (t) =>
          t.doctorId === doctor.id &&
          t.registrationDate === regDate &&
          t.mobileNumber.replace(/\D/g, '').slice(-10) === normalizedMobile.replace(/\D/g, '').slice(-10) &&
          (t.status === 'WAITING' || t.status === 'SERVING'),
      );

      if (existingActive) {
        throw new Error(
          `A live token (${existingActive.tokenNumber}) is already active for this mobile number with ${doctor.name} on ${regDate}.`,
        );
      }

      // Generate strictly sequential 3-digit hospital-wide daily token (001, 002, 003...)
      // Shared across BOTH ONLINE and HOSPITAL registrations; never reuses completed/cancelled numbers.
      if (!this.state.dailyTokenCounters) {
        this.state.dailyTokenCounters = {};
      }
      let nextSeq = this.getHighestSequentialForDate(regDate) + 1;
      let finalTokenNumber = formatSequentialTokenNumber(nextSeq);

      // Defensive uniqueness guarantee across active tokens and historical archive for the same date
      while (
        this.state.tokens.some(
          (t) => t.registrationDate === regDate && t.tokenNumber === finalTokenNumber,
        ) ||
        this.state.patientHistory.some(
          (h) => h.archiveDate === regDate && h.tokenNumber === finalTokenNumber,
        )
      ) {
        nextSeq += 1;
        finalTokenNumber = formatSequentialTokenNumber(nextSeq);
      }

      this.state.dailyTokenCounters[regDate] = nextSeq;

      const createdToken: PatientToken = {
        id: crypto.randomUUID(),
        tokenNumber: finalTokenNumber,
        tokenSeq: nextSeq,
        patientName: input.patientName.trim(),
        mobileNumber: normalizedMobile,
        age: input.age,
        doctorId: doctor.id,
        doctorName: doctor.name,
        department: doctor.department,
        registrationDate: regDate,
        registrationType: input.registrationType,
        status: 'WAITING',
        patientsAhead: 0,
        estimatedWaitMinutes: 0,
        createdAt: new Date().toISOString(),
        reminderSmsSent: false,
        confirmationSmsStatus: 'QUEUED',
        isDemo: input.isDemo,
      };

      this.state.tokens.push(createdToken);
      this.recalculateDoctorQueue(doctor.id);
      this.persistState();
      return { token: createdToken, doctorId: doctor.id };
    });

    // Phase 2: Build and dispatch Registration Confirmation SMS immediately after token generation
    const existingRegSms = this.state.notifications.find(
      (n) => n.tokenId === token.id && n.type === 'REGISTRATION_CONFIRMATION',
    );
    if (existingRegSms) {
      return { token, smsRecord: existingRegSms };
    }

    const message = buildRegistrationSmsText({
      patientName: token.patientName,
      tokenNumber: token.tokenNumber,
      doctorName: token.doctorName,
      estimatedWaitMinutes: token.estimatedWaitMinutes,
    });

    let smsResult: {
      status: PatientToken['confirmationSmsStatus'];
      provider: 'mock' | 'fast2sms' | 'msg91';
      requestId?: string;
      gatewayResponse?: string;
      errorMessage?: string;
      missingConfigFields?: string[];
      sentAt?: string;
    };

    try {
      if (input.isDemo) {
        const demoId = `DEMO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        smsResult = {
          status: 'DEMO_SENT',
          provider: 'mock',
          requestId: demoId,
          gatewayResponse: 'DEMONSTRATION MODE - NO REAL SMS DELIVERED',
          sentAt: new Date().toISOString(),
        };
      } else {
        smsResult = await dispatchNormalSms({
          mobileNumber: token.mobileNumber,
          message,
          type: 'REGISTRATION_CONFIRMATION',
          smsEnabled: this.state.settings.smsEnabled,
          smsProvider: this.state.settings.smsProvider || 'mock',
          templateVars: {
            patientName: token.patientName,
            tokenNumber: token.tokenNumber,
            doctorName: token.doctorName,
            waitingTime: formatWaitDurationLabel(token.estimatedWaitMinutes),
          },
        });
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Unexpected error dispatching registration SMS.';
      console.error('[SMS] Registration dispatch error:', {
        tokenNumber: token.tokenNumber,
        registrationType: token.registrationType,
        errorMessage,
      });
      smsResult = {
        status: 'FAILED',
        provider: getSmsConfigStatus(
          this.state.settings.smsEnabled,
          this.state.settings.smsProvider || 'mock',
        ).provider,
        errorMessage,
      };
    }

    token.confirmationSmsStatus = smsResult.status;

    const smsRecord: SmsNotificationRecord = {
      id: crypto.randomUUID(),
      tokenId: token.id,
      tokenNumber: token.tokenNumber,
      patientName: token.patientName,
      mobileNumber: token.mobileNumber,
      doctorName: token.doctorName,
      type: 'REGISTRATION_CONFIRMATION',
      provider: smsResult.provider,
      message,
      status: smsResult.status,
      requestId: smsResult.requestId,
      gatewayResponse: smsResult.gatewayResponse,
      errorMessage: smsResult.errorMessage,
      missingConfigFields: smsResult.missingConfigFields,
      attempts: 1,
      createdAt: new Date().toISOString(),
      sentAt: smsResult.sentAt,
      isDemo: input.isDemo,
    };

    this.state.notifications.unshift(smsRecord);
    this.persistState();

    // Phase 2.5: If the patient opted into Chrome FCM push during online registration, bind token before pushing
    if (input.fcmToken && typeof input.fcmToken === 'string') {
      const cleanedFcm = input.fcmToken.trim();
      if (
        cleanedFcm.length >= 20 &&
        cleanedFcm.length <= 512 &&
        /^[A-Za-z0-9:_\-.~+/=]+$/.test(cleanedFcm)
      ) {
        if (!this.state.fcmSubscriptions) {
          this.state.fcmSubscriptions = {};
        }
        const existingTokens = this.state.fcmSubscriptions[token.id] || [];
        if (!existingTokens.includes(cleanedFcm)) {
          this.state.fcmSubscriptions[token.id] = [...existingTokens, cleanedFcm].slice(-5);
          this.persistState();
          void syncFcmSubscriptionToFirestore({
            tokenId: token.id,
            tokenNumber: token.tokenNumber,
            registrationDate: token.registrationDate,
            deviceTokens: this.state.fcmSubscriptions[token.id],
          });
        }
      }
    }

    // Phase 3: Dispatch no-cost FCM Push Notification for registration confirmation
    const pushRecord = await this.dispatchPushForToken(token, 'REGISTRATION_CONFIRMATION');

    this.emit('queue_updated', { doctorId, action: 'REGISTER', tokenNumber: token.tokenNumber });
    this.emit('sms_updated', {
      notificationId: smsRecord.id,
      pushNotificationId: pushRecord.id,
      tokenNumber: token.tokenNumber,
      status: smsRecord.status,
    });

    return { token, smsRecord, pushRecord };
  }

  // --- Atomic NEXT CALL ---
  public async nextCallForDoctor(doctorId: string): Promise<{
    calledToken: PatientToken | null;
    completedPrevious: PatientToken | null;
    doctor: Doctor;
  }> {
    this.ensureCurrentHospitalDay();
    const doctor = this.state.doctors.find((d) => d.id === doctorId);
    if (!doctor) {
      throw new Error('Doctor not found.');
    }

    if (this.doctorLocks.has(doctorId)) {
      throw new Error('Another NEXT CALL operation is already in progress for this doctor.');
    }

    this.doctorLocks.add(doctorId);
    try {
      const today = this.getCurrentHospitalDate();
      const doctorTokens = this.state.tokens
        .filter((t) => t.doctorId === doctorId && t.registrationDate === today)
        .sort((a, b) => a.tokenSeq - b.tokenSeq);

      const currentlyServing = doctorTokens.find((t) => t.status === 'SERVING') || null;
      const nextWaiting = doctorTokens.find((t) => t.status === 'WAITING') || null;

      if (!nextWaiting) {
        return { calledToken: null, completedPrevious: null, doctor };
      }

      const now = new Date().toISOString();

      if (currentlyServing) {
        currentlyServing.status = 'COMPLETED';
        currentlyServing.completedAt = now;
        currentlyServing.patientsAhead = 0;
        currentlyServing.estimatedWaitMinutes = 0;
        currentlyServing.reminderScheduledFor = undefined;
        // Move previously serving patient immediately into Patient History & remove from active queue
        this.archiveTokenToHistory(currentlyServing, 'COMPLETED', now);
        this.state.tokens = this.state.tokens.filter((t) => t.id !== currentlyServing.id);
      }

      nextWaiting.status = 'SERVING';
      nextWaiting.calledAt = now;
      doctor.buzzerSequence += 1;
      doctor.updatedAt = now;

      this.recalculateDoctorQueue(doctorId);

      // Trigger buzzer status update on any ESP32 assigned to this doctor
      for (const dev of this.state.deviceStatus) {
        if (dev.doctorId === doctorId) {
          dev.currentToken = nextWaiting.tokenNumber;
          dev.buzzerTriggerCount += 1;
          dev.buzzerSequence = doctor.buzzerSequence;
          dev.lastBuzzerAt = now;
        }
      }

      this.persistState();

      // Trigger TOKEN_CALLED push notification (FCM) + simulated Demo SMS (no paid SMS)
      void this.triggerTokenCalledNotifications(nextWaiting, doctor);

      this.emit('queue_updated', {
        doctorId,
        action: 'NEXT_CALL',
        tokenNumber: nextWaiting.tokenNumber,
        buzzerSequence: doctor.buzzerSequence,
      });

      // Immediately evaluate if any waiting patient moved into the <=5 minute reminder window
      void this.runFiveMinuteReminderCheck();

      return { calledToken: nextWaiting, completedPrevious: currentlyServing, doctor };
    } finally {
      this.doctorLocks.delete(doctorId);
    }
  }

  // --- FCM Push Notification Helpers & Token-Called Trigger ---
  public async dispatchPushForToken(
    token: PatientToken,
    eventType: PushEventType,
  ): Promise<PushNotificationRecord> {
    if (!this.state.pushNotifications) {
      this.state.pushNotifications = [];
    }
    if (!this.state.fcmSubscriptions) {
      this.state.fcmSubscriptions = {};
    }

    const doctor = this.state.doctors.find((d) => d.id === token.doctorId);
    const roomNumber = doctor?.roomNumber || 'OPD';
    const queuePosition = token.status === 'SERVING' ? 0 : token.patientsAhead + 1;
    const { title, body } = buildPushMessageContent({
      eventType,
      patientName: token.patientName,
      tokenNumber: token.tokenNumber,
      doctorName: token.doctorName,
      roomNumber,
      queuePosition,
      estimatedWaitMinutes: token.estimatedWaitMinutes,
    });

    const notificationId = crypto.randomUUID();
    const deviceTokens = this.state.fcmSubscriptions[token.id] || [];

    const result = await dispatchFcmPushNotification({
      notificationId,
      eventType,
      tokenNumber: token.tokenNumber,
      deviceTokens,
      title,
      body,
      trackingPath: `/?token=${encodeURIComponent(token.tokenNumber)}`,
    });

    const record: PushNotificationRecord = {
      id: notificationId,
      tokenId: token.id,
      tokenNumber: token.tokenNumber,
      patientName: token.patientName,
      doctorName: token.doctorName,
      roomNumber,
      eventType,
      channel: 'FCM',
      title,
      body,
      status: result.status,
      fcmMessageId: result.fcmMessageId,
      deviceCount: result.deviceCount,
      acceptedCount: result.acceptedCount,
      failedCount: result.failedCount,
      missingConfigFields: result.missingConfigFields,
      errorMessage: result.errorMessage,
      note: result.note,
      createdAt: new Date().toISOString(),
      sentAt: result.sentAt,
    };

    // Automatically prune dead/unregistered browser FCM tokens returned by Firebase
    if (result.invalidTokens && result.invalidTokens.length > 0) {
      const invalidSet = new Set(result.invalidTokens);
      this.state.fcmSubscriptions[token.id] = (this.state.fcmSubscriptions[token.id] || []).filter(
        (t) => !invalidSet.has(t),
      );
      void syncFcmSubscriptionToFirestore({
        tokenId: token.id,
        tokenNumber: token.tokenNumber,
        registrationDate: token.registrationDate,
        deviceTokens: this.state.fcmSubscriptions[token.id],
      });
    }

    this.state.pushNotifications.unshift(record);
    this.persistState();
    void syncPushAuditToFirestore({
      id: record.id,
      tokenId: record.tokenId,
      tokenNumber: record.tokenNumber,
      eventType: record.eventType,
      status: record.status,
      fcmMessageId: record.fcmMessageId,
      createdAt: record.createdAt,
    });
    this.emit('sms_updated', {
      pushNotificationId: record.id,
      tokenNumber: token.tokenNumber,
      eventType,
      pushStatus: record.status,
    });
    return record;
  }

  private async triggerTokenCalledNotifications(token: PatientToken, doctor: Doctor): Promise<void> {
    // 1. Dispatch free Firebase Cloud Messaging (FCM) push alert
    try {
      await this.dispatchPushForToken(token, 'TOKEN_CALLED');
    } catch (err) {
      console.error('[FCM] Token called push dispatch error:', {
        tokenNumber: token.tokenNumber,
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }

    // 2. When SMS is in mock/demo mode, also record a simulated TOKEN_CALLED demo SMS (never sends paid SMS)
    const activeProvider = this.state.settings.smsProvider || 'mock';
    if (activeProvider === 'mock') {
      const alreadyLogged = this.state.notifications.some(
        (n) => n.tokenId === token.id && n.type === 'TOKEN_CALLED',
      );
      if (!alreadyLogged) {
        const message = buildTokenCalledSmsText({
          patientName: token.patientName,
          tokenNumber: token.tokenNumber,
          doctorName: token.doctorName,
          roomNumber: doctor.roomNumber || 'OPD',
        });
        const smsResult = await dispatchNormalSms({
          mobileNumber: token.mobileNumber,
          message,
          type: 'TOKEN_CALLED',
          smsEnabled: false,
          smsProvider: 'mock',
          templateVars: {
            patientName: token.patientName,
            tokenNumber: token.tokenNumber,
            doctorName: token.doctorName,
          },
        });
        const smsRecord: SmsNotificationRecord = {
          id: crypto.randomUUID(),
          tokenId: token.id,
          tokenNumber: token.tokenNumber,
          patientName: token.patientName,
          mobileNumber: token.mobileNumber,
          doctorName: token.doctorName,
          type: 'TOKEN_CALLED',
          provider: smsResult.provider,
          message,
          status: smsResult.status,
          requestId: smsResult.requestId,
          gatewayResponse: smsResult.gatewayResponse,
          attempts: 1,
          createdAt: new Date().toISOString(),
          sentAt: smsResult.sentAt,
          isDemo: token.isDemo,
        };
        this.state.notifications.unshift(smsRecord);
        this.persistState();
        this.emit('sms_updated', {
          notificationId: smsRecord.id,
          tokenNumber: token.tokenNumber,
          status: smsRecord.status,
        });
      }
    }
  }

  public async subscribeFcmToken(
    lookupRaw: string,
    fcmTokenRaw: string,
  ): Promise<{
    tokenId: string;
    tokenNumber: string;
    subscribedDeviceCount: number;
    confirmationPushStatus?: PushNotificationRecord['status'];
  }> {
    this.ensureCurrentHospitalDay();
    const fcmToken = fcmTokenRaw.trim();
    if (fcmToken.length < 20 || fcmToken.length > 512 || !/^[A-Za-z0-9:_\-.~+/=]+$/.test(fcmToken)) {
      throw new Error('Invalid FCM device token format.');
    }

    const lookup = lookupRaw.trim().toUpperCase();
    const paddedLookup = /^\d{1,3}$/.test(lookup) ? lookup.padStart(3, '0') : lookup;
    const activeToday = this.getActiveQueueTokensForToday();
    const token = activeToday.find(
      (t) =>
        t.id.toUpperCase() === lookup ||
        t.tokenNumber.toUpperCase() === lookup ||
        t.tokenNumber.toUpperCase() === paddedLookup,
    );
    if (!token) {
      throw new Error('Active queue token not found for push subscription.');
    }

    if (!this.state.fcmSubscriptions) {
      this.state.fcmSubscriptions = {};
    }
    const existing = this.state.fcmSubscriptions[token.id] || [];
    if (!existing.includes(fcmToken)) {
      this.state.fcmSubscriptions[token.id] = [...existing, fcmToken].slice(-5);
      this.persistState();
      void syncFcmSubscriptionToFirestore({
        tokenId: token.id,
        tokenNumber: token.tokenNumber,
        registrationDate: token.registrationDate,
        deviceTokens: this.state.fcmSubscriptions[token.id],
      });
      this.emit('sms_updated', { tokenNumber: token.tokenNumber, action: 'FCM_SUBSCRIBED' });
    }

    // If real FCM server config is active and no registration confirmation push was accepted yet,
    // immediately send the registration confirmation push to this newly subscribed Chrome device.
    let confirmationPushStatus: PushNotificationRecord['status'] | undefined;
    if (getFcmConfigStatus().serverConfigured) {
      const alreadyConfirmed = (this.state.pushNotifications || []).some(
        (p) =>
          p.tokenId === token.id &&
          p.eventType === 'REGISTRATION_CONFIRMATION' &&
          (p.status === 'FCM_ACCEPTED' || p.status === 'FCM_DELIVERED_CONFIRMED'),
      );
      if (!alreadyConfirmed) {
        const pushRec = await this.dispatchPushForToken(token, 'REGISTRATION_CONFIRMATION');
        confirmationPushStatus = pushRec.status;
      }
    }

    return {
      tokenId: token.id,
      tokenNumber: token.tokenNumber,
      subscribedDeviceCount: this.state.fcmSubscriptions[token.id].length,
      confirmationPushStatus,
    };
  }

  public confirmPushDelivery(notificationId: string): PushNotificationRecord | null {
    const record = (this.state.pushNotifications || []).find((p) => p.id === notificationId);
    if (!record) return null;
    if (record.status !== 'FCM_DELIVERED_CONFIRMED') {
      record.status = 'FCM_DELIVERED_CONFIRMED';
      record.confirmedDeliveredAt = new Date().toISOString();
      record.note = 'Delivery confirmed by patient browser/device.';
      this.persistState();
      void syncPushAuditToFirestore({
        id: record.id,
        tokenId: record.tokenId,
        tokenNumber: record.tokenNumber,
        eventType: record.eventType,
        status: record.status,
        fcmMessageId: record.fcmMessageId,
        createdAt: record.createdAt,
        confirmedDeliveredAt: record.confirmedDeliveredAt,
      });
      this.emit('sms_updated', { pushNotificationId: record.id, pushStatus: record.status });
    }
    return record;
  }

  public async sendPushForToken(
    tokenId: string,
    eventType: PushEventType,
  ): Promise<PushNotificationRecord> {
    const token = this.state.tokens.find((t) => t.id === tokenId);
    if (!token) {
      throw new Error('Token not found in today’s active queue.');
    }
    return this.dispatchPushForToken(token, eventType);
  }

  // --- Mark Token Completed ---
  // Immediately removes the patient from active waiting/serving queue and archives into Patient History.
  public async markTokenCompleted(tokenId: string): Promise<PatientToken> {
    this.ensureCurrentHospitalDay();
    const token = this.state.tokens.find((t) => t.id === tokenId);
    if (!token) throw new Error('Token not found in active queue.');
    if (token.status !== 'SERVING') {
      throw new Error(`Only a SERVING token can be marked as completed (current status: ${token.status}).`);
    }

    if (this.doctorLocks.has(token.doctorId)) {
      throw new Error('Doctor queue is currently locked. Please retry.');
    }

    this.doctorLocks.add(token.doctorId);
    try {
      const now = new Date().toISOString();
      token.status = 'COMPLETED';
      token.completedAt = now;
      token.patientsAhead = 0;
      token.estimatedWaitMinutes = 0;
      token.reminderScheduledFor = undefined;

      // Move to Patient History and remove immediately from active queue
      this.archiveTokenToHistory(token, 'COMPLETED', now);
      this.state.tokens = this.state.tokens.filter((t) => t.id !== token.id);

      this.recalculateDoctorQueue(token.doctorId);
      this.persistState();
      this.emit('queue_updated', { doctorId: token.doctorId, action: 'COMPLETED', tokenNumber: token.tokenNumber });
      void this.runFiveMinuteReminderCheck();
      return token;
    } finally {
      this.doctorLocks.delete(token.doctorId);
    }
  }

  // --- Cancel Token ---
  // Immediately removes the cancelled patient from the active queue, moves them into Patient History,
  // and recalculates waiting times for remaining patients.
  public async cancelToken(tokenId: string): Promise<PatientToken> {
    this.ensureCurrentHospitalDay();
    const token = this.state.tokens.find((t) => t.id === tokenId);
    if (!token) throw new Error('Token not found in active queue.');
    if (token.status === 'COMPLETED' || token.status === 'CANCELLED') {
      throw new Error(`Token ${token.tokenNumber} is already ${token.status}.`);
    }

    if (this.doctorLocks.has(token.doctorId)) {
      throw new Error('Doctor queue is currently locked. Please retry.');
    }

    this.doctorLocks.add(token.doctorId);
    try {
      const now = new Date().toISOString();
      token.status = 'CANCELLED';
      token.cancelledAt = now;
      token.patientsAhead = 0;
      token.estimatedWaitMinutes = 0;
      token.reminderScheduledFor = undefined;

      // Move to Patient History and remove immediately from active queue
      this.archiveTokenToHistory(token, 'CANCELLED', now);
      this.state.tokens = this.state.tokens.filter((t) => t.id !== token.id);

      this.recalculateDoctorQueue(token.doctorId);
      this.persistState();
      this.emit('queue_updated', { doctorId: token.doctorId, action: 'CANCELLED', tokenNumber: token.tokenNumber });
      void this.runFiveMinuteReminderCheck();
      return token;
    } finally {
      this.doctorLocks.delete(token.doctorId);
    }
  }

  // --- Five-Minute Reminder SMS Scheduler ---
  public async runFiveMinuteReminderCheck(): Promise<number> {
    this.ensureCurrentHospitalDay();
    const today = this.getCurrentHospitalDate();
    let sentCount = 0;
    const nowMs = Date.now();

    for (const doctor of this.state.doctors) {
      const doctorTokens = this.state.tokens
        .filter((t) => t.doctorId === doctor.id && t.registrationDate === today)
        .sort((a, b) => a.tokenSeq - b.tokenSeq);

      const servingToken = doctorTokens.find((t) => t.status === 'SERVING') || null;
      const waitingTokens = doctorTokens.filter((t) => t.status === 'WAITING');

      // Calculate remaining time in current consultation if serving
      let currentServingRemainingMin = 0;
      if (servingToken && servingToken.calledAt) {
        const elapsedMin = (nowMs - new Date(servingToken.calledAt).getTime()) / 60_000;
        currentServingRemainingMin = Math.max(0, doctor.avgConsultationMinutes - elapsedMin);
      }

      for (let idx = 0; idx < waitingTokens.length; idx++) {
        const token = waitingTokens[idx];
        // Prevent duplicate reminders across both live and demo tokens
        if (token.reminderSmsSent) continue;
        const hasExistingReminder = this.state.notifications.some(
          (n) =>
            n.tokenId === token.id &&
            n.type === 'FIVE_MINUTE_REMINDER' &&
            (n.status === 'SENT' || n.status === 'DEMO_SENT'),
        );
        if (hasExistingReminder) {
          token.reminderSmsSent = true;
          continue;
        }

        const dynamicRemainingMin =
          (servingToken ? currentServingRemainingMin : 0) + idx * doctor.avgConsultationMinutes;

        // Trigger simulated/live 5-minute reminder when patient is approximately <= 5 minutes away
        const isEligible =
          (servingToken && idx === 0 && dynamicRemainingMin <= 5) ||
          (token.estimatedWaitMinutes > 0 && token.estimatedWaitMinutes <= 5);

        if (isEligible) {
          // Lock reminder flag immediately to prevent duplicate reminders
          token.reminderSmsSent = true;
          token.reminderScheduledFor = undefined;

          const message = buildReminderSmsText({
            patientName: token.patientName,
            tokenNumber: token.tokenNumber,
            doctorName: token.doctorName,
          });

          const smsResult = await dispatchNormalSms({
            mobileNumber: token.mobileNumber,
            message,
            type: 'FIVE_MINUTE_REMINDER',
            smsEnabled: this.state.settings.smsEnabled,
            smsProvider: this.state.settings.smsProvider || 'mock',
            templateVars: {
              patientName: token.patientName,
              tokenNumber: token.tokenNumber,
              doctorName: token.doctorName,
            },
          });

          const record: SmsNotificationRecord = {
            id: crypto.randomUUID(),
            tokenId: token.id,
            tokenNumber: token.tokenNumber,
            patientName: token.patientName,
            mobileNumber: token.mobileNumber,
            doctorName: token.doctorName,
            type: 'FIVE_MINUTE_REMINDER',
            provider: smsResult.provider,
            message,
            status: smsResult.status,
            requestId: smsResult.requestId,
            gatewayResponse: smsResult.gatewayResponse,
            errorMessage: smsResult.errorMessage,
            missingConfigFields: smsResult.missingConfigFields,
            attempts: 1,
            createdAt: new Date().toISOString(),
            sentAt: smsResult.sentAt,
          };

          this.state.notifications.unshift(record);
          await this.dispatchPushForToken(token, 'FIVE_MINUTE_REMINDER');
          sentCount += 1;
        }
      }
    }

    if (sentCount > 0) {
      this.persistState();
      this.emit('sms_updated', { sentCount });
    }

    return sentCount;
  }

  public async sendSmsForToken(
    tokenId: string,
    type: 'REGISTRATION_CONFIRMATION' | 'FIVE_MINUTE_REMINDER',
  ): Promise<SmsNotificationRecord> {
    const token = this.state.tokens.find((t) => t.id === tokenId);
    if (!token) {
      throw new Error('Token not found in today’s active queue.');
    }

    // Strict duplicate notification guards (registration confirmation + 5-minute reminder)
    if (type === 'REGISTRATION_CONFIRMATION') {
      const alreadyConfirmed = this.state.notifications.some(
        (n) =>
          n.tokenId === token.id &&
          n.type === 'REGISTRATION_CONFIRMATION' &&
          (n.status === 'SENT' || n.status === 'DEMO_SENT'),
      );
      if (alreadyConfirmed) {
        throw new Error(
          `A registration confirmation SMS has already been sent/simulated for token ${token.tokenNumber}. Duplicate notifications are prevented.`,
        );
      }
    }

    if (type === 'FIVE_MINUTE_REMINDER') {
      const alreadyReminded =
        token.reminderSmsSent ||
        this.state.notifications.some(
          (n) =>
            n.tokenId === token.id &&
            n.type === 'FIVE_MINUTE_REMINDER' &&
            (n.status === 'SENT' || n.status === 'DEMO_SENT'),
        );
      if (alreadyReminded) {
        throw new Error(
          `A 5-minute reminder notification has already been generated for token ${token.tokenNumber}. Duplicate reminders are prevented.`,
        );
      }
      // Lock immediately to prevent concurrent duplicate reminder calls
      token.reminderSmsSent = true;
      token.reminderScheduledFor = undefined;
    }

    const message =
      type === 'REGISTRATION_CONFIRMATION'
        ? buildRegistrationSmsText({
            patientName: token.patientName,
            tokenNumber: token.tokenNumber,
            doctorName: token.doctorName,
            estimatedWaitMinutes: token.estimatedWaitMinutes,
          })
        : buildReminderSmsText({
            patientName: token.patientName,
            tokenNumber: token.tokenNumber,
            doctorName: token.doctorName,
          });

    const smsResult = await dispatchNormalSms({
      mobileNumber: token.mobileNumber,
      message,
      type,
      smsEnabled: this.state.settings.smsEnabled,
      smsProvider: this.state.settings.smsProvider || 'mock',
      templateVars: {
        patientName: token.patientName,
        tokenNumber: token.tokenNumber,
        doctorName: token.doctorName,
        waitingTime:
          type === 'REGISTRATION_CONFIRMATION'
            ? formatWaitDurationLabel(token.estimatedWaitMinutes)
            : undefined,
      },
    });

    if (type === 'REGISTRATION_CONFIRMATION') {
      token.confirmationSmsStatus = smsResult.status;
    }

    const record: SmsNotificationRecord = {
      id: crypto.randomUUID(),
      tokenId: token.id,
      tokenNumber: token.tokenNumber,
      patientName: token.patientName,
      mobileNumber: token.mobileNumber,
      doctorName: token.doctorName,
      type,
      provider: smsResult.provider,
      message,
      status: smsResult.status,
      requestId: smsResult.requestId,
      gatewayResponse: smsResult.gatewayResponse,
      errorMessage: smsResult.errorMessage,
      missingConfigFields: smsResult.missingConfigFields,
      attempts: 1,
      createdAt: new Date().toISOString(),
      sentAt: smsResult.sentAt,
    };

    this.state.notifications.unshift(record);
    this.persistState();
    await this.dispatchPushForToken(token, type);
    this.emit('sms_updated', { notificationId: record.id });
    return record;
  }

  public async retrySmsNotification(notificationId: string): Promise<SmsNotificationRecord> {
    const record = this.state.notifications.find((n) => n.id === notificationId);
    if (!record) throw new Error('SMS notification record not found.');
    if (record.status === 'SENT') {
      throw new Error('This SMS request was already accepted by the SMS provider.');
    }

    const token = this.state.tokens.find((t) => t.id === record.tokenId);
    const result = await dispatchNormalSms({
      mobileNumber: record.mobileNumber,
      message: record.message,
      type: record.type,
      smsEnabled: this.state.settings.smsEnabled,
      smsProvider: this.state.settings.smsProvider || 'mock',
      templateVars: {
        patientName: record.patientName,
        tokenNumber: record.tokenNumber,
        doctorName: record.doctorName,
        waitingTime: token ? formatWaitDurationLabel(token.estimatedWaitMinutes) : undefined,
      },
    });

    record.status = result.status;
    record.provider = result.provider;
    record.requestId = result.requestId || record.requestId;
    record.gatewayResponse = result.gatewayResponse;
    record.errorMessage = result.errorMessage;
    record.missingConfigFields = result.missingConfigFields;
    record.attempts += 1;
    record.sentAt = result.sentAt;

    if (token && record.type === 'REGISTRATION_CONFIRMATION') {
      token.confirmationSmsStatus = result.status;
    }

    this.persistState();
    this.emit('sms_updated', { notificationId: record.id });
    return record;
  }

  // --- Doctor Management CRUD ---
  public createDoctor(input: {
    name: string;
    department: string;
    qualification: string;
    roomNumber: string;
    tokenPrefix: string;
    avgConsultationMinutes: number;
  }): Doctor {
    const cleanPrefix = input.tokenPrefix
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3);
    if (!cleanPrefix) throw new Error('Token prefix must contain 1–3 letters or numbers.');

    if (this.state.doctors.some((d) => d.active && d.tokenPrefix === cleanPrefix)) {
      throw new Error(`An active doctor already uses token prefix "${cleanPrefix}". Choose a distinct prefix.`);
    }

    const now = new Date().toISOString();
    const doctor: Doctor = {
      id: `doc-${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      department: input.department.trim(),
      qualification: input.qualification.trim() || 'MBBS, MD',
      roomNumber: input.roomNumber.trim() || 'OPD',
      tokenPrefix: cleanPrefix,
      avgConsultationMinutes: Math.max(5, Math.min(120, Math.round(input.avgConsultationMinutes))),
      active: true,
      dailyCounter: 0,
      buzzerSequence: 0,
      createdAt: now,
      updatedAt: now,
    };

    this.state.doctors.push(doctor);
    this.persistState();
    this.emit('doctors_updated', { doctorId: doctor.id });
    return doctor;
  }

  public updateDoctor(
    doctorId: string,
    patch: Partial<Pick<Doctor, 'name' | 'department' | 'qualification' | 'roomNumber' | 'avgConsultationMinutes' | 'active'>>,
  ): Doctor {
    const doctor = this.state.doctors.find((d) => d.id === doctorId);
    if (!doctor) throw new Error('Doctor not found.');

    if (patch.name !== undefined) doctor.name = patch.name.trim();
    if (patch.department !== undefined) doctor.department = patch.department.trim();
    if (patch.qualification !== undefined) doctor.qualification = patch.qualification.trim();
    if (patch.roomNumber !== undefined) doctor.roomNumber = patch.roomNumber.trim();
    if (patch.avgConsultationMinutes !== undefined) {
      doctor.avgConsultationMinutes = Math.max(5, Math.min(120, Math.round(patch.avgConsultationMinutes)));
    }
    if (patch.active !== undefined) doctor.active = Boolean(patch.active);
    doctor.updatedAt = new Date().toISOString();

    // Update doctorName/department on active tokens & recalculate wait times
    for (const token of this.state.tokens) {
      if (token.doctorId === doctor.id) {
        token.doctorName = doctor.name;
        token.department = doctor.department;
      }
    }

    this.recalculateDoctorQueue(doctor.id);
    this.persistState();
    this.emit('doctors_updated', { doctorId: doctor.id });
    this.emit('queue_updated', { doctorId: doctor.id, action: 'DURATION_UPDATED' });
    return doctor;
  }

  public deleteDoctor(doctorId: string): void {
    const idx = this.state.doctors.findIndex((d) => d.id === doctorId);
    if (idx === -1) throw new Error('Doctor not found.');

    const hasActivePatients = this.state.tokens.some(
      (t) => t.doctorId === doctorId && (t.status === 'WAITING' || t.status === 'SERVING'),
    );
    if (hasActivePatients) {
      throw new Error('Cannot delete a doctor who has active WAITING or SERVING patients. Complete or cancel them first.');
    }

    this.state.doctors.splice(idx, 1);
    this.state.deviceStatus = this.state.deviceStatus.filter((d) => d.doctorId !== doctorId);
    this.persistState();
    this.emit('doctors_updated', { doctorId });
  }

  // --- ESP32 Hardware Sync ---
  public registerOrHeartbeatEsp32(params: {
    deviceId: string;
    doctorId?: string;
    ipAddress?: string;
    wifiRssi?: number;
    firmwareVersion?: string;
    isSimulated?: boolean;
  }): Esp32DeviceStatus {
    const cleanDeviceId = params.deviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'ESP32-OPD-01';
    let dev = this.state.deviceStatus.find((d) => d.deviceId === cleanDeviceId);

    const targetDoctor =
      this.state.doctors.find((d) => d.id === (params.doctorId || dev?.doctorId)) ||
      this.state.doctors.find((d) => d.active) ||
      this.state.doctors[0];

    const now = new Date().toISOString();
    const activeToday = this.getActiveQueueTokensForToday();
    const servingToken = targetDoctor
      ? activeToday.find((t) => t.doctorId === targetDoctor.id && t.status === 'SERVING')
      : undefined;
    const waitingCount = targetDoctor
      ? activeToday.filter((t) => t.doctorId === targetDoctor.id && t.status === 'WAITING').length
      : 0;

    if (!dev) {
      dev = {
        deviceId: cleanDeviceId,
        label: targetDoctor ? `${targetDoctor.roomNumber} Display & Buzzer` : `${cleanDeviceId} Unit`,
        doctorId: targetDoctor?.id || '',
        doctorName: targetDoctor?.name || 'Unassigned',
        roomNumber: targetDoctor?.roomNumber || 'OPD',
        online: true,
        lastHeartbeatAt: now,
        ipAddress: params.ipAddress || null,
        wifiRssi: typeof params.wifiRssi === 'number' ? params.wifiRssi : -54,
        currentToken: servingToken?.tokenNumber || '---',
        waitingCount,
        buzzerTriggerCount: 0,
        buzzerSequence: targetDoctor?.buzzerSequence || 0,
        lastBuzzerAt: null,
        firmwareVersion: params.firmwareVersion || '1.0.0',
        isSimulated: params.isSimulated,
      };
      this.state.deviceStatus.push(dev);
    } else {
      if (targetDoctor) {
        dev.doctorId = targetDoctor.id;
        dev.doctorName = targetDoctor.name;
        dev.roomNumber = targetDoctor.roomNumber;
        dev.buzzerSequence = targetDoctor.buzzerSequence;
      }
      dev.online = true;
      dev.lastHeartbeatAt = now;
      if (params.ipAddress) dev.ipAddress = params.ipAddress;
      if (typeof params.wifiRssi === 'number') dev.wifiRssi = params.wifiRssi;
      if (params.firmwareVersion) dev.firmwareVersion = params.firmwareVersion;
      dev.currentToken = servingToken?.tokenNumber || '---';
      dev.waitingCount = waitingCount;
      if (params.isSimulated !== undefined) dev.isSimulated = params.isSimulated;
    }

    this.persistState();
    this.emit('esp32_updated', { deviceId: dev.deviceId });
    return dev;
  }

  public assignEsp32Doctor(deviceId: string, doctorId: string): Esp32DeviceStatus {
    const dev = this.state.deviceStatus.find((d) => d.deviceId === deviceId);
    if (!dev) throw new Error('ESP32 device not found.');
    const doctor = this.state.doctors.find((d) => d.id === doctorId);
    if (!doctor) throw new Error('Doctor not found.');

    dev.doctorId = doctor.id;
    dev.doctorName = doctor.name;
    dev.roomNumber = doctor.roomNumber;
    dev.label = `${doctor.roomNumber} Display & Buzzer`;
    this.recalculateDoctorQueue(doctor.id);
    this.persistState();
    this.emit('esp32_updated', { deviceId: dev.deviceId });
    return dev;
  }

  // --- Automatic & Manual Daily Queue Reset ---
  public runDailyQueueReset(triggeredBy: 'AUTOMATIC_SCHEDULE' | 'ADMIN_MANUAL'): DailyQueueArchiveSummary {
    const today = this.getCurrentHospitalDate();
    const now = new Date().toISOString();

    for (const token of this.state.tokens) {
      const finalStatus: ArchivedPatientRecord['finalStatus'] =
        token.status === 'COMPLETED' || token.status === 'CANCELLED'
          ? token.status
          : this.state.settings.unattendedPolicy;
      this.archiveTokenToHistory(token, finalStatus, now);
    }

    const todayRecords = this.state.patientHistory.filter((h) => h.archiveDate === today);
    const completedCount = todayRecords.filter((r) => r.finalStatus === 'COMPLETED').length;
    const cancelledCount = todayRecords.filter((r) => r.finalStatus === 'CANCELLED').length;
    const archivedWaitingCount = todayRecords.filter((r) => r.finalStatus === 'ARCHIVED_UNATTENDED').length;

    const summary: DailyQueueArchiveSummary = {
      id: crypto.randomUUID(),
      date: today,
      closedAt: now,
      totalRegistered: todayRecords.length,
      completedCount,
      cancelledCount,
      archivedWaitingCount,
      triggeredBy,
    };

    this.state.dailyQueueArchives.unshift(summary);
    // Clear active daily queue while preserving today's monotonic token counter so
    // completed/cancelled/archived numbers are never reused on the same day.
    // The counter resets to 001 automatically when the next hospital day begins in Asia/Kolkata.
    this.state.tokens = [];
    this.state.dailyTokenCounters[today] = this.getHighestSequentialForDate(today);
    for (const doctor of this.state.doctors) {
      doctor.dailyCounter = 0;
    }
    for (const dev of this.state.deviceStatus) {
      dev.currentToken = '---';
      dev.waitingCount = 0;
    }

    this.state.settings.lastResetDate = today;
    this.state.settings.activeQueueDate = today;
    this.persistState();
    this.emit('queue_updated', { action: 'DAILY_RESET', date: today });
    return summary;
  }

  public checkAutomaticDailyReset(): boolean {
    const rolledOver = this.ensureCurrentHospitalDay();
    if (!this.state.settings.autoDailyResetEnabled) return rolledOver;
    const today = this.getCurrentHospitalDate();
    if (this.state.settings.lastResetDate === today) return rolledOver;

    const currentHHMM = getCurrentTimeHHMMInTimezone(this.getHospitalTimezone());
    const activeToday = this.getActiveQueueTokensForToday();
    if (currentHHMM >= this.state.settings.closingTime && activeToday.length > 0) {
      this.runDailyQueueReset('AUTOMATIC_SCHEDULE');
      return true;
    }
    return rolledOver;
  }

  // --- Settings Update ---
  public updateSettings(patch: Partial<HospitalSettings>): HospitalSettings {
    if (patch.hospitalName !== undefined) {
      this.state.settings.hospitalName = patch.hospitalName.trim().slice(0, 100) || this.state.settings.hospitalName;
    }
    if (patch.hospitalTagline !== undefined) {
      this.state.settings.hospitalTagline = patch.hospitalTagline.trim().slice(0, 160);
    }
    if (patch.timezone !== undefined) {
      // Validate timezone
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: patch.timezone });
        this.state.settings.timezone = patch.timezone;
      } catch {
        throw new Error('Invalid IANA timezone identifier.');
      }
    }
    if (patch.closingTime !== undefined) {
      if (!/^\d{2}:\d{2}$/.test(patch.closingTime)) {
        throw new Error('Closing time must be in HH:mm 24-hour format.');
      }
      this.state.settings.closingTime = patch.closingTime;
    }
    if (patch.autoDailyResetEnabled !== undefined) {
      this.state.settings.autoDailyResetEnabled = Boolean(patch.autoDailyResetEnabled);
    }
    if (patch.unattendedPolicy !== undefined) {
      this.state.settings.unattendedPolicy =
        patch.unattendedPolicy === 'CANCELLED' ? 'CANCELLED' : 'ARCHIVED_UNATTENDED';
    }
    if (patch.smsEnabled !== undefined) {
      this.state.settings.smsEnabled = Boolean(patch.smsEnabled);
    }
    if (patch.smsProvider !== undefined) {
      if (patch.smsProvider === 'mock' || patch.smsProvider === 'fast2sms' || patch.smsProvider === 'msg91') {
        this.state.settings.smsProvider = patch.smsProvider;
      }
    }
    if (patch.demoModeActive !== undefined) {
      this.state.settings.demoModeActive = Boolean(patch.demoModeActive);
    }
    this.persistState();
    this.emit('settings_updated');
    return this.state.settings;
  }

  // --- Demonstration Mode (Sample Preview Data) ---
  public async loadDemonstrationData(): Promise<{ createdTokens: number }> {
    const activeDoctors = this.state.doctors.filter((d) => d.active);
    if (activeDoctors.length === 0) {
      throw new Error('Add at least one active doctor before loading demonstration data.');
    }

    const demoPatients: Array<{
      patientName: string;
      mobileNumber: string;
      age: number;
      docIndex: number;
      registrationType: RegistrationType;
    }> = [
      { patientName: 'Aarav Sharma', mobileNumber: '9876501101', age: 42, docIndex: 0, registrationType: 'ONLINE' },
      { patientName: 'Priya Menon', mobileNumber: '9876501102', age: 35, docIndex: 0, registrationType: 'HOSPITAL' },
      { patientName: 'Rohan Patil', mobileNumber: '9876501103', age: 58, docIndex: 0, registrationType: 'ONLINE' },
      { patientName: 'Divya Deshpande', mobileNumber: '9876501104', age: 51, docIndex: 0, registrationType: 'HOSPITAL' },
      { patientName: 'Sunita Rao', mobileNumber: '9876501105', age: 29, docIndex: 1, registrationType: 'ONLINE' },
      { patientName: 'Karthik Verma', mobileNumber: '9876501106', age: 47, docIndex: 1, registrationType: 'HOSPITAL' },
      { patientName: 'Neha Joshi', mobileNumber: '9876501107', age: 63, docIndex: 2, registrationType: 'HOSPITAL' },
      { patientName: 'Arjun Reddy', mobileNumber: '9876501108', age: 8, docIndex: 3, registrationType: 'ONLINE' },
    ];

    let created = 0;
    for (const p of demoPatients) {
      const doc = activeDoctors[p.docIndex % activeDoctors.length];
      try {
        await this.registerPatient({
          patientName: p.patientName,
          mobileNumber: p.mobileNumber,
          age: p.age,
          doctorId: doc.id,
          registrationType: p.registrationType,
          isDemo: true,
        });
        created += 1;
      } catch {
        // skip if already exists
      }
    }

    // Call first patients for first two doctors so SERVING & COMPLETED states are visible right away
    if (activeDoctors[0]) {
      await this.nextCallForDoctor(activeDoctors[0].id);
      await this.nextCallForDoctor(activeDoctors[0].id); // Moves first to COMPLETED, second to SERVING
      this.registerOrHeartbeatEsp32({
        deviceId: 'ESP32-OPD-01',
        doctorId: activeDoctors[0].id,
        ipAddress: '192.168.1.42',
        wifiRssi: -51,
        firmwareVersion: '1.0.0',
        isSimulated: true,
      });
    }
    if (activeDoctors[1]) {
      await this.nextCallForDoctor(activeDoctors[1].id);
      this.registerOrHeartbeatEsp32({
        deviceId: 'ESP32-OPD-02',
        doctorId: activeDoctors[1].id,
        ipAddress: '192.168.1.43',
        wifiRssi: -56,
        firmwareVersion: '1.0.0',
        isSimulated: true,
      });
    }

    // Add a demo 5-minute reminder preview entry & mark token.reminderSmsSent so it is never duplicated
    if (!this.state.notifications.some((n) => n.type === 'FIVE_MINUTE_REMINDER' && n.isDemo)) {
      const waitingSample = this.state.tokens.find((t) => t.status === 'WAITING');
      if (waitingSample) {
        waitingSample.reminderSmsSent = true;
        waitingSample.reminderScheduledFor = undefined;
        this.state.notifications.unshift({
          id: crypto.randomUUID(),
          tokenId: waitingSample.id,
          tokenNumber: waitingSample.tokenNumber,
          patientName: waitingSample.patientName,
          mobileNumber: waitingSample.mobileNumber,
          doctorName: waitingSample.doctorName,
          type: 'FIVE_MINUTE_REMINDER',
          provider: 'mock',
          requestId: `DEMO-SMS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          message: buildReminderSmsText({
            patientName: waitingSample.patientName,
            tokenNumber: waitingSample.tokenNumber,
            doctorName: waitingSample.doctorName,
          }),
          status: 'DISABLED_DEMO',
          errorMessage: 'Demo Mode sample reminder — no real SMS sent to any mobile phone.',
          gatewayResponse: 'DEMO MODE ONLY — No real SMS dispatched.',
          attempts: 1,
          createdAt: new Date().toISOString(),
          isDemo: true,
        });
      }
    }

    const tz = this.getHospitalTimezone();
    const yesterday = getOffsetDateInTimezone(tz, -1);
    const twoDaysAgo = getOffsetDateInTimezone(tz, -2);
    if (!this.state.patientHistory.some((h) => h.archiveDate === yesterday && h.isDemo)) {
      const doc0 = activeDoctors[0];
      const doc1 = activeDoctors[1] || activeDoctors[0];
      const doc2 = activeDoctors[2] || activeDoctors[0];
      this.state.patientHistory.push(
        {
          id: crypto.randomUUID(),
          archiveDate: yesterday,
          tokenNumber: '001',
          tokenSeq: 1,
          patientName: 'Suresh Gokhale',
          mobileNumber: '9876500901',
          age: 54,
          doctorId: doc0.id,
          doctorName: doc0.name,
          department: doc0.department,
          registrationType: 'ONLINE',
          finalStatus: 'COMPLETED',
          registeredAt: new Date(Date.now() - 90_000_000).toISOString(),
          completedAt: new Date(Date.now() - 88_000_000).toISOString(),
          archivedAt: new Date(Date.now() - 72_000_000).toISOString(),
          isDemo: true,
        },
        {
          id: crypto.randomUUID(),
          archiveDate: yesterday,
          tokenNumber: '002',
          tokenSeq: 2,
          patientName: 'Meenakshi Bhat',
          mobileNumber: '9876500902',
          age: 38,
          doctorId: doc1.id,
          doctorName: doc1.name,
          department: doc1.department,
          registrationType: 'HOSPITAL',
          finalStatus: 'COMPLETED',
          registeredAt: new Date(Date.now() - 89_000_000).toISOString(),
          completedAt: new Date(Date.now() - 87_000_000).toISOString(),
          archivedAt: new Date(Date.now() - 72_000_000).toISOString(),
          isDemo: true,
        },
        {
          id: crypto.randomUUID(),
          archiveDate: twoDaysAgo,
          tokenNumber: '001',
          tokenSeq: 1,
          patientName: 'Prakash Kulkarni',
          mobileNumber: '9876500903',
          age: 61,
          doctorId: doc2.id,
          doctorName: doc2.name,
          department: doc2.department,
          registrationType: 'ONLINE',
          finalStatus: 'CANCELLED',
          registeredAt: new Date(Date.now() - 176_000_000).toISOString(),
          cancelledAt: new Date(Date.now() - 174_000_000).toISOString(),
          archivedAt: new Date(Date.now() - 160_000_000).toISOString(),
          isDemo: true,
        },
      );
      if (!this.state.dailyQueueArchives.some((a) => a.date === yesterday)) {
        this.state.dailyQueueArchives.push({
          id: crypto.randomUUID(),
          date: yesterday,
          closedAt: new Date(Date.now() - 72_000_000).toISOString(),
          totalRegistered: 2,
          completedCount: 2,
          cancelledCount: 0,
          archivedWaitingCount: 0,
          triggeredBy: 'AUTOMATIC_SCHEDULE',
        });
      }
      if (!this.state.dailyQueueArchives.some((a) => a.date === twoDaysAgo)) {
        this.state.dailyQueueArchives.push({
          id: crypto.randomUUID(),
          date: twoDaysAgo,
          closedAt: new Date(Date.now() - 160_000_000).toISOString(),
          totalRegistered: 1,
          completedCount: 0,
          cancelledCount: 1,
          archivedWaitingCount: 0,
          triggeredBy: 'NEW_DAY_ROLLOVER',
        });
      }
    }

    this.state.settings.activeQueueDate = this.getCurrentHospitalDate();
    this.state.settings.demoModeActive = true;
    this.state.settings.demoModeManuallyCleared = false;
    this.state.settings.demoBootstrapped = true;
    this.persistState();
    this.emit('queue_updated', { action: 'DEMO_LOADED' });
    return { createdTokens: created };
  }

  public clearDemonstrationData(): void {
    this.state.tokens = this.state.tokens.filter((t) => !t.isDemo);
    this.state.notifications = this.state.notifications.filter((n) => !n.isDemo);
    this.state.patientHistory = this.state.patientHistory.filter((h) => !h.isDemo);
    this.state.settings.demoModeActive = false;
    this.state.settings.demoModeManuallyCleared = true;
    this.state.settings.demoBootstrapped = true;

    const today = this.getCurrentHospitalDate();
    // Recalculate today's sequential counter strictly from remaining real records
    delete this.state.dailyTokenCounters[today];
    const remainingHighest = this.getHighestSequentialForDate(today);
    if (remainingHighest > 0) {
      this.state.dailyTokenCounters[today] = remainingHighest;
    }
    for (const doctor of this.state.doctors) {
      doctor.dailyCounter = 0;
    }
    this.recalculateAllQueues();
    this.persistState();
    this.emit('queue_updated', { action: 'DEMO_CLEARED' });
  }
}
