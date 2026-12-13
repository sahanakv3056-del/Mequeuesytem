import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { isDemoModeEnvEnabled, readConfiguredEnv } from './server/env.ts';
import {
  buildFirebaseMessagingServiceWorkerScript,
  getFcmConfigStatus,
  getFcmPublicWebConfig,
} from './server/fcm.ts';
import { diagnoseSmsGateway, getSmsConfigStatus } from './server/sms.ts';
import { HospitalQueueStore } from './server/store.ts';

dotenv.config();

const PORT = 3000;
const SESSION_SECRET = readConfiguredEnv('SESSION_SECRET') || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

interface SessionPayload {
  email: string;
  name: string;
  role: 'admin' | 'staff';
  iat: number;
  exp: number;
}

type SessionVerifyResult =
  | { valid: true; session: SessionPayload }
  | { valid: false; code: 'SESSION_EXPIRED' | 'SESSION_INVALID' };

function createSessionToken(user: { email: string; name: string; role: 'admin' | 'staff' }): {
  token: string;
  expiresAt: number;
} {
  const now = Date.now();
  const exp = now + SESSION_TTL_MS;
  const payload: SessionPayload = {
    email: user.email,
    name: user.name,
    role: user.role,
    iat: now,
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const signature = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return { token: `${encoded}.${signature}`, expiresAt: exp };
}

function verifySessionTokenDetailed(token: string): SessionVerifyResult {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, code: 'SESSION_INVALID' };
  }
  const [encoded, signature] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(signature, 'utf-8');
  const expBuf = Buffer.from(expected, 'utf-8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, code: 'SESSION_INVALID' };
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SessionPayload;
    if (typeof payload.exp !== 'number' || !payload.email || !payload.name) {
      return { valid: false, code: 'SESSION_INVALID' };
    }
    if (payload.role !== 'admin' && payload.role !== 'staff') {
      return { valid: false, code: 'SESSION_INVALID' };
    }
    if (Date.now() >= payload.exp) {
      return { valid: false, code: 'SESSION_EXPIRED' };
    }
    return { valid: true, session: payload };
  } catch {
    return { valid: false, code: 'SESSION_INVALID' };
  }
}

function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      code: 'AUTH_REQUIRED',
      error: 'Authentication required. Please sign in as hospital admin or reception staff.',
    });
    return;
  }
  const verified = verifySessionTokenDetailed(token);
  if (!verified.valid) {
    res.status(401).json({
      code: verified.code,
      error:
        verified.code === 'SESSION_EXPIRED'
          ? 'Your session has expired. Please sign in again.'
          : 'Your session is no longer valid (the server may have restarted). Please sign in again.',
    });
    return;
  }
  (req as express.Request & { adminSession?: SessionPayload }).adminSession = verified.session;
  next();
}

function requireAdminOnly(req: express.Request, res: express.Response, next: express.NextFunction) {
  requireAdmin(req, res, () => {
    const session = (req as express.Request & { adminSession?: SessionPayload }).adminSession;
    if (!session || session.role !== 'admin') {
      res.status(403).json({
        code: 'FORBIDDEN_ADMIN_ONLY',
        error: 'Administrator privileges are required for this action.',
      });
      return;
    }
    next();
  });
}

