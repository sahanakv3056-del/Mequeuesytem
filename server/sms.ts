import type { SmsConfigStatus, SmsDeliveryStatus, SmsProvider, SmsType } from '../src/types/hospital.ts';
import { readConfiguredEnv } from './env.ts';

export const FAST2SMS_API_ENDPOINT = 'https://www.fast2sms.com/dev/bulkV2';

function readEnv(key: string): string {
  return readConfiguredEnv(key);
}

export function getActiveSmsProvider(smsProviderSetting?: SmsProvider): SmsProvider {
  if (smsProviderSetting === 'mock') return 'mock';
  if (smsProviderSetting === 'fast2sms') return 'fast2sms';
  if (smsProviderSetting === 'msg91') return 'msg91';
  const raw = (readEnv('SMS_PROVIDER') || 'mock').toLowerCase();
  if (raw === 'fast2sms') return 'fast2sms';
  if (raw === 'msg91') return 'msg91';
  return 'mock';
}

export function getMissingSmsConfigFields(type?: SmsType, provider?: SmsProvider): string[] {
  // Never require Fast2SMS API keys or TRAI DLT variables when SMS_PROVIDER is mock
  if (provider === 'mock') {
    return [];
  }
  const missing: string[] = [];
  if (!readEnv('SMS_API_KEY')) missing.push('SMS_API_KEY');
  if (!readEnv('SMS_SENDER_ID')) missing.push('SMS_SENDER_ID');
  if (!readEnv('SMS_DLT_ENTITY_ID')) missing.push('SMS_DLT_ENTITY_ID');

  if (!type || type === 'REGISTRATION_CONFIRMATION') {
    if (!readEnv('SMS_DLT_REG_TEMPLATE_ID')) missing.push('SMS_DLT_REG_TEMPLATE_ID');
  }
  if (!type || type === 'FIVE_MINUTE_REMINDER') {
    if (!readEnv('SMS_DLT_REMINDER_TEMPLATE_ID')) missing.push('SMS_DLT_REMINDER_TEMPLATE_ID');
  }

  return missing;
}

export function getSmsConfigStatus(
  smsEnabled = false,
  smsProviderSetting: SmsProvider = 'mock',
): SmsConfigStatus {
  const provider = getActiveSmsProvider(smsProviderSetting);
  const defaultCountryCode = (readEnv('SMS_DEFAULT_COUNTRY_CODE') || '91').replace(/\D/g, '') || '91';

  // In mock mode, never require Fast2SMS API keys or TRAI DLT variables
  if (provider === 'mock') {
    return {
      configured: false,
      dltReady: false,
      smsEnabled: false,
      provider: 'mock',
      endpointUrl: FAST2SMS_API_ENDPOINT,
      hasApiKey: false,
      hasSenderId: false,
      hasDltEntityId: false,
      hasRegTemplateId: false,
      hasReminderTemplateId: false,
      missingConfigFields: [],
      defaultCountryCode,
      modeLabel: 'DEMO SENT – NO REAL SMS (SMS_PROVIDER=mock · No Fast2SMS/DLT Credentials Required)',
    };
  }

  const hasApiKey = Boolean(readEnv('SMS_API_KEY'));
  const hasSenderId = Boolean(readEnv('SMS_SENDER_ID'));
  const hasDltEntityId = Boolean(readEnv('SMS_DLT_ENTITY_ID'));
  const hasRegTemplateId = Boolean(readEnv('SMS_DLT_REG_TEMPLATE_ID'));
  const hasReminderTemplateId = Boolean(readEnv('SMS_DLT_REMINDER_TEMPLATE_ID'));

  const missingConfigFields = getMissingSmsConfigFields(undefined, provider);
  const dltReady = missingConfigFields.length === 0;
  const configured = dltReady;

  let modeLabel = 'DEMONSTRATION MODE - NO REAL SMS DELIVERED';
  if (!dltReady) {
    modeLabel = `Fast2SMS DLT Incomplete — Missing ${missingConfigFields.length} Required Variable(s) (No Real SMS Sent)`;
  } else if (!smsEnabled) {
    modeLabel = 'Fast2SMS DLT Configured — Live SMS Dispatch Paused in Settings (No Real SMS Sent)';
  } else if (provider === 'fast2sms') {
    modeLabel = 'Fast2SMS Live (Approved DLT Route Active)';
  } else {
    modeLabel = 'MSG91 Live (Approved Flow Route Active)';
  }

  return {
    configured,
    dltReady,
    smsEnabled,
    provider,
    endpointUrl: FAST2SMS_API_ENDPOINT,
    hasApiKey,
    hasSenderId,
    hasDltEntityId,
    hasRegTemplateId,
    hasReminderTemplateId,
    missingConfigFields,
    defaultCountryCode,
    modeLabel,
  };
}

