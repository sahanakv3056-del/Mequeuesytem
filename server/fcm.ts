import crypto from 'crypto';
import type {
  FcmConfigStatus,
  FcmPublicWebConfig,
  PushEventType,
  PushNotificationStatus,
} from '../src/types/hospital.ts';
import { readConfiguredEnv } from './env.ts';

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FCM_MESSAGING_SCOPE =
  'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore';

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
}

let cachedToken: CachedAccessToken | null = null;

function readFirstEnv(keys: string[]): string {
  for (const key of keys) {
    const val = readConfiguredEnv(key);
    if (val) return val;
  }
  return '';
}

export function getFcmPublicWebConfig(): FcmPublicWebConfig {
  const apiKey = readFirstEnv(['FCM_WEB_API_KEY', 'VITE_FIREBASE_API_KEY']);
  const authDomain = readFirstEnv(['FCM_WEB_AUTH_DOMAIN', 'VITE_FIREBASE_AUTH_DOMAIN']);
  const projectId = readFirstEnv(['FCM_WEB_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID', 'FCM_PROJECT_ID']);
  const messagingSenderId = readFirstEnv(['FCM_WEB_MESSAGING_SENDER_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID']);
  const appId = readFirstEnv(['FCM_WEB_APP_ID', 'VITE_FIREBASE_APP_ID']);
  const vapidKey = readFirstEnv(['FCM_WEB_VAPID_KEY', 'VITE_FIREBASE_VAPID_KEY']);

  const missingWebFields: string[] = [];
  if (!apiKey) missingWebFields.push('FCM_WEB_API_KEY');
  if (!authDomain) missingWebFields.push('FCM_WEB_AUTH_DOMAIN');
  if (!projectId) missingWebFields.push('FCM_WEB_PROJECT_ID');
  if (!messagingSenderId) missingWebFields.push('FCM_WEB_MESSAGING_SENDER_ID');
  if (!appId) missingWebFields.push('FCM_WEB_APP_ID');
  if (!vapidKey) missingWebFields.push('FCM_WEB_VAPID_KEY');

  return {
    webConfigured: missingWebFields.length === 0,
    apiKey,
    authDomain,
    projectId,
    messagingSenderId,
    appId,
    vapidKey,
    missingWebFields,
  };
}

export function getFcmConfigStatus(): FcmConfigStatus {
  const web = getFcmPublicWebConfig();
  const projectId = readFirstEnv(['FCM_PROJECT_ID', 'FCM_WEB_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID']);
  const clientEmail = readFirstEnv(['FCM_CLIENT_EMAIL']);
  const privateKey = readFirstEnv(['FCM_PRIVATE_KEY']);

  const missingServerFields: string[] = [];
  if (!projectId) missingServerFields.push('FCM_PROJECT_ID');
  if (!clientEmail) missingServerFields.push('FCM_CLIENT_EMAIL');
  if (!privateKey) missingServerFields.push('FCM_PRIVATE_KEY');

  const serverConfigured = missingServerFields.length === 0;
  const fullyConfigured = web.webConfigured && serverConfigured;

  let modeLabel = 'Optional — Not Configured (Running in Demo Mode without FCM; no push alerts sent)';
  if (fullyConfigured) {
    modeLabel = 'Firebase Cloud Messaging Ready (Free Spark Plan — HTTP v1 API)';
  } else if (web.webConfigured && !serverConfigured) {
    modeLabel = 'FCM Web SDK Ready — Add Server Service Account Later for Live Push Dispatch';
  } else if (!web.webConfigured && serverConfigured) {
    modeLabel = 'FCM Server Ready — Add Web App Config & VAPID Key Later for Browser Subscriptions';
  }

  return {
    webConfigured: web.webConfigured,
    serverConfigured,
    fullyConfigured,
    projectId: projectId || null,
    missingWebFields: web.missingWebFields,
    missingServerFields,
    modeLabel,
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getFcmOAuthAccessToken(): Promise<string> {
  const nowMs = Date.now();
  if (cachedToken && cachedToken.expiresAtMs - 60_000 > nowMs) {
    return cachedToken.token;
  }

  const clientEmail = readFirstEnv(['FCM_CLIENT_EMAIL']);
  const rawPrivateKey = readFirstEnv(['FCM_PRIVATE_KEY']);
  if (!clientEmail || !rawPrivateKey) {
    throw new Error('Missing FCM_CLIENT_EMAIL or FCM_PRIVATE_KEY on server.');
  }

  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: FCM_MESSAGING_SCOPE,
      aud: GOOGLE_OAUTH_TOKEN_URL,
      iat,
      exp,
    }),
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: controller.signal,
    });

    const bodyText = await response.text();
    let parsed: { access_token?: string; expires_in?: number; error_description?: string; error?: string } = {};
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      // handled below
    }

    if (!response.ok || !parsed.access_token) {
      throw new Error(
        `Google OAuth token exchange failed (HTTP ${response.status}): ${
          parsed.error_description || parsed.error || bodyText.slice(0, 180)
        }`,
      );
    }

    const expiresInSec = typeof parsed.expires_in === 'number' ? parsed.expires_in : 3500;
    cachedToken = {
      token: parsed.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
    };
    return parsed.access_token;
  } finally {
    clearTimeout(timeout);
  }
}

