import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type AppMode = 'test' | 'live';

const appEnvStorage = new AsyncLocalStorage<AppMode>();
const SANDBOX_EPHEMERAL_RZP_SECRET = crypto.randomBytes(32).toString('hex');

export function cleanEnv(raw: string | undefined): string {
  const s = (raw || '').replace(/^\uFEFF/, '').replace(/[\r\n]+/g, '').trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

export function getProcessDefaultAppMode(): AppMode {
  const raw = cleanEnv(process.env.BIR_APP_MODE).toLowerCase();
  return raw === 'live' ? 'live' : 'test';
}

export function isEnvSwitchAllowed(): boolean {
  const defaultMode = getProcessDefaultAppMode();
  if (defaultMode === 'test') return true;
  return cleanEnv(process.env.ALLOW_ENV_SWITCH).toLowerCase() === 'true';
}

export function getCurrentAppMode(): AppMode {
  return appEnvStorage.getStore() ?? getProcessDefaultAppMode();
}

export function runWithAppMode<T>(mode: AppMode, fn: () => T): T {
  return appEnvStorage.run(mode, fn);
}

export interface EnvPaths {
  mode: AppMode;
  dbPath: string;
  backupDir: string;
  privateKycDir: string;
  uploadsDir: string;
  sessionCookieName: string;
}

function resolveValidDbEnvPath(raw: string | undefined): string | null {
  const cleaned = cleanEnv(raw);
  if (!cleaned || /^\d+$/.test(cleaned)) return null;
  if (!/\.(?:db|sqlite|sqlite3)$/i.test(cleaned)) return null;
  return path.resolve(cleaned);
}

export function getEnvPaths(mode: AppMode = getCurrentAppMode()): EnvPaths {
  const cwd = process.cwd();
  const dataDir = path.resolve(cwd, 'data');

  if (mode === 'test') {
    const testDbPath = resolveValidDbEnvPath(process.env.TEST_DB_PATH);
    return {
      mode: 'test',
      dbPath: testDbPath || path.join(dataDir, 'marketplace_test.db'),
      backupDir: path.join(dataDir, 'test_backups'),
      privateKycDir: path.join(dataDir, 'test_private_kyc'),
      uploadsDir: path.resolve(cwd, 'uploads', 'test'),
      sessionCookieName: 'mp_session_test',
    };
  }

  const liveDbPath = resolveValidDbEnvPath(process.env.LIVE_DB_PATH) || resolveValidDbEnvPath(process.env.DB_PATH);
  return {
    mode: 'live',
    dbPath: liveDbPath || path.join(dataDir, 'marketplace.db'),
    backupDir: path.join(dataDir, 'backups'),
    privateKycDir: path.join(dataDir, 'private_kyc'),
    uploadsDir: path.resolve(cwd, 'uploads'),
    sessionCookieName: 'mp_session',
  };
}

export function ensureEnvDirectories(mode: AppMode): EnvPaths {
  const paths = getEnvPaths(mode);
  for (const dir of [path.dirname(paths.dbPath), paths.backupDir, paths.privateKycDir, paths.uploadsDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return paths;
}

export interface FirebaseAppletPublicConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

let cachedFirebaseConfig: FirebaseAppletPublicConfig | null | undefined;

export function getFirebasePublicConfig(): FirebaseAppletPublicConfig | null {
  if (cachedFirebaseConfig !== undefined) return cachedFirebaseConfig;
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) {
    cachedFirebaseConfig = null;
    return null;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebaseAppletPublicConfig>;
    if (!raw.projectId || raw.projectId === 'remixed-project-id') {
      cachedFirebaseConfig = null;
      return null;
    }
    cachedFirebaseConfig = {
      projectId: String(raw.projectId),
      appId: String(raw.appId || ''),
      apiKey: String(raw.apiKey || ''),
      authDomain: String(raw.authDomain || ''),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || '(default)'),
      storageBucket: String(raw.storageBucket || ''),
      messagingSenderId: String(raw.messagingSenderId || ''),
    };
    return cachedFirebaseConfig;
  } catch {
    cachedFirebaseConfig = null;
    return null;
  }
}

export interface ModeRazorpayResolution {
  config: {
    keyId: string;
    keySecret: string;
    mode: 'test' | 'live';
    isSandboxSimulated: boolean;
  } | null;
  mode: 'test' | 'live' | 'live_locked' | 'unconfigured';
  liveApproved: boolean;
  isSandboxSimulated: boolean;
}

export function getRazorpayStateForMode(mode: AppMode = getCurrentAppMode()): ModeRazorpayResolution {
  if (mode === 'test') {
    const testKeyId = cleanEnv(process.env.RAZORPAY_TEST_KEY_ID) || cleanEnv(process.env.RAZORPAY_KEY_ID);
    const testKeySecret = cleanEnv(process.env.RAZORPAY_TEST_KEY_SECRET) || cleanEnv(process.env.RAZORPAY_KEY_SECRET);

    // Strictly prevent any rzp_live_* credential from executing inside TEST Sandbox
    if (/^rzp_test_[A-Za-z0-9]{8,}$/.test(testKeyId) && testKeySecret.length >= 8) {
      return {
        config: {
          keyId: testKeyId,
          keySecret: testKeySecret,
          mode: 'test',
          isSandboxSimulated: false,
        },
        mode: 'test',
        liveApproved: false,
        isSandboxSimulated: false,
      };
    }

    // Built-in isolated Sandbox Razorpay Test Simulator when external rzp_test_* keys are unset
    return {
      config: {
        keyId: 'rzp_test_bir_sandbox',
        keySecret: SANDBOX_EPHEMERAL_RZP_SECRET,
        mode: 'test',
        isSandboxSimulated: true,
      },
      mode: 'test',
      liveApproved: false,
      isSandboxSimulated: true,
    };
  }

  // LIVE mode strict credential lookup
  const liveKeyId = cleanEnv(process.env.RAZORPAY_LIVE_KEY_ID) || cleanEnv(process.env.RAZORPAY_KEY_ID);
  const liveKeySecret = cleanEnv(process.env.RAZORPAY_LIVE_KEY_SECRET) || cleanEnv(process.env.RAZORPAY_KEY_SECRET);
  const liveApproved = cleanEnv(process.env.RAZORPAY_LIVE_APPROVED).toLowerCase() === 'true';

  if (!/^rzp_(live|test)_[A-Za-z0-9]{8,}$/.test(liveKeyId) || liveKeySecret.length < 8) {
    return { config: null, mode: 'unconfigured', liveApproved, isSandboxSimulated: false };
  }
  const keyMode: 'test' | 'live' = liveKeyId.startsWith('rzp_live_') ? 'live' : 'test';
  if (keyMode === 'live' && !liveApproved) {
    return { config: null, mode: 'live_locked', liveApproved: false, isSandboxSimulated: false };
  }
  return {
    config: {
      keyId: liveKeyId,
      keySecret: liveKeySecret,
      mode: keyMode,
      isSandboxSimulated: false,
    },
    mode: keyMode,
    liveApproved,
    isSandboxSimulated: false,
  };
}

export function getRazorpayWebhookSecretForMode(mode: AppMode = getCurrentAppMode()): string {
  if (mode === 'test') {
    return cleanEnv(process.env.RAZORPAY_TEST_WEBHOOK_SECRET) || cleanEnv(process.env.RAZORPAY_WEBHOOK_SECRET);
  }
  return cleanEnv(process.env.RAZORPAY_LIVE_WEBHOOK_SECRET) || cleanEnv(process.env.RAZORPAY_WEBHOOK_SECRET);
}

export function getAdminPasscodeForMode(mode: AppMode = getCurrentAppMode()): string {
  const raw =
    mode === 'test'
      ? process.env.TEST_ADMIN_PASSCODE || process.env.ADMIN_PASSCODE || ''
      : process.env.LIVE_ADMIN_PASSCODE || process.env.ADMIN_PASSCODE || '';
  return cleanEnv(raw).normalize('NFC');
}

export function getEncryptionSecretForMode(mode: AppMode = getCurrentAppMode()): string {
  if (mode === 'test') {
    return cleanEnv(process.env.TEST_DATA_ENCRYPTION_KEY) || cleanEnv(process.env.DATA_ENCRYPTION_KEY);
  }
  return cleanEnv(process.env.LIVE_DATA_ENCRYPTION_KEY) || cleanEnv(process.env.DATA_ENCRYPTION_KEY);
}

export function getSmsOtpKeyForMode(mode: AppMode = getCurrentAppMode()): string | null {
  // Never hit a live SMS gateway in Sandbox TEST mode
  if (mode === 'test') return null;
  const k = cleanEnv(process.env.SMS_OTP_API_KEY);
  return k.length >= 8 ? k : null;
}
