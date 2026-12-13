import { getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import type { FcmPublicWebConfig } from '../types/hospital';

export interface FcmForegroundMessage {
  notificationId?: string;
  tokenNumber?: string;
  eventType?: string;
  trackingPath?: string;
  title: string;
  body: string;
}

export interface ChromePushDiagnostics {
  isSecureContext: boolean;
  browserSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  canRequest: boolean;
  reason: string | null;
}

/**
 * Checks whether Chrome / current browser satisfies all prerequisites for
 * Web Push & Firebase Cloud Messaging (HTTPS or localhost, Notification API,
 * Service Workers, PushManager, and permission state).
 */
export function getChromePushDiagnostics(): ChromePushDiagnostics {
  if (typeof window === 'undefined') {
    return {
      isSecureContext: false,
      browserSupported: false,
      permission: 'unsupported',
      canRequest: false,
      reason: 'Browser push notifications are only available in a browser window.',
    };
  }

  const host = window.location.hostname;
  const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  const isSecureContext = Boolean(window.isSecureContext || window.location.protocol === 'https:' || isLocalhost);

  if (!isSecureContext) {
    return {
      isSecureContext: false,
      browserSupported: false,
      permission: 'Notification' in window ? Notification.permission : 'unsupported',
      canRequest: false,
      reason:
        'Google Chrome requires HTTPS (or http://localhost) for Firebase Cloud Messaging push notifications. Open this app over HTTPS or localhost.',
    };
  }

  const browserSupported =
    'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  if (!browserSupported) {
    return {
      isSecureContext: true,
      browserSupported: false,
      permission: 'unsupported',
      canRequest: false,
      reason:
        'This browser does not support Web Push notifications (Notification API, Service Worker, or PushManager is unavailable). Try Google Chrome on desktop or Android.',
    };
  }

  const permission = Notification.permission;
  if (permission === 'denied') {
    return {
      isSecureContext: true,
      browserSupported: true,
      permission: 'denied',
      canRequest: false,
      reason:
        'Notifications are blocked for this site in Chrome. Click the tune/lock icon to the left of the address bar -> Site settings -> Notifications -> Allow, then reload this page.',
    };
  }

  return {
    isSecureContext: true,
    browserSupported: true,
    permission,
    canRequest: true,
    reason: null,
  };
}

function getOrInitFirebaseWebApp(webConfig: FcmPublicWebConfig) {
  return getApps().length > 0
    ? getApps()[0]
    : initializeApp({
        apiKey: webConfig.apiKey,
        authDomain: webConfig.authDomain,
        projectId: webConfig.projectId,
        messagingSenderId: webConfig.messagingSenderId,
        appId: webConfig.appId,
      });
}

export async function subscribeBrowserToFcm(webConfig: FcmPublicWebConfig): Promise<
  | { ok: true; fcmToken: string }
  | { ok: false; reason: string }
> {
  if (!webConfig.webConfigured) {
    return {
      ok: false,
      reason: `Firebase Cloud Messaging web config is not configured yet (${webConfig.missingWebFields.join(', ')}).`,
    };
  }

  const diag = getChromePushDiagnostics();
  if (!diag.isSecureContext || !diag.browserSupported) {
    return {
      ok: false,
      reason: diag.reason || 'Push notifications are not supported in this browser context.',
    };
  }

  if (diag.permission === 'denied') {
    return {
      ok: false,
      reason:
        diag.reason ||
        'Notifications are blocked in Chrome. Allow notifications in Chrome site settings and reload.',
    };
  }

  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return {
      ok: false,
      reason:
        'Firebase Cloud Messaging is not supported in this Chrome window (for example, some Incognito or restricted iframe sessions disable PushManager). Open the app in a normal Chrome HTTPS tab.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      reason:
        permission === 'denied'
          ? 'Browser notification permission was denied. In Chrome, click the tune/lock icon in the address bar -> Notifications -> Allow, then reload.'
          : 'Notification permission prompt was dismissed. Click "Enable Chrome Push Alerts" again and choose Allow.',
    };
  }

  const app = getOrInitFirebaseWebApp(webConfig);

  // Register the Firebase Messaging Service Worker and wait until it is active
  // before requesting the FCM registration token to avoid Chrome first-load races.
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
    scope: '/',
  });
  await navigator.serviceWorker.ready;
  if (registration.installing) {
    await new Promise<void>((resolve) => {
      const worker = registration.installing;
      if (!worker) {
        resolve();
        return;
      }
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated' || worker.state === 'redundant') {
          resolve();
        }
      });
      setTimeout(resolve, 3500);
    });
  }

  const messaging = getMessaging(app);
  const fcmToken = await getToken(messaging, {
    vapidKey: webConfig.vapidKey,
    serviceWorkerRegistration: registration,
  });

  if (!fcmToken) {
    return {
      ok: false,
      reason: 'Firebase did not return an FCM device token. Verify your VAPID key and Firebase Web App config.',
    };
  }

  return { ok: true, fcmToken };
}

export async function listenToForegroundFcm(
  webConfig: FcmPublicWebConfig,
  onReceive: (msg: FcmForegroundMessage) => void,
): Promise<(() => void) | null> {
  if (!webConfig.webConfigured || typeof window === 'undefined') return null;
  const diag = getChromePushDiagnostics();
  if (!diag.isSecureContext || !diag.browserSupported) return null;

  const supported = await isSupported().catch(() => false);
  if (!supported) return null;

  const app = getOrInitFirebaseWebApp(webConfig);
  const messaging = getMessaging(app);
  const unsubscribe = onMessage(messaging, (payload: MessagePayload) => {
    const data = payload.data || {};
    const title = data.title || payload.notification?.title || 'Hospital Queue Update';
    const body = data.body || payload.notification?.body || 'Check your live queue status.';
    const rawPath = data.trackingPath || '/';
    const trackingPath = rawPath.startsWith('/') && !rawPath.startsWith('//') ? rawPath : '/';

    // If the Chrome tab is currently unfocused/backgrounded while still open,
    // also display a clickable Chrome desktop notification via the active Service Worker.
    if (
      typeof document !== 'undefined' &&
      document.visibilityState !== 'visible' &&
      'Notification' in window &&
      Notification.permission === 'granted' &&
      'serviceWorker' in navigator
    ) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            data: { trackingPath },
            requireInteraction: data.eventType === 'TOKEN_CALLED',
            tag: data.tokenNumber ? `medqueue-${data.tokenNumber}-${data.eventType || 'update'}` : undefined,
          }),
        )
        .catch(() => {});
    }

    onReceive({
      notificationId: data.notificationId,
      tokenNumber: data.tokenNumber,
      eventType: data.eventType,
      trackingPath,
      title,
      body,
    });
  });

  return unsubscribe;
}