export function buildPushMessageContent(params: {
  eventType: PushEventType;
  patientName: string;
  tokenNumber: string;
  doctorName: string;
  roomNumber: string;
  queuePosition: number;
  estimatedWaitMinutes: number;
}): { title: string; body: string } {
  // Privacy-safe lock-screen notifications: never include sensitive medical details,
  // diagnosis, department/specialty, age, or phone numbers in browser push payloads.
  if (params.eventType === 'TOKEN_CALLED') {
    return {
      title: `Token ${params.tokenNumber} Called Now`,
      body: `Your queue token ${params.tokenNumber} is being called. Please proceed to ${params.roomNumber}.`,
    };
  }
  if (params.eventType === 'FIVE_MINUTE_REMINDER') {
    return {
      title: `Token ${params.tokenNumber} — Turn Approaching (~5 Min)`,
      body: `Your queue token ${params.tokenNumber} is approximately 5 minutes away. Please be ready near ${params.roomNumber}.`,
    };
  }
  const waitText =
    params.estimatedWaitMinutes <= 0
      ? 'under 5 minutes (next in line)'
      : `approx. ${params.estimatedWaitMinutes} minutes`;
  return {
    title: `Token ${params.tokenNumber} Confirmed`,
    body: `Your queue token ${params.tokenNumber} is confirmed (Position #${params.queuePosition}, Est. wait: ${waitText}). Tap to view live updates.`,
  };
}

export interface FcmDispatchResult {
  status: PushNotificationStatus;
  fcmMessageId?: string;
  deviceCount: number;
  acceptedCount: number;
  failedCount: number;
  invalidTokens?: string[];
  missingConfigFields?: string[];
  errorMessage?: string;
  note?: string;
  sentAt?: string;
}

/**
 * Optionally mirrors patient FCM device tokens into Firebase Cloud Firestore (free Spark plan)
 * strictly from trusted backend code using the server Service Account OAuth token.
 * Fails silently if Firestore is not enabled in the Firebase project or in Demo Mode.
 */
export async function syncFcmSubscriptionToFirestore(params: {
  tokenId: string;
  tokenNumber: string;
  registrationDate: string;
  deviceTokens: string[];
}): Promise<void> {
  const cfg = getFcmConfigStatus();
  if (!cfg.serverConfigured || !cfg.projectId) return;

  try {
    const accessToken = await getFcmOAuthAccessToken();
    const docId = encodeURIComponent(params.tokenId);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/fcm_subscriptions/${docId}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6_000);
    try {
      await fetch(url, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            tokenId: { stringValue: params.tokenId },
            tokenNumber: { stringValue: params.tokenNumber },
            registrationDate: { stringValue: params.registrationDate },
            deviceTokens: {
              arrayValue: {
                values: params.deviceTokens.map((t) => ({ stringValue: t })),
              },
            },
            updatedAt: { stringValue: new Date().toISOString() },
          },
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    // Non-blocking: Firestore database may not be enabled yet on Spark project
  }
}