function verifyEsp32DeviceKey(req: express.Request, demoModeActive: boolean): boolean {
  const configuredKey = readConfiguredEnv('ESP32_DEVICE_KEY');
  if (!configuredKey) {
    // In Demo Mode without a configured device key, allow preview testing without blocking
    return demoModeActive;
  }
  const supplied = String(req.headers['x-device-key'] || '').trim();
  if (!supplied) return false;
  const a = Buffer.from(supplied, 'utf-8');
  const b = Buffer.from(configuredKey, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function validatePatientInput(body: Record<string, unknown>) {
  const patientName = typeof body.patientName === 'string' ? body.patientName.trim() : '';
  const mobileNumber = typeof body.mobileNumber === 'string' ? body.mobileNumber.trim() : '';
  const ageNum = typeof body.age === 'number' ? body.age : Number(body.age);
  const doctorId = typeof body.doctorId === 'string' ? body.doctorId.trim() : '';
  const department = typeof body.department === 'string' ? body.department.trim() : undefined;
  const registrationDate = typeof body.registrationDate === 'string' ? body.registrationDate.trim() : undefined;

  if (patientName.length < 2 || patientName.length > 80) {
    return { error: 'Patient full name must be between 2 and 80 characters.' };
  }
  const digits = mobileNumber.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return { error: 'Please enter a valid 10 to 15 digit mobile number.' };
  }
  if (!Number.isInteger(ageNum) || ageNum < 0 || ageNum > 120) {
    return { error: 'Patient age must be a whole number between 0 and 120.' };
  }
  if (!doctorId) {
    return { error: 'Please select a doctor.' };
  }
  if (registrationDate && !/^\d{4}-\d{2}-\d{2}$/.test(registrationDate)) {
    return { error: 'Registration date must be in YYYY-MM-DD format.' };
  }

  return {
    data: {
      patientName,
      mobileNumber,
      age: ageNum,
      doctorId,
      department,
      registrationDate,
    },
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  const store = new HospitalQueueStore();

  // Background Schedulers:
  // 1. Five-minute reminder SMS scheduler (every 30s)
  const reminderTimer = setInterval(() => {
    void store.runFiveMinuteReminderCheck();
  }, 30_000);
  reminderTimer.unref();

  // 2. Automatic daily queue reset scheduler (every 60s)
  const dailyResetTimer = setInterval(() => {
    store.checkAutomaticDailyReset();
  }, 60_000);
  dailyResetTimer.unref();

  // --- SSE Real-Time Event Stream ---
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, payload?: unknown) => {
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify({ timestamp: Date.now(), ...(typeof payload === 'object' && payload ? payload : {}) })}\n\n`);
    };

    sendEvent('connected', { status: 'ok' });

    const unsubscribe = store.subscribe((event, payload) => {
      sendEvent(event, payload);
    });

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  // --- Auth Routes ---
  app.get('/api/auth/status', (req, res) => {
    const envPasscodeActive = Boolean(readConfiguredEnv('ADMIN_PASSCODE'));
    const staffPasscodeActive = Boolean(readConfiguredEnv('STAFF_PASSCODE'));
    const hasClaimedAdmin = store.hasClaimedAdmin();
    const requiresSetup = !envPasscodeActive && !hasClaimedAdmin;
    const demoModeActive = isDemoModeEnvEnabled(store.getState().settings.demoModeActive);
    const demoPreviewAllowed = demoModeActive;
    const token = extractBearerToken(req);
    const verified = token ? verifySessionTokenDetailed(token) : null;
    const session = verified && verified.valid ? verified.session : null;

    res.json({
      requiresSetup,
      envPasscodeActive,
      staffPasscodeActive,
      demoModeActive,
      demoPreviewAllowed,
      authenticated: Boolean(session),
      expiresAt: session?.exp,
      sessionErrorCode: verified && !verified.valid ? verified.code : undefined,
      admin: session ? { name: session.name, email: session.email, role: session.role } : undefined,
    });
  });

  app.post('/api/auth/demo-preview', (req, res) => {
    const demoPreviewAllowed = isDemoModeEnvEnabled(store.getState().settings.demoModeActive);
    if (!demoPreviewAllowed) {
      res.status(403).json({ error: 'Demo preview sign-in is disabled when Demo Mode is turned off or in production.' });
      return;
    }
    const requestedRole = req.body?.role === 'staff' ? 'staff' : 'admin';
    const admin =
      requestedRole === 'staff'
        ? {
            name: 'Demo Reception Staff',
            email: 'staff@medqueue.demo',
            role: 'staff' as const,
          }
        : {
            name: 'Demo Hospital Admin',
            email: 'admin@medqueue.demo',
            role: 'admin' as const,
          };
    const { token, expiresAt } = createSessionToken(admin);
    res.json({ token, expiresAt, admin });
  });

  app.post('/api/auth/refresh', requireAdmin, (req, res) => {
    const session = (req as express.Request & { adminSession?: SessionPayload }).adminSession!;
    const user = {
      name: session.name,
      email: session.email,
      role: session.role,
    };
    const { token, expiresAt } = createSessionToken(user);
    res.json({ token, expiresAt, admin: user });
  });

  app.post('/api/auth/setup', (req, res) => {
    const envPasscodeActive = Boolean(readConfiguredEnv('ADMIN_PASSCODE'));
    if (envPasscodeActive || store.hasClaimedAdmin()) {
      res.status(403).json({ error: 'Admin access is already configured.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Admin name must be between 2 and 60 characters.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid hospital email address.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const account = store.claimInitialAdmin(name, email, password);
    const admin = { name: account.name, email: account.email, role: 'admin' as const };
    const { token, expiresAt } = createSessionToken(admin);

    res.status(201).json({
      token,
      expiresAt,
      admin,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawPassword =
      typeof req.body?.password === 'string'
        ? req.body.password
        : typeof req.body?.passcode === 'string'
          ? req.body.passcode
          : '';
    const requestedRole: 'admin' | 'staff' = req.body?.role === 'staff' ? 'staff' : 'admin';

    if (!rawPassword.trim()) {
      res.status(400).json({ error: 'Passcode or password is required.' });
      return;
    }

    const envPasscodeActive = Boolean(readConfiguredEnv('ADMIN_PASSCODE'));
    const staffPasscodeActive = Boolean(readConfiguredEnv('STAFF_PASSCODE'));
    const hasClaimedAdmin = store.hasClaimedAdmin();
    const demoModeActive = isDemoModeEnvEnabled(store.getState().settings.demoModeActive);

    // 1. Check configured server environment passcode (ADMIN_PASSCODE / STAFF_PASSCODE)
    if (requestedRole === 'staff' && (staffPasscodeActive || envPasscodeActive)) {
      if (store.verifyStaffPasscode(rawPassword)) {
        const staffUser = {
          name: 'Hospital Reception Staff',
          email: email || 'reception@hospital.local',
          role: 'staff' as const,
        };
        const { token, expiresAt } = createSessionToken(staffUser);
        res.json({ token, expiresAt, admin: staffUser });
        return;
      }
    } else if (envPasscodeActive) {
      if (store.verifyAdminPassword(rawPassword)) {
        const stored = store.getAdminAccount();
        const admin = {
          name: stored?.name || 'Hospital Administrator',
          email: stored?.email || email || 'admin@hospital.local',
          role: 'admin' as const,
        };
        const { token, expiresAt } = createSessionToken(admin);
        res.json({ token, expiresAt, admin });
        return;
      }
    }

    // 2. Check claimed first-run scrypt-hashed admin account (when ADMIN_PASSCODE is not set)
    if (!envPasscodeActive && hasClaimedAdmin) {
      const stored = store.getAdminAccount();
      const emailMatches = !stored || !email || stored.email === email;
      if (emailMatches && store.verifyAdminPassword(rawPassword)) {
        const user = {
          name: stored?.name || 'Hospital Administrator',
          email: stored?.email || email || 'admin@hospital.local',
          role: requestedRole,
        };
        const { token, expiresAt } = createSessionToken(user);
        res.json({ token, expiresAt, admin: user });
        return;
      }
    }

    // 3. Check Demo Mode server-side credentials (strictly active only in Demo Mode & non-production)
    if (demoModeActive) {
      const demoMatch = store.verifyDemoCredentials({
        email,
        password: rawPassword,
        role: requestedRole,
      });
      if (demoMatch) {
        const { token, expiresAt } = createSessionToken(demoMatch);
        res.json({ token, expiresAt, admin: demoMatch });
        return;
      }
    }

    // 4. Clear configuration error whenever ADMIN_PASSCODE is missing and no admin account is configured
    if (!envPasscodeActive && !hasClaimedAdmin) {
      res.status(503).json({
        code: 'ADMIN_PASSCODE_MISSING',
        error: demoModeActive
          ? 'ADMIN_PASSCODE is not configured in server environment variables. Set ADMIN_PASSCODE in Settings -> Secrets, complete Initial Admin Setup, or sign in using the Demo Mode credentials.'
          : 'Configuration Error: ADMIN_PASSCODE is missing from server environment variables. Configure ADMIN_PASSCODE in Settings -> Secrets or complete Initial Hospital Admin Setup.',
      });
      return;
    }

    res.status(401).json({
      error: demoModeActive
        ? 'Invalid passcode or password. Enter your configured ADMIN_PASSCODE from server secrets, or use the Demo Mode credentials.'
        : 'Invalid administrator credentials. Please verify your configured ADMIN_PASSCODE or password.',
    });
  });

  // --- Public Patient & Queue Board Routes (Zero PII Exposure) ---
  app.get('/api/public/overview', (_req, res) => {
    store.ensureCurrentHospitalDay();
    const state = store.getState();
    const summaries = store.getDoctorQueueSummaries(true);
    const metrics = store.getDashboardMetrics();
    res.json({
      currentHospitalDate: store.getCurrentHospitalDate(),
      settings: {
        hospitalName: state.settings.hospitalName,
        hospitalTagline: state.settings.hospitalTagline,
        timezone: state.settings.timezone,
        closingTime: state.settings.closingTime,
        demoModeActive: state.settings.demoModeActive,
      },
      doctors: state.doctors.filter((d) => d.active),
      queues: summaries,
      metrics: {
        doctorsOnDuty: state.doctors.filter((d) => d.active).length,
        serving: metrics.serving,
        waiting: metrics.waiting,
        completed: metrics.completed,
      },
    });
  });

  app.post('/api/registrations/online', async (req, res) => {
    const validated = validatePatientInput(req.body || {});
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const rawFcmToken = typeof req.body?.fcmToken === 'string' ? req.body.fcmToken.trim() : undefined;
    try {
      const { token, smsRecord, pushRecord } = await store.registerPatient({
        ...validated.data,
        registrationType: 'ONLINE',
        fcmToken: rawFcmToken,
      });
      res.status(201).json({
        token: store.toPublicToken(token),
        confirmationSmsStatus: smsRecord.status,
        confirmationSmsNote: smsRecord.errorMessage || smsRecord.gatewayResponse || null,
        confirmationSmsRequestId: smsRecord.requestId || null,
        confirmationSmsMissingFields: smsRecord.missingConfigFields || [],
        confirmationSmsProvider: smsRecord.provider,
        confirmationPushStatus: pushRecord?.status || null,
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to complete registration.' });
    }
  });

  // --- Firebase Cloud Messaging Service Worker & Public Push Endpoints (Free Spark Plan) ---
  app.get('/firebase-messaging-sw.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(buildFirebaseMessagingServiceWorkerScript());
  });

  app.get('/api/public/fcm-config', (_req, res) => {
    res.json(getFcmPublicWebConfig());
  });

  app.post('/api/public/token/:lookup/push-subscribe', async (req, res) => {
    const lookup = String(req.params.lookup || '').trim();
    const fcmToken = typeof req.body?.fcmToken === 'string' ? req.body.fcmToken.trim() : '';
    if (!fcmToken) {
      res.status(400).json({ error: 'fcmToken is required.' });
      return;
    }
    try {
      const result = await store.subscribeFcmToken(lookup, fcmToken);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to subscribe device.' });
    }
  });

  app.post('/api/public/push/:id/ack', (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'notification id is required.' });
      return;
    }
    const updated = store.confirmPushDelivery(id);
    if (!updated) {
      res.status(404).json({ error: 'Push notification record not found.' });
      return;
    }
    res.json({ ok: true, status: updated.status, confirmedDeliveredAt: updated.confirmedDeliveredAt });
  });

  app.get('/api/public/token/:lookup', (req, res) => {
    const lookup = String(req.params.lookup || '').trim();
    const result = store.lookupPublicToken(lookup);
    if (!result) {
      res.status(404).json({ error: 'Token not found in today’s hospital queue.' });
      return;
    }
    res.json(result);
  });

  // --- Protected Staff & Admin Routes ---
  app.post('/api/registrations/hospital', requireAdmin, async (req, res) => {
    const validated = validatePatientInput(req.body || {});
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }
    try {
      const { token, smsRecord } = await store.registerPatient({
        ...validated.data,
        registrationType: 'HOSPITAL',
      });
      res.status(201).json({
        token,
        smsRecord,
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to register patient.' });
    }
  });

  app.get('/api/admin/dashboard', requireAdmin, (req, res) => {
    store.ensureCurrentHospitalDay();
    const state = store.getState();
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const activeTodayTokens = store.getActiveQueueTokensForToday();
    res.json({
      currentHospitalDate: store.getCurrentHospitalDate(),
      metrics: store.getDashboardMetrics(),
      doctors: state.doctors,
      doctorQueues: store.getDoctorQueueSummaries(false),
      tokens: activeTodayTokens,
      notifications: state.notifications.slice(0, 200),
      pushNotifications: (state.pushNotifications || []).slice(0, 200),
      fcmConfig: getFcmConfigStatus(),
      fcmSubscribedTokenCount: Object.keys(state.fcmSubscriptions || {}).filter(
        (id) => (state.fcmSubscriptions?.[id]?.length || 0) > 0,
      ).length,
      devices: state.deviceStatus,
      patientHistory: state.patientHistory.slice(0, 500),
      dailyQueueArchives: state.dailyQueueArchives.slice(0, 60),
      settings: state.settings,
      smsConfig: getSmsConfigStatus(state.settings.smsEnabled, state.settings.smsProvider || 'mock'),
      esp32Config: {
        deviceKeyConfigured: Boolean(readConfiguredEnv('ESP32_DEVICE_KEY')),
        demoModeOpen: !readConfiguredEnv('ESP32_DEVICE_KEY') && state.settings.demoModeActive,
        endpointBaseUrl: baseUrl,
      },
    });
  });

  app.get('/api/admin/history', requireAdmin, (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
    const doctorId = typeof req.query.doctorId === 'string' ? req.query.doctorId.trim() : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
    const result = store.getPatientHistoryFiltered({ date, doctorId, status, search });
    res.json(result);
  });

  app.post('/api/admin/queue/next-call', requireAdmin, async (req, res) => {
    const doctorId = typeof req.body?.doctorId === 'string' ? req.body.doctorId.trim() : '';
    if (!doctorId) {
      res.status(400).json({ error: 'doctorId is required.' });
      return;
    }
    try {
      const result = await store.nextCallForDoctor(doctorId);
      if (!result.calledToken) {
        res.status(200).json({
          calledToken: null,
          message: `No waiting patients in ${result.doctor.name}'s queue.`,
        });
        return;
      }
      res.json({
        calledToken: result.calledToken,
        completedPrevious: result.completedPrevious,
        buzzerSequence: result.doctor.buzzerSequence,
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Failed to call next patient.' });
    }
  });

  app.post('/api/admin/tokens/:id/complete', requireAdmin, async (req, res) => {
    try {
      const token = await store.markTokenCompleted(req.params.id);
      res.json({ token });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to mark completed.' });
    }
  });

  app.post('/api/admin/tokens/:id/cancel', requireAdmin, async (req, res) => {
    try {
      const token = await store.cancelToken(req.params.id);
      res.json({ token });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to cancel token.' });
    }
  });

  // --- Doctor Management ---
  app.post('/api/admin/doctors', requireAdmin, (req, res) => {
    const { name, department, qualification, roomNumber, tokenPrefix, avgConsultationMinutes } = req.body || {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Doctor name is required.' });
      return;
    }
    if (typeof department !== 'string' || department.trim().length < 2) {
      res.status(400).json({ error: 'Department is required.' });
      return;
    }
    if (typeof tokenPrefix !== 'string' || tokenPrefix.trim().length < 1) {
      res.status(400).json({ error: 'Token prefix (e.g., C, G, P) is required.' });
      return;
    }
    try {
      const doctor = store.createDoctor({
        name,
        department,
        qualification: typeof qualification === 'string' ? qualification : 'MBBS, MD',
        roomNumber: typeof roomNumber === 'string' ? roomNumber : 'OPD',
        tokenPrefix,
        avgConsultationMinutes: Number(avgConsultationMinutes) || 15,
      });
      res.status(201).json({ doctor });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create doctor.' });
    }
  });

  app.patch('/api/admin/doctors/:id', requireAdmin, (req, res) => {
    try {
      const doctor = store.updateDoctor(req.params.id, req.body || {});
      res.json({ doctor });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update doctor.' });
    }
  });

  app.delete('/api/admin/doctors/:id', requireAdminOnly, (req, res) => {
    try {
      store.deleteDoctor(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove doctor.' });
    }
  });

  // --- SMS Admin Controls ---
  app.get('/api/admin/sms/status', requireAdmin, (_req, res) => {
    const state = store.getState();
    res.json({
      smsConfig: getSmsConfigStatus(state.settings.smsEnabled, state.settings.smsProvider || 'mock'),
      demoModeActive: state.settings.demoModeActive,
    });
  });

  app.post('/api/admin/sms/diagnose', requireAdmin, async (_req, res) => {
    const state = store.getState();
    const report = await diagnoseSmsGateway(
      state.settings.smsEnabled,
      state.settings.smsProvider || 'mock',
    );
    res.json(report);
  });

  app.post('/api/admin/sms/send', requireAdmin, async (req, res) => {
    const tokenId = typeof req.body?.tokenId === 'string' ? req.body.tokenId.trim() : '';
    const rawType = typeof req.body?.type === 'string' ? req.body.type.trim() : '';
    if (!tokenId) {
      res.status(400).json({ error: 'tokenId is required.' });
      return;
    }
    if (rawType !== 'REGISTRATION_CONFIRMATION' && rawType !== 'FIVE_MINUTE_REMINDER') {
      res.status(400).json({ error: 'type must be REGISTRATION_CONFIRMATION or FIVE_MINUTE_REMINDER.' });
      return;
    }
    try {
      const record = await store.sendSmsForToken(tokenId, rawType);
      const currentSettings = store.getState().settings;
      res.json({
        record,
        smsConfig: getSmsConfigStatus(
          currentSettings.smsEnabled,
          currentSettings.smsProvider || 'mock',
        ),
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Failed to send SMS.' });
    }
  });

  app.post('/api/admin/sms/:id/retry', requireAdmin, async (req, res) => {
    try {
      const record = await store.retrySmsNotification(req.params.id);
      res.json({ record });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to retry SMS.' });
    }
  });

  app.post('/api/admin/sms/run-reminders', requireAdmin, async (_req, res) => {
    const sentCount = await store.runFiveMinuteReminderCheck();
    res.json({ sentCount });
  });

  app.post('/api/admin/push/send', requireAdmin, async (req, res) => {
    const tokenId = typeof req.body?.tokenId === 'string' ? req.body.tokenId.trim() : '';
    const rawType = typeof req.body?.eventType === 'string' ? req.body.eventType.trim() : '';
    if (!tokenId) {
      res.status(400).json({ error: 'tokenId is required.' });
      return;
    }
    if (
      rawType !== 'REGISTRATION_CONFIRMATION' &&
      rawType !== 'FIVE_MINUTE_REMINDER' &&
      rawType !== 'TOKEN_CALLED'
    ) {
      res.status(400).json({
        error: 'eventType must be REGISTRATION_CONFIRMATION, FIVE_MINUTE_REMINDER, or TOKEN_CALLED.',
      });
      return;
    }
    try {
      const record = await store.sendPushForToken(tokenId, rawType);
      res.json({ record, fcmConfig: getFcmConfigStatus() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to send FCM push notification.' });
    }
  });

  // --- Daily Queue Reset & Settings & Demo Mode ---
  app.patch('/api/admin/settings', requireAdminOnly, (req, res) => {
    try {
      const settings = store.updateSettings(req.body || {});
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save settings.' });
    }
  });

  app.post('/api/admin/daily-reset', requireAdminOnly, (_req, res) => {
    const summary = store.runDailyQueueReset('ADMIN_MANUAL');
    res.json({ summary });
  });

  app.post('/api/admin/demo/load', requireAdminOnly, async (_req, res) => {
    try {
      const result = await store.loadDemonstrationData();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to load demo data.' });
    }
  });

  app.post('/api/admin/demo/clear', requireAdminOnly, (_req, res) => {
    store.clearDemonstrationData();
    res.json({ ok: true });
  });

  // --- ESP32 Admin Assignment & Hardware Bench Simulator ---
  app.patch('/api/admin/esp32/:deviceId/assign', requireAdmin, (req, res) => {
    const doctorId = typeof req.body?.doctorId === 'string' ? req.body.doctorId : '';
    try {
      const device = store.assignEsp32Doctor(req.params.deviceId, doctorId);
      res.json({ device });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to assign doctor.' });
    }
  });

  app.post('/api/admin/esp32/simulate-heartbeat', requireAdmin, (req, res) => {
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : 'ESP32-OPD-01';
    const doctorId = typeof req.body?.doctorId === 'string' ? req.body.doctorId : undefined;
    const device = store.registerOrHeartbeatEsp32({
      deviceId,
      doctorId,
      ipAddress: '192.168.1.42',
      wifiRssi: -49,
      firmwareVersion: '1.0.0',
      isSimulated: true,
    });
    res.json({ device });
  });

  app.post('/api/admin/esp32/simulate-button', requireAdmin, async (req, res) => {
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : 'ESP32-OPD-01';
    const state = store.getState();
    const dev = state.deviceStatus.find((d) => d.deviceId === deviceId);
    if (!dev || !dev.doctorId) {
      res.status(404).json({ error: 'ESP32 device is not linked to a doctor.' });
      return;
    }
    try {
      store.registerOrHeartbeatEsp32({
        deviceId: dev.deviceId,
        doctorId: dev.doctorId,
        ipAddress: dev.ipAddress || '192.168.1.42',
        wifiRssi: dev.wifiRssi || -50,
        isSimulated: true,
      });
      const result = await store.nextCallForDoctor(dev.doctorId);
      res.json({
        calledToken: result.calledToken,
        buzzerSequence: result.doctor.buzzerSequence,
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to trigger NEXT CALL.' });
    }
  });

  // --- ESP32 Authenticated Hardware API (Real Firmware Endpoints) ---
  app.get('/api/esp32/status', (req, res) => {
    if (!verifyEsp32DeviceKey(req, store.getState().settings.demoModeActive)) {
      res.status(401).json({
        error: 'Unauthorized ESP32 device. Provide a valid X-Device-Key header matching server ESP32_DEVICE_KEY.',
      });
      return;
    }

    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : 'ESP32-OPD-01';
    const doctorId = typeof req.query.doctorId === 'string' ? req.query.doctorId : undefined;
    const rssi = req.query.rssi !== undefined ? Number(req.query.rssi) : undefined;
    const fw = typeof req.query.fw === 'string' ? req.query.fw.slice(0, 20) : '1.0.0';
    const ip = req.ip || 'unknown';

    const device = store.registerOrHeartbeatEsp32({
      deviceId,
      doctorId,
      ipAddress: ip,
      wifiRssi: Number.isFinite(rssi) ? rssi : undefined,
      firmwareVersion: fw,
      isSimulated: false,
    });

    res.json({
      deviceId: device.deviceId,
      doctorId: device.doctorId,
      doctorName: device.doctorName,
      roomNumber: device.roomNumber,
      currentToken: device.currentToken,
      waitingCount: device.waitingCount,
      buzzerSequence: device.buzzerSequence,
      serverTime: new Date().toISOString(),
    });
  });

  app.post('/api/esp32/next-call', async (req, res) => {
    if (!verifyEsp32DeviceKey(req, store.getState().settings.demoModeActive)) {
      res.status(401).json({
        error: 'Unauthorized ESP32 device. Provide a valid X-Device-Key header matching server ESP32_DEVICE_KEY.',
      });
      return;
    }

    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId : 'ESP32-OPD-01';
    const doctorId = typeof req.body?.doctorId === 'string' ? req.body.doctorId : undefined;
    const dev = store.registerOrHeartbeatEsp32({
      deviceId,
      doctorId,
      ipAddress: req.ip || 'unknown',
      isSimulated: false,
    });

    if (!dev.doctorId) {
      res.status(400).json({ error: 'No doctor assigned to this ESP32 device.' });
      return;
    }

    try {
      const result = await store.nextCallForDoctor(dev.doctorId);
      res.json({
        ok: true,
        currentToken: result.calledToken?.tokenNumber || '---',
        buzzerSequence: result.doctor.buzzerSequence,
        waitingCount: store
          .getActiveQueueTokensForToday()
          .filter((t) => t.doctorId === dev.doctorId && t.status === 'WAITING').length,
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to advance queue.' });
    }
  });

  // --- Frontend Serving (Vite Dev Middleware or Static Production Build) ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedQueue Hospital System server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
