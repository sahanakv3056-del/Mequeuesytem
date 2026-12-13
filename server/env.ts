import crypto from 'crypto';

const PLACEHOLDER_ENV_PATTERN =
  /^(MY_[A-Z0-9_]+|YOUR_[A-Z0-9_]+|CHANGE[_-]?ME([_-][A-Z0-9_]+)?|REPLACE[_-]?(ME|WITH[_-][A-Z0-9_]+)|PLACEHOLDER([_-][A-Z0-9_]+)?|<[^>]+>|\[[^\]]+\])$/i;

function stripWrappingQuotes(value: string): string {
  let result = value.trim();
  while (
    result.length >= 2 &&
    ((result.startsWith('"') && result.endsWith('"')) ||
      (result.startsWith("'") && result.endsWith("'")))
  ) {
    result = result.slice(1, -1).trim();
  }
  return result;
}

/**
 * Reads a server-side environment variable and treats empty strings,
 * literal empty quote pairs ("" / ''), or unedited template placeholders as unset.
 */
export function readConfiguredEnv(key: string): string {
  const raw = process.env[key];
  if (typeof raw !== 'string') return '';
  const cleaned = stripWrappingQuotes(raw);
  if (!cleaned) return '';
  if (cleaned === key || PLACEHOLDER_ENV_PATTERN.test(cleaned)) {
    return '';
  }
  return cleaned;
}

/**
 * Constant-time string equality using SHA-256 digests so comparison timing
 * does not leak secret length or character prefixes.
 */
export function timingSafeStringEqual(input: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(input, 'utf-8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf-8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Resolves whether DEMO MODE is active.
 * - If DEMO_MODE=true (or 1/on), DEMO MODE is enabled explicitly.
 * - If DEMO_MODE=false (or 0/off), DEMO MODE is disabled explicitly.
 * - If DEMO_MODE is unset, defaults to settingsDemoModeActive outside production.
 */
export function isDemoModeEnvEnabled(settingsDemoModeActive: boolean): boolean {
  const raw = readConfiguredEnv('DEMO_MODE').toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on') {
    return true;
  }
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') {
    return false;
  }
  return Boolean(settingsDemoModeActive) && process.env.NODE_ENV !== 'production';
}