export async function syncPushAuditToFirestore(params: {
  id: string;
  tokenId: string;
  tokenNumber: string;
  eventType: PushEventType;
  status: PushNotificationStatus;
  fcmMessageId?: string;
  createdAt: string;
  confirmedDeliveredAt?: string;
}): Promise<void> {
  const cfg = getFcmConfigStatus();
  if (!cfg.serverConfigured || !cfg.projectId) return;

  try {
    const accessToken = await getFcmOAuthAccessToken();
    const docId = encodeURIComponent(params.id);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/push_notifications/${docId}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6_000);
    try {
      await fetch(url, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            id: { stringValue: params.id },
            tokenId: { stringValue: params.tokenId },
            tokenNumber: { stringValue: params.tokenNumber },
            eventType: { stringValue: params.eventType },
            status: { stringValue: params.status },
            fcmMessageId: { stringValue: params.fcmMessageId || '' },
            createdAt: { stringValue: params.createdAt },
            confirmedDeliveredAt: { stringValue: params.confirmedDeliveredAt || '' },
          },
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    // Non-blocking fallback when Firestore is not provisioned
  }
}

export async function dispatchFcmPushNotification(params: {
  notificationId: string;
  eventType: PushEventType;
  tokenNumber: string;
  deviceTokens: string[];
  title: string;
  body: string;
  trackingPath: string;
}): Promise<FcmDispatchResult> {
  const cfg = getFcmConfigStatus();

  if (!cfg.serverConfigured || !cfg.projectId) {
    const missing = Array.from(new Set([...cfg.missingServerFields, ...cfg.missingWebFields]));
    console.log(
      '[FCM]',
      JSON.stringify({
        token: params.tokenNumber,
        eventType: params.eventType,
        status: 'FCM_UNCONFIGURED',
        missingConfigFields: cfg.missingServerFields,
      }),
    );
    return {
      status: 'FCM_UNCONFIGURED',
      deviceCount: params.deviceTokens.length,
      acceptedCount: 0,
      failedCount: 0,
      missingConfigFields: missing,
      errorMessage:
        'FCM is optional and not configured yet (running in Demo Mode). No push notification was delivered. Add free Firebase Spark credentials later when ready.',
    };
  }

  if (params.deviceTokens.length === 0) {
    console.log(
      '[FCM]',
      JSON.stringify({
        token: params.tokenNumber,
        eventType: params.eventType,
        status: 'NO_DEVICE_SUBSCRIBED',
      }),
    );
    return {
      status: 'NO_DEVICE_SUBSCRIBED',
      deviceCount: 0,
      acceptedCount: 0,
      failedCount: 0,
      note: 'No device subscribed to FCM push alerts for this token yet. Patient can open the Live Token Tracker and tap "Enable Push Alerts".',
    };
  }

  let accessToken: string;
  try {
    accessToken = await getFcmOAuthAccessToken();
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unable to authenticate with FCM.';
    console.error(
      '[FCM]',
      JSON.stringify({
        token: params.tokenNumber,
        eventType: params.eventType,
        status: 'FCM_FAILED',
        errorMessage,
      }),
    );
    return {
      status: 'FCM_FAILED',
      deviceCount: params.deviceTokens.length,
      acceptedCount: 0,
      failedCount: params.deviceTokens.length,
      errorMessage,
    };
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/messages:send`;
  let acceptedCount = 0;
  let failedCount = 0;
  let firstMessageId: string | undefined;
  let lastError: string | undefined;
  const invalidTokens: string[] = [];

  for (const fcmToken of params.deviceTokens) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      // Data-only payload ensures Chrome invokes both onBackgroundMessage (in SW) and
      // onMessage (in foreground) cleanly without duplicate notifications and enables
      // verified delivery acknowledgements from the patient's browser.
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: fcmToken,
            data: {
              title: params.title,
              body: params.body,
              notificationId: params.notificationId,
              tokenNumber: params.tokenNumber,
              eventType: params.eventType,
              trackingPath: params.trackingPath,
            },
            webpush: {
              headers: {
                Urgency: params.eventType === 'TOKEN_CALLED' ? 'high' : 'normal',
                TTL: '300',
              },
              fcm_options: {
                link: params.trackingPath,
              },
            },
          },
        }),
        signal: controller.signal,
      });

      const bodyText = await response.text();
      let parsed: {
        name?: string;
        error?: { message?: string; status?: string; details?: Array<{ errorCode?: string }> };
      } = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        // non-JSON fallback
      }

      if (response.ok && parsed.name) {
        acceptedCount += 1;
        if (!firstMessageId) firstMessageId = parsed.name;
      } else {
        failedCount += 1;
        const fcmErrCode = parsed.error?.details?.find((d) => d.errorCode)?.errorCode || parsed.error?.status;
        if (fcmErrCode === 'UNREGISTERED' || fcmErrCode === 'INVALID_ARGUMENT' || response.status === 404) {
          invalidTokens.push(fcmToken);
        }
        lastError = `FCM HTTP ${response.status}: ${parsed.error?.message || bodyText.slice(0, 180)}`;
      }
    } catch (err) {
      failedCount += 1;
      lastError = err instanceof Error ? err.message : 'Network error reaching FCM HTTP v1 API.';
    } finally {
      clearTimeout(timeout);
    }
  }

  if (acceptedCount > 0) {
    console.log(
      '[FCM]',
      JSON.stringify({
        token: params.tokenNumber,
        eventType: params.eventType,
        status: 'FCM_ACCEPTED',
        acceptedCount,
        failedCount,
        fcmMessageId: firstMessageId,
      }),
    );
    return {
      status: 'FCM_ACCEPTED',
      fcmMessageId: firstMessageId,
      deviceCount: params.deviceTokens.length,
      acceptedCount,
      failedCount,
      invalidTokens: invalidTokens.length > 0 ? invalidTokens : undefined,
      note: 'Accepted by Firebase Cloud Messaging. Delivery is marked confirmed only after the patient browser receives and acknowledges the alert.',
      sentAt: new Date().toISOString(),
    };
  }

  console.error(
    '[FCM]',
    JSON.stringify({
      token: params.tokenNumber,
      eventType: params.eventType,
      status: 'FCM_FAILED',
      errorMessage: lastError,
    }),
  );
  return {
    status: 'FCM_FAILED',
    deviceCount: params.deviceTokens.length,
    acceptedCount: 0,
    failedCount,
    invalidTokens: invalidTokens.length > 0 ? invalidTokens : undefined,
    errorMessage: lastError || 'FCM rejected push notification request.',
  };
}

export function buildFirebaseMessagingServiceWorkerScript(): string {
  const web = getFcmPublicWebConfig();
  const safeConfigJson = JSON.stringify({
    apiKey: web.apiKey,
    authDomain: web.authDomain,
    projectId: web.projectId,
    messagingSenderId: web.messagingSenderId,
    appId: web.appId,
  });

  if (!web.webConfigured) {
    return `// Firebase Cloud Messaging Service Worker (waiting for free Firebase Spark web config)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
`;
  }

  return `/* Firebase Cloud Messaging Background Service Worker (Free Spark Plan) */
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

firebase.initializeApp(${safeConfigJson});
const messaging = firebase.messaging();

function sanitizeTrackingPath(rawPath) {
  if (typeof rawPath === 'string' && rawPath.startsWith('/') && !rawPath.startsWith('//')) {
    return rawPath;
  }
  return '/';
}

messaging.onBackgroundMessage((payload) => {
  const data = payload.data || {};
  const title = data.title || (payload.notification && payload.notification.title) || 'Hospital Queue Update';
  const body = data.body || (payload.notification && payload.notification.body) || 'Tap to view your live queue token status.';
  const trackingPath = sanitizeTrackingPath(data.trackingPath || '/');

  if (data.notificationId) {
    fetch('/api/public/push/' + encodeURIComponent(data.notificationId) + '/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'service_worker' }),
    }).catch(() => {});
  }

  return self.registration.showNotification(title, {
    body,
    data: { trackingPath },
    requireInteraction: data.eventType === 'TOKEN_CALLED',
    renotify: true,
    tag: data.tokenNumber ? 'medqueue-' + data.tokenNumber + '-' + (data.eventType || 'update') : undefined,
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = sanitizeTrackingPath(event.notification.data && event.notification.data.trackingPath);
  const fullTargetUrl = new URL(targetPath, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) {
            client.navigate(fullTargetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fullTargetUrl);
      }
    }),
  );
});
`;
}