export function formatWaitDurationLabel(minutes: number): string {
  if (minutes <= 0) return 'Under 5 minutes (next in line)';
  if (minutes < 60) return `approx. ${minutes} minutes`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (mins === 0) return `approx. ${hrs} hr${hrs > 1 ? 's' : ''}`;
  return `approx. ${hrs} hr${hrs > 1 ? 's' : ''} ${mins} min`;
}

export function buildRegistrationSmsText(params: {
  patientName: string;
  tokenNumber: string;
  doctorName: string;
  estimatedWaitMinutes: number;
}): string {
  const waitLabel = formatWaitDurationLabel(params.estimatedWaitMinutes);
  return `Hello ${params.patientName}, your registration is successful. Your token number is ${params.tokenNumber}. Doctor: ${params.doctorName}. Estimated waiting time: ${waitLabel}. Thank you.`;
}

export function buildReminderSmsText(params: {
  patientName: string;
  tokenNumber: string;
  doctorName: string;
}): string {
  return `Hello ${params.patientName}, your token number ${params.tokenNumber} is approaching. Please reach the hospital within 5 minutes. Doctor: ${params.doctorName}. Thank you.`;
}

export function buildTokenCalledSmsText(params: {
  patientName: string;
  tokenNumber: string;
  doctorName: string;
  roomNumber: string;
}): string {
  return `Hello ${params.patientName}, your token number ${params.tokenNumber} is now being called by ${params.doctorName}. Please proceed to ${params.roomNumber}. Thank you.`;
}

function normalizePhoneForProvider(rawPhone: string, provider: SmsProvider, defaultCountryCode: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (provider === 'fast2sms') {
    if (digits.length === 12 && digits.startsWith('91')) {
      return digits.slice(2);
    }
    return digits.slice(-10);
  }
  if (digits.length === 10) {
    return `${defaultCountryCode}${digits}`;
  }
  return digits;
}

export interface SmsDispatchResult {
  status: SmsDeliveryStatus;
  provider: SmsProvider;
  requestId?: string;
  gatewayResponse?: string;
  errorMessage?: string;
  missingConfigFields?: string[];
  sentAt?: string;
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

function maskMobileForLog(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length <= 4) return '****';
  return `******${digits.slice(-4)}`;
}

function logSmsDispatch(info: {
  tokenNumber: string;
  type: SmsType;
  provider: SmsProvider;
  status: SmsDeliveryStatus;
  mobileNumber: string;
  requestId?: string;
  missingConfigFields?: string[];
  errorMessage?: string;
}) {
  const summary = {
    token: info.tokenNumber,
    type: info.type,
    provider: info.provider,
    status: info.status,
    mobile: maskMobileForLog(info.mobileNumber),
    ...(info.requestId ? { requestId: info.requestId } : {}),
    ...(info.missingConfigFields && info.missingConfigFields.length > 0
      ? { missingConfigFields: info.missingConfigFields }
      : {}),
    ...(info.errorMessage ? { note: info.errorMessage } : {}),
  };
  if (info.status === 'FAILED' || info.status === 'UNCONFIGURED') {
    console.error('[SMS]', JSON.stringify(summary));
  } else {
    console.log('[SMS]', JSON.stringify(summary));
  }
}

function createDemoModeSimulatedResult(reason?: string): SmsDispatchResult {
  const demoId = `DEMO-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  return {
    status: 'DEMO_SENT',
    provider: 'mock',
    requestId: demoId,
    gatewayResponse:
      reason || 'DEMO SENT – NO REAL SMS (Demonstration Mode)',
    sentAt: new Date().toISOString(),
  };
}

export async function diagnoseSmsGateway(
  smsEnabledInSettings: boolean,
  smsProviderSetting: SmsProvider = 'mock',
): Promise<SmsDiagnosticReport> {
  const cfg = getSmsConfigStatus(smsEnabledInSettings, smsProviderSetting);
  const rawMissingDlt = getMissingSmsConfigFields(undefined, cfg.provider);
  const blockingReasons: string[] = [];

  if (cfg.provider === 'mock') {
    blockingReasons.push(
      'DEMO SENT – NO REAL SMS: SMS_PROVIDER is set to "mock" by default. Fast2SMS API keys and TRAI DLT variables are NOT required in mock mode.',
    );
    blockingReasons.push(
      'Fast2SMS DLT integration remains ready for future activation once approved TRAI DLT credentials are configured and SMS Provider is switched to Fast2SMS in System Settings.',
    );
  } else {
    if (!cfg.hasApiKey) {
      blockingReasons.push('SMS_API_KEY is missing from backend server environment variables.');
    }
    if (rawMissingDlt.length > 0) {
      blockingReasons.push(
        `Missing required TRAI DLT configuration for Fast2SMS route "dlt": ${rawMissingDlt.join(', ')}.`,
      );
    }
    if (!smsEnabledInSettings) {
      blockingReasons.push(
        'Live SMS Dispatch is currently OFF in Hospital System Settings (settings.smsEnabled = false).',
      );
    }
  }

  let fast2smsProbe: SmsDiagnosticReport['fast2smsProbe'] = {
    called: false,
  };

  // When Fast2SMS is selected and SMS_API_KEY is available, probe the official DLT endpoint
  // strictly using route: "dlt" with empty numbers so no SMS is sent or billed, while capturing
  // the exact Fast2SMS API authentication / DLT validation error.
  if (cfg.provider === 'fast2sms' && cfg.hasApiKey) {
    const apiKey = readEnv('SMS_API_KEY');
    const senderId = readEnv('SMS_SENDER_ID');
    const dltTemplateId = readEnv('SMS_DLT_REG_TEMPLATE_ID');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(FAST2SMS_API_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          route: 'dlt',
          sender_id: senderId,
          message: dltTemplateId,
          variables_values: '',
          flash: 0,
          numbers: '',
        }),
        signal: controller.signal,
      });

      const bodyText = await response.text();
      let parsed: {
        return?: boolean;
        status_code?: number;
        request_id?: string;
        message?: string | string[];
      } = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        // non-JSON response handled below
      }

      const exactError = Array.isArray(parsed.message)
        ? parsed.message.join(', ')
        : typeof parsed.message === 'string'
          ? parsed.message
          : bodyText.slice(0, 240) || `HTTP ${response.status}`;

      fast2smsProbe = {
        called: true,
        httpStatus: response.status,
        fast2smsStatusCode: typeof parsed.status_code === 'number' ? parsed.status_code : undefined,
        returnFlag: typeof parsed.return === 'boolean' ? parsed.return : undefined,
        requestId: typeof parsed.request_id === 'string' ? parsed.request_id : undefined,
        exactError,
        rawResponseSnippet: bodyText.slice(0, 300),
      };
    } catch (err) {
      fast2smsProbe = {
        called: true,
        exactError:
          err instanceof Error && err.name === 'AbortError'
            ? 'Fast2SMS request timed out after 12 seconds.'
            : err instanceof Error
              ? err.message
              : 'Network error connecting to Fast2SMS.',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  const backendCallsFast2SmsOnRegister =
    cfg.provider === 'fast2sms' && cfg.dltReady && smsEnabledInSettings;

  return {
    checkedAt: new Date().toISOString(),
    provider: cfg.provider,
    route: 'dlt',
    endpointUrl: FAST2SMS_API_ENDPOINT,
    smsEnabledInSettings,
    hasApiKey: cfg.hasApiKey,
    hasSenderId: cfg.hasSenderId,
    hasDltEntityId: cfg.hasDltEntityId,
    hasRegTemplateId: cfg.hasRegTemplateId,
    hasReminderTemplateId: cfg.hasReminderTemplateId,
    missingConfigFields: cfg.missingConfigFields,
    dltReady: cfg.dltReady,
    backendCallsFast2SmsOnRegister,
    blockingReasons,
    fast2smsProbe,
    storageBackend: 'local-json',
    storageNote:
      'Fast2SMS request IDs and delivery statuses are persisted in the backend notifications store (Firebase Firestore is not provisioned yet).',
  };
}

export async function dispatchNormalSms(params: {
  mobileNumber: string;
  message: string;
  type: SmsType;
  smsEnabled?: boolean;
  smsProvider?: SmsProvider;
  templateVars: {
    patientName: string;
    tokenNumber: string;
    doctorName: string;
    waitingTime?: string;
  };
}): Promise<SmsDispatchResult> {
  const cfg = getSmsConfigStatus(Boolean(params.smsEnabled), params.smsProvider ?? 'mock');

  // Explicit Demonstration/Mock provider: disable all real Fast2SMS requests and never check DLT/API keys
  if (cfg.provider === 'mock') {
    const demoResult = createDemoModeSimulatedResult();
    logSmsDispatch({
      tokenNumber: params.templateVars.tokenNumber,
      type: params.type,
      provider: demoResult.provider,
      status: demoResult.status,
      mobileNumber: params.mobileNumber,
      requestId: demoResult.requestId,
    });
    return demoResult;
  }

  const missingForType = getMissingSmsConfigFields(params.type, cfg.provider);

  // Real SMS provider selected (e.g. Fast2SMS):
  // Never show DEMO_SENT when real SMS cannot be sent — report exact missing DLT/API config!
  if (missingForType.length > 0) {
    const unconfiguredResult: SmsDispatchResult = {
      status: 'UNCONFIGURED',
      provider: cfg.provider,
      missingConfigFields: missingForType,
      errorMessage: `Real SMS NOT sent via ${cfg.provider.toUpperCase()} (route: dlt). Missing required configuration: ${missingForType.join(', ')}.`,
    };
    logSmsDispatch({
      tokenNumber: params.templateVars.tokenNumber,
      type: params.type,
      provider: unconfiguredResult.provider,
      status: unconfiguredResult.status,
      mobileNumber: params.mobileNumber,
      missingConfigFields: missingForType,
      errorMessage: unconfiguredResult.errorMessage,
    });
    return unconfiguredResult;
  }

  // All DLT credentials are configured, but Live SMS Dispatch switch is turned off in System Settings
  if (!params.smsEnabled) {
    const pausedResult: SmsDispatchResult = {
      status: 'DISABLED_DEMO',
      provider: cfg.provider,
      errorMessage:
        'Real SMS NOT sent: Fast2SMS DLT configuration is present, but "Enable live Normal SMS dispatch" is currently unchecked in System Settings.',
      gatewayResponse: 'Live SMS dispatch paused in hospital settings — no real SMS sent.',
    };
    logSmsDispatch({
      tokenNumber: params.templateVars.tokenNumber,
      type: params.type,
      provider: pausedResult.provider,
      status: pausedResult.status,
      mobileNumber: params.mobileNumber,
      errorMessage: pausedResult.errorMessage,
    });
    return pausedResult;
  }

  const apiKey = readEnv('SMS_API_KEY');
  const senderId = readEnv('SMS_SENDER_ID');
  const dltTemplateId =
    params.type === 'REGISTRATION_CONFIRMATION'
      ? readEnv('SMS_DLT_REG_TEMPLATE_ID')
      : readEnv('SMS_DLT_REMINDER_TEMPLATE_ID');

  const normalizedPhone = normalizePhoneForProvider(params.mobileNumber, cfg.provider, cfg.defaultCountryCode);
  if (normalizedPhone.length < 10) {
    const invalidPhoneResult: SmsDispatchResult = {
      status: 'FAILED',
      provider: cfg.provider,
      errorMessage: 'Invalid recipient mobile number format for SMS gateway.',
    };
    logSmsDispatch({
      tokenNumber: params.templateVars.tokenNumber,
      type: params.type,
      provider: invalidPhoneResult.provider,
      status: invalidPhoneResult.status,
      mobileNumber: params.mobileNumber,
      errorMessage: invalidPhoneResult.errorMessage,
    });
    return invalidPhoneResult;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    if (cfg.provider === 'fast2sms') {
      // Strictly use Official Fast2SMS DLT route (never auto-switch to Quick/Promotional/OTP route)
      const variablesValues =
        params.type === 'REGISTRATION_CONFIRMATION'
          ? `${params.templateVars.patientName}|${params.templateVars.tokenNumber}|${params.templateVars.doctorName}|${params.templateVars.waitingTime || ''}`
          : `${params.templateVars.patientName}|${params.templateVars.tokenNumber}|${params.templateVars.doctorName}`;

      const payload = {
        route: 'dlt',
        sender_id: senderId,
        message: dltTemplateId,
        variables_values: variablesValues,
        flash: 0,
        numbers: normalizedPhone,
      };

      const response = await fetch(FAST2SMS_API_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const bodyText = await response.text();
      let parsed: {
        return?: boolean;
        status_code?: number;
        request_id?: string;
        message?: string | string[];
      } = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        // non-JSON response handled below
      }

      const requestId = typeof parsed.request_id === 'string' ? parsed.request_id : undefined;

      if (response.ok && parsed.return === true) {
        const acceptedResult: SmsDispatchResult = {
          status: 'SENT',
          provider: 'fast2sms',
          requestId,
          gatewayResponse: bodyText.slice(0, 300),
          sentAt: new Date().toISOString(),
        };
        logSmsDispatch({
          tokenNumber: params.templateVars.tokenNumber,
          type: params.type,
          provider: 'fast2sms',
          status: 'SENT',
          mobileNumber: params.mobileNumber,
          requestId,
        });
        return acceptedResult;
      }

      const errMsg = Array.isArray(parsed.message)
        ? parsed.message.join(', ')
        : parsed.message || `HTTP ${response.status}`;
      const codeDetail =
        typeof parsed.status_code === 'number' ? `, code ${parsed.status_code}` : '';

      const failedResult: SmsDispatchResult = {
        status: 'FAILED',
        provider: 'fast2sms',
        requestId,
        gatewayResponse: bodyText.slice(0, 300),
        errorMessage: `Fast2SMS API error (HTTP ${response.status}${codeDetail}): ${errMsg}`,
      };
      logSmsDispatch({
        tokenNumber: params.templateVars.tokenNumber,
        type: params.type,
        provider: 'fast2sms',
        status: 'FAILED',
        mobileNumber: params.mobileNumber,
        requestId,
        errorMessage: failedResult.errorMessage,
      });
      return failedResult;
    }

    // MSG91 Flow API v5 (ready for future approval)
    const msg91Payload = {
      template_id: dltTemplateId,
      short_url: '0',
      recipients: [
        {
          mobiles: normalizedPhone,
          var1: params.templateVars.patientName,
          var2: params.templateVars.tokenNumber,
          var3: params.templateVars.doctorName,
          ...(params.templateVars.waitingTime ? { var4: params.templateVars.waitingTime } : {}),
        },
      ],
    };

    const response = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(msg91Payload),
      signal: controller.signal,
    });

    const bodyText = await response.text();
    let parsed: { type?: string; request_id?: string; message?: string } = {};
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      // ignore non-json
    }

    const requestId = typeof parsed.request_id === 'string' ? parsed.request_id : undefined;

    if (response.ok && parsed.type === 'success') {
      const acceptedResult: SmsDispatchResult = {
        status: 'SENT',
        provider: 'msg91',
        requestId,
        gatewayResponse: bodyText.slice(0, 300),
        sentAt: new Date().toISOString(),
      };
      logSmsDispatch({
        tokenNumber: params.templateVars.tokenNumber,
        type: params.type,
        provider: 'msg91',
        status: 'SENT',
        mobileNumber: params.mobileNumber,
        requestId,
      });
      return acceptedResult;
    }

    const msg91Failed: SmsDispatchResult = {
      status: 'FAILED',
      provider: 'msg91',
      requestId,
      gatewayResponse: bodyText.slice(0, 300),
      errorMessage: `MSG91 API error: ${parsed.message || `HTTP ${response.status}`}`,
    };
    logSmsDispatch({
      tokenNumber: params.templateVars.tokenNumber,
      type: params.type,
      provider: 'msg91',
      status: 'FAILED',
      mobileNumber: params.mobileNumber,
      requestId,
      errorMessage: msg91Failed.errorMessage,
    });
    return msg91Failed;
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const networkFailed: SmsDispatchResult = {
      status: 'FAILED',
      provider: cfg.provider,
      errorMessage: isTimeout
        ? 'Fast2SMS request timed out after 12 seconds.'
        : err instanceof Error
          ? err.message
          : 'Network error connecting to SMS gateway',
    };
    logSmsDispatch({
      tokenNumber: params.templateVars.tokenNumber,
      type: params.type,
      provider: cfg.provider,
      status: 'FAILED',
      mobileNumber: params.mobileNumber,
      errorMessage: networkFailed.errorMessage,
    });
    return networkFailed;
  } finally {
    clearTimeout(timeout);
  }
}
