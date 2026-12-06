import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createServer as createViteServer } from 'vite';
import type { SQLInputValue } from 'node:sqlite';
import { getApps as getFirebaseAdminApps, initializeApp as initializeFirebaseAdminApp } from 'firebase-admin/app';
import { getAuth as getFirebaseAdminAuth } from 'firebase-admin/auth';
import { db, generateUniqueReferralCode, generateUniqueStaffCode, initAllEnvironmentDatabases, newId } from './server/db.ts';
import {
  getAdminPasscodeForMode,
  getCurrentAppMode,
  getEnvPaths,
  getFirebasePublicConfig,
  getProcessDefaultAppMode,
  getRazorpayStateForMode,
  getRazorpayWebhookSecretForMode,
  getSmsOtpKeyForMode,
  isEnvSwitchAllowed,
  runWithAppMode,
  type AppMode,
} from './server/envConfig.ts';
import {
  getSandboxSummary,
  resetSandboxTestDatabase,
  seedSandboxTestData,
} from './server/sandboxSeed.ts';
import {
  hashPassword,
  verifyPassword,
  needsPasswordRehash,
  createSession,
  revokeAllUserSessions,
  setSessionCookie,
  clearSessionCookie,
  extractToken,
  hashToken,
  getUserFromRequest,
  verifyCsrfForCookieMutations,
  requireAuth,
  requireRole,
  requireStaffPermission,
  isSuperAdminUser,
  isAdminUser,
  hasStaffPermission,
  MANAGER_OPERATIONAL_PERMISSIONS,
  STAFF_PERMISSION_KEYS,
  WORKER_LIKE_ROLES,
  isWorkerLikeRole,
  maskPhone,
  createNotification,
  type AuthedRequest,
  type StaffPermissionKey,
  type UserRole,
} from './server/auth.ts';
import {
  getClientIp,
  getUserAgent,
  encryptField,
  decryptField,
  getFieldEncryptionKeyInfo,
  warnIfEncryptionKeyMissing,
  generateTotpSecret,
  buildOtpAuthUri,
  verifyTotpCode,
  generateRecoveryCodesForUser,
  consumeRecoveryCode,
  recordAuditLog,
  verifyAuditLogChain,
  notifySuperAdmins,
  raiseSecurityAlert,
  recordLoginEvent,
  securityHeadersMiddleware,
  createRateLimiter,
  verifyBufferMagicBytes,
  createDatabaseBackup,
  verifyBackupIntegrity,
  testBackupRestoreToStaging,
  restoreDatabaseBackup,
  reconcileBackupRecords,
  listBackupsWithStatus,
  startAutoBackupScheduler,
} from './server/security.ts';
import {
  registerSseClient,
  removeSseClient,
  emitToUser,
  emitToAdmins,
  broadcastEvent,
} from './server/realtime.ts';
import { INDIA_LOCATIONS } from './server/indiaLocations.ts';

initAllEnvironmentDatabases(() => seedSandboxTestData());
runWithAppMode('live', () => warnIfEncryptionKeyMissing());

const app = express();
const PORT = Number(process.env.PORT || 3000);

function getActiveUploadsDir(): string {
  const dir = getEnvPaths(getCurrentAppMode()).uploadsDir;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getActivePrivateKycDir(): string {
  const dir = getEnvPaths(getCurrentAppMode()).privateKycDir;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeadersMiddleware);
app.use((req, res, next) => {
  const rawUrl = req.originalUrl || req.url || '/';
  const qIdx = rawUrl.indexOf('?');
  const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    res.status(400).json({ error: 'Malformed request path.' });
    return;
  }
  const hasTraversal =
    rawPath.includes('\\') ||
    decodedPath.includes('\\') ||
    /(?:^|\/)\.\.(?:\/|$)/.test(rawPath) ||
    /(?:^|\/)\.\.(?:\/|$)/.test(decodedPath);
  if (hasTraversal) {
    res.status(403).json({ error: 'Forbidden path.' });
    return;
  }
  const isSensitivePath =
    /^\/(?:data|server|skills)(?:\/|$)/i.test(decodedPath) ||
    /^\/\.env/i.test(decodedPath) ||
    /^\/\.git(?:\/|$)/i.test(decodedPath) ||
    /^\/(?:server\.ts|package\.json|package-lock\.json|bun\.lock|tsconfig\.json|vite\.config\.ts|metadata\.json)$/i.test(decodedPath) ||
    /\.(?:db|db-wal|db-shm|sqlite|sqlite3)$/i.test(decodedPath);
  if (isSensitivePath) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
  next();
});
const defaultJsonParser = express.json({
  limit: '6mb',
  verify: (req, _res, buf) => {
    (req as AuthedRequest).rawBody = buf;
  },
});
const uploadJsonParser = express.json({ limit: '18mb' });
app.use((req, res, next) => {
  if (req.path === '/api/uploads') {
    uploadJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});
app.use((req, res, next) => {
  const headerEnv = typeof req.headers['x-bir-environment'] === 'string' ? req.headers['x-bir-environment'].trim().toLowerCase() : '';
  const queryEnv = typeof req.query.env === 'string' ? req.query.env.trim().toLowerCase() : '';
  const requestedEnv = headerEnv || queryEnv;
  const defaultMode = getProcessDefaultAppMode();
  let resolvedMode: AppMode = defaultMode;
  if (requestedEnv === 'test' || requestedEnv === 'live') {
    if (isEnvSwitchAllowed()) {
      resolvedMode = requestedEnv;
    } else if (requestedEnv !== defaultMode) {
      if (req.path.startsWith('/api/sandbox') || requestedEnv === 'test') {
        res.status(403).json({ error: 'Sandbox TEST mode is locked off when BIR_APP_MODE=live.' });
        return;
      }
    }
  }
  res.setHeader('X-BIR-Environment', resolvedMode);
  runWithAppMode(resolvedMode, () => next());
});
app.use(verifyCsrfForCookieMutations);

const authLimiter = createRateLimiter({
  bucket: 'auth',
  windowMs: 15 * 60 * 1000,
  max: 45,
  alertOnExceed: true,
  message: 'Too many authentication requests from this IP. Please wait before trying again.',
});
const adminAuthLimiter = createRateLimiter({
  bucket: 'admin_auth',
  windowMs: 15 * 60 * 1000,
  max: 20,
  alertOnExceed: true,
  message: 'Too many administrator authentication attempts. Please try again later.',
});
const uploadLimiter = createRateLimiter({
  bucket: 'uploads',
  windowMs: 10 * 60 * 1000,
  max: 40,
});
const paymentLimiter = createRateLimiter({
  bucket: 'payments',
  windowMs: 10 * 60 * 1000,
  max: 40,
  alertOnExceed: true,
});
const generalApiLimiter = createRateLimiter({
  bucket: 'api',
  windowMs: 60 * 1000,
  max: 240,
});

app.use('/api/', generalApiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/otp', authLimiter);
app.use('/api/auth/password-reset', authLimiter);
app.use('/api/admin/login', adminAuthLimiter);
app.use('/api/admin/claim', adminAuthLimiter);

const STRONG_PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;

function verifyUserSecondFactor(userId: string, mfaSecretEnc: string | null | undefined, code: unknown): { ok: boolean; usedRecovery?: boolean } {
  if (typeof code !== 'string' || !code.trim()) return { ok: false };
  const raw = code.trim();
  const secret = decryptField(mfaSecretEnc);
  if (secret && /^\d{6}$/.test(raw.replace(/\s+/g, ''))) {
    if (verifyTotpCode(secret, raw)) {
      return { ok: true };
    }
  }
  if (/^[A-Z0-9-]{6,16}$/i.test(raw) && consumeRecoveryCode(userId, raw)) {
    return { ok: true, usedRecovery: true };
  }
  return { ok: false };
}

function requireSuperAdminAudited(req: AuthedRequest, res: express.Response, next: express.NextFunction): void {
  const user = req.user ?? getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!isSuperAdminUser(user)) {
    const ip = getClientIp(req);
    const ua = getUserAgent(req);
    recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      actorLabel: user.email || user.mobile || user.full_name,
      action: 'super_admin_access_denied',
      targetType: 'route',
      targetId: req.originalUrl,
      ipAddress: ip,
      userAgent: ua,
      status: 'denied',
    });
    raiseSecurityAlert({
      severity: 'high',
      category: 'unauthorized_admin_access',
      title: 'Unauthorized Super Admin Route Access Attempt',
      description: `User "${user.full_name}" (${user.role}) attempted to access ${req.method} ${req.originalUrl}.`,
      userId: user.id,
      ipAddress: ip,
      metadata: { path: req.originalUrl, role: user.role },
      notifyOwner: true,
    });
    res.status(403).json({ error: 'Only the authorized Super Admin owner can access Security & Backup controls.' });
    return;
  }
  req.user = user;
  next();
}

function haversineKm(lat1: number | null, lng1: number | null, lat2: number | null, lng2: number | null): number | null {
  if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function getSetting(key: string, fallback: string): string {
  const row = db.prepare('SELECT value FROM platform_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const SERVER_STARTED_AT = new Date().toISOString();

function getConfiguredAdminPasscode(): string {
  return getAdminPasscodeForMode(getCurrentAppMode());
}

function verifyAdminPasscode(provided: string, configured: string): boolean {
  const cleanProvided = provided.replace(/^\uFEFF/, '').trim().normalize('NFC');
  const cleanConfigured = configured.trim().normalize('NFC');
  if (!cleanProvided || !cleanConfigured) return false;
  const a = crypto.createHash('sha256').update(cleanProvided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(cleanConfigured, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function cleanEnvValue(raw: string | undefined): string {
  const s = (raw || '').replace(/^\uFEFF/, '').replace(/[\r\n]+/g, '').trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function getConfiguredMapsKey(): string | null {
  const k = cleanEnvValue(process.env.VITE_GOOGLE_MAPS_API_KEY);
  return k.length >= 16 ? k : null;
}

interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  mode: 'test' | 'live';
  isSandboxSimulated: boolean;
}

function getRazorpayState() {
  return getRazorpayStateForMode(getCurrentAppMode());
}

function getConfiguredRazorpay(): RazorpayConfig | null {
  return getRazorpayState().config;
}

function getConfiguredGoogleClientId(): string | null {
  const id = cleanEnvValue(process.env.GOOGLE_OAUTH_CLIENT_ID);
  return id.endsWith('.apps.googleusercontent.com') && id.length >= 25 ? id : null;
}

function getConfiguredSmsOtpKey(): string | null {
  return getSmsOtpKeyForMode(getCurrentAppMode());
}

function getFirebaseAuthVerifier() {
  const cfg = getFirebasePublicConfig();
  if (!cfg?.projectId) return null;
  if (getFirebaseAdminApps().length === 0) {
    initializeFirebaseAdminApp({ projectId: cfg.projectId });
  }
  return getFirebaseAdminAuth();
}

const adminAuthAttempts = new Map<string, { count: number; resetAt: number }>();

function checkAdminAttemptLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = adminAuthAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (now > entry.resetAt) {
    adminAuthAttempts.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= 5) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true };
}

function recordAdminFailure(ip: string): void {
  const now = Date.now();
  const entry = adminAuthAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    adminAuthAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

function clearAdminFailures(ip: string): void {
  adminAuthAttempts.delete(ip);
}

const adminDiagAttempts = new Map<string, { count: number; resetAt: number }>();

function checkAdminDiagLimit(ip: string): boolean {
  const now = Date.now();
  const entry = adminDiagAttempts.get(ip);
  if (!entry || now > entry.resetAt) {
    adminDiagAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

function findValidReferrer(rawCode: string, excludeUserId?: string): { id: string; full_name: string; referred_by_user_id: string | null } | null {
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized || !/^[A-Z0-9-]{4,24}$/.test(normalized)) return null;
  const row = db
    .prepare(
      "SELECT id, full_name, referred_by_user_id FROM users WHERE UPPER(referral_code) = ? AND is_catalog_provider = 0 AND status = 'active'"
    )
    .get(normalized) as { id: string; full_name: string; referred_by_user_id: string | null } | undefined;
  if (!row) return null;
  if (excludeUserId && row.id === excludeUserId) return null;
  return row;
}

function applyReferralCodeForUser(
  referredUserId: string,
  referredUserName: string,
  rawCode: string
): { ok: true; discountAmount: number; referrerName: string } | { ok: false; error: string } {
  const normalized = rawCode.trim().toUpperCase();
  const referrer = findValidReferrer(normalized, referredUserId);
  if (!referrer) {
    return { ok: false, error: 'Invalid or inactive referral code. Please check the code with your friend.' };
  }
  if (referrer.referred_by_user_id === referredUserId) {
    return { ok: false, error: 'Mutual circular referrals are not permitted.' };
  }

  const discountAmount = Math.max(10, Number(getSetting('referral_discount_amount', '100')) || 100);
  const now = new Date().toISOString();
  const referralId = newId('ref');
  const referrerRewardId = newId('rwd');
  const referredRewardId = newId('rwd');

  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db
      .prepare('SELECT id, referred_by_user_id FROM users WHERE id = ?')
      .get(referredUserId) as { id: string; referred_by_user_id: string | null } | undefined;
    if (!existing) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'Account not found.' };
    }
    if (existing.referred_by_user_id) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'A referral code has already been applied to this account.' };
    }

    const upd = db
      .prepare('UPDATE users SET referred_by_user_id = ?, updated_at = ? WHERE id = ? AND referred_by_user_id IS NULL')
      .run(referrer.id, now, referredUserId);
    if (upd.changes !== 1) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'A referral code has already been applied to this account.' };
    }

    db.prepare(`
      INSERT INTO referrals (id, referrer_user_id, referred_user_id, referral_code, discount_amount, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'credited', ?)
    `).run(referralId, referrer.id, referredUserId, normalized, discountAmount, now);

    db.prepare(`
      INSERT INTO referral_rewards (id, user_id, referral_id, role_side, discount_amount, status, created_at)
      VALUES (?, ?, ?, 'referrer', ?, 'available', ?)
    `).run(referrerRewardId, referrer.id, referralId, discountAmount, now);

    db.prepare(`
      INSERT INTO referral_rewards (id, user_id, referral_id, role_side, discount_amount, status, created_at)
      VALUES (?, ?, ?, 'referred', ?, 'available', ?)
    `).run(referredRewardId, referredUserId, referralId, discountAmount, now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const notifReferrer = createNotification(
    referrer.id,
    'referral_reward',
    `Referral Reward Unlocked (₹${discountAmount} Off)`,
    `${referredUserName} joined using your code ${normalized}! Both of you received ₹${discountAmount} off your next service booking.`,
    'account',
    referralId
  );
  const notifReferred = createNotification(
    referredUserId,
    'referral_reward',
    `Welcome Referral Discount (₹${discountAmount} Off)`,
    `You received ₹${discountAmount} off your next booking from ${referrer.full_name}'s referral code.`,
    'workers',
    referralId
  );
  emitToUser(referrer.id, 'notification', notifReferrer);
  emitToUser(referredUserId, 'notification', notifReferred);

  return { ok: true, discountAmount, referrerName: referrer.full_name };
}

type UploadScope = 'general' | 'kyc' | 'booking' | 'avatar' | 'machine' | 'product' | 'resale';

function extractUploadFilename(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const clean = url.trim().split('?')[0];
  const m = clean.match(/^\/uploads\/([a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|pdf|mp4|webm))$/);
  return m ? m[1] : null;
}

function markUploadScope(urlOrFilename: unknown, userId: string, scope: UploadScope, allowAdmin = false): void {
  const filename =
    extractUploadFilename(urlOrFilename) ||
    (typeof urlOrFilename === 'string' && /^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|pdf|mp4|webm)$/.test(urlOrFilename)
      ? urlOrFilename
      : null);
  if (!filename) return;
  let updated = false;
  if (allowAdmin) {
    const r = db.prepare('UPDATE uploaded_files SET scope = ? WHERE filename = ?').run(scope, filename);
    updated = Number(r.changes || 0) > 0;
  } else {
    const r = db.prepare('UPDATE uploaded_files SET scope = ? WHERE filename = ? AND uploader_user_id = ?').run(scope, filename, userId);
    updated = Number(r.changes || 0) > 0;
  }
  if (scope === 'kyc' && updated) {
    const activeUploadsDir = getActiveUploadsDir();
    const activePrivateKycDir = getActivePrivateKycDir();
    const pubPath = path.resolve(activeUploadsDir, filename);
    const privPath = path.resolve(activePrivateKycDir, filename);
    if (
      pubPath.startsWith(activeUploadsDir + path.sep) &&
      privPath.startsWith(activePrivateKycDir + path.sep) &&
      fs.existsSync(pubPath) &&
      !fs.existsSync(privPath)
    ) {
      try {
        fs.renameSync(pubPath, privPath);
      } catch {
        // Non-fatal fallback: /uploads/:filename still enforces KYC auth via uploaded_files & documents tables
      }
    }
  }
}

// Serve uploaded files safely with strict ownership & role-based access for private files
app.get('/uploads/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|pdf|mp4|webm)$/.test(filename)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }
  const activeUploadsDir = getActiveUploadsDir();
  const activePrivateKycDir = getActivePrivateKycDir();
  const privateResolved = path.resolve(activePrivateKycDir, filename);
  const publicResolved = path.resolve(activeUploadsDir, filename);
  const privateExists = privateResolved.startsWith(activePrivateKycDir + path.sep) && fs.existsSync(privateResolved);
  const publicExists = publicResolved.startsWith(activeUploadsDir + path.sep) && fs.existsSync(publicResolved);
  const resolved = privateExists ? privateResolved : publicExists ? publicResolved : null;
  if (!resolved) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  const fileUrl = `/uploads/${filename}`;
  const meta = db.prepare('SELECT uploader_user_id, scope FROM uploaded_files WHERE filename = ?').get(filename) as
    | { uploader_user_id: string; scope: UploadScope }
    | undefined;
  const docRow = db.prepare('SELECT user_id FROM documents WHERE file_url = ? LIMIT 1').get(fileUrl) as
    | { user_id: string }
    | undefined;
  const bookingRows = db
    .prepare('SELECT customer_id, provider_user_id, photos_json, video_url FROM bookings WHERE photos_json LIKE ? OR video_url = ? LIMIT 20')
    .all(`%${filename}%`, fileUrl) as Array<{ customer_id: string; provider_user_id: string; photos_json: string; video_url?: string }>;
  const matchedBookings = bookingRows.filter(
    (b) => b.video_url === fileUrl || safeJsonParse<string[]>(b.photos_json, []).includes(fileUrl)
  );
  const machineRow = db
    .prepare('SELECT id, photos_json FROM machine_listings WHERE photos_json LIKE ? LIMIT 10')
    .all(`%${filename}%`) as Array<{ id: string; photos_json: string }>;
  const isMachinePhoto = machineRow.some((m) => safeJsonParse<string[]>(m.photos_json, []).includes(fileUrl));
  const isProductPhoto = Boolean(db.prepare('SELECT id FROM shop_products WHERE image_url = ? LIMIT 1').get(fileUrl));
  const isAvatarPhoto = Boolean(db.prepare('SELECT id FROM users WHERE avatar_url = ? LIMIT 1').get(fileUrl));
  const resaleRows = db
    .prepare('SELECT id, photos_json FROM resale_listings WHERE photos_json LIKE ? LIMIT 10')
    .all(`%${filename}%`) as Array<{ id: string; photos_json: string }>;
  const isResalePhoto = resaleRows.some((r) => safeJsonParse<string[]>(r.photos_json, []).includes(fileUrl));

  let effectiveScope: UploadScope = meta?.scope || 'general';
  if (docRow || privateExists) {
    effectiveScope = 'kyc';
  } else if (matchedBookings.length > 0) {
    effectiveScope = 'booking';
  } else if (effectiveScope === 'general') {
    if (isProductPhoto) effectiveScope = 'product';
    else if (isMachinePhoto) effectiveScope = 'machine';
    else if (isResalePhoto) effectiveScope = 'resale';
    else if (isAvatarPhoto) effectiveScope = 'avatar';
  }

  const isPublicCatalogAsset =
    !privateExists &&
    (effectiveScope === 'machine' ||
      effectiveScope === 'avatar' ||
      effectiveScope === 'product' ||
      effectiveScope === 'resale');
  if (!isPublicCatalogAsset) {
    const user = getUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required to access protected files.' });
      return;
    }

    const isAdmin = isAdminUser(user);
    const isUploader = Boolean(meta && meta.uploader_user_id === user.id);
    const isDocOwner = Boolean(docRow && docRow.user_id === user.id);
    const isKycStaff = effectiveScope === 'kyc' && (isAdmin || hasStaffPermission(user, 'verify_kyc'));
    const isBookingParticipant = matchedBookings.some((b) => b.customer_id === user.id || b.provider_user_id === user.id);
    const isBookingStaff = effectiveScope === 'booking' && (isAdmin || hasStaffPermission(user, 'manage_bookings'));

    const allowed =
      isAdmin ||
      isUploader ||
      (effectiveScope === 'kyc' && (isDocOwner || isKycStaff)) ||
      (effectiveScope === 'booking' && (isBookingParticipant || isBookingStaff));

    if (!allowed) {
      recordAuditLog({
        actorUserId: user.id,
        actorRole: user.role,
        actorLabel: user.email || user.mobile || user.full_name,
        action: 'unauthorized_file_access',
        targetType: 'upload',
        targetId: filename,
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        status: 'denied',
        metadata: { scope: effectiveScope, privateStorage: privateExists },
      });
      res.status(403).json({ error: 'You do not have permission to access this protected document.' });
      return;
    }

    recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      actorLabel: user.email || user.mobile || user.full_name,
      action: 'sensitive_document_accessed',
      targetType: 'upload',
      targetId: filename,
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: { scope: effectiveScope, privateStorage: privateExists },
    });
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (filename.endsWith('.pdf')) {
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  }
  res.sendFile(resolved);
});

app.use('/uploads', (_req, res) => {
  res.status(404).json({ error: 'File not found.' });
});

// Upload file (base64 image/pdf <= 3MB or repair video <= 12MB with magic-byte verification)
app.post('/api/uploads', uploadLimiter, requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { mimeType, base64Data, purpose } = req.body as { mimeType?: string; base64Data?: string; purpose?: string };
  const extMap: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  };
  if (!mimeType || !extMap[mimeType] || typeof base64Data !== 'string') {
    res.status(400).json({ error: 'Only PNG, JPEG, WebP, PDF, MP4, or WebM uploads are supported.' });
    return;
  }
  const isVideo = mimeType === 'video/mp4' || mimeType === 'video/webm';
  const maxBytes = isVideo ? 12 * 1024 * 1024 : 3 * 1024 * 1024;
  const cleanB64 = base64Data.replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.length === 0 || buffer.length > maxBytes) {
    res.status(400).json({
      error: isVideo ? 'Repair video size must be between 1 byte and 12 MB.' : 'File size must be between 1 byte and 3 MB.',
    });
    return;
  }
  if (!verifyBufferMagicBytes(buffer, mimeType)) {
    const ip = getClientIp(req);
    recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      actorLabel: user.full_name,
      action: 'upload_spoofed_file_blocked',
      targetType: 'upload',
      ipAddress: ip,
      userAgent: getUserAgent(req),
      status: 'denied',
      metadata: { declaredMime: mimeType, sizeBytes: buffer.length },
    });
    raiseSecurityAlert({
      severity: 'medium',
      category: 'malicious_upload',
      title: 'Suspicious File Signature Blocked',
      description: `Upload rejected because file magic bytes did not match declared type (${mimeType}).`,
      userId: user.id,
      ipAddress: ip,
      metadata: { declaredMime: mimeType },
    });
    res.status(400).json({ error: 'Invalid or corrupted file content. File signature does not match declared file type.' });
    return;
  }
  const allowedPurposes: UploadScope[] = ['general', 'kyc', 'booking', 'avatar', 'machine', 'product', 'resale'];
  const scope: UploadScope = typeof purpose === 'string' && allowedPurposes.includes(purpose as UploadScope) ? (purpose as UploadScope) : 'general';
  const fname = `${newId('file')}.${extMap[mimeType]}`;
  const targetDir = scope === 'kyc' ? getActivePrivateKycDir() : getActiveUploadsDir();
  fs.writeFileSync(path.join(targetDir, fname), buffer);
  db.prepare(`
    INSERT INTO uploaded_files (filename, uploader_user_id, scope, mime_type, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(fname, user.id, scope, mimeType, new Date().toISOString());
  res.json({ url: `/uploads/${fname}` });
});

// Public configuration & integration readiness
app.get('/api/config/public', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const activeMode = getCurrentAppMode();
  const adminRow = db.prepare("SELECT COUNT(*) as c FROM users WHERE role IN ('admin', 'super_admin')").get() as { c: number };
  const adminMobileMissingRow = db
    .prepare("SELECT COUNT(*) as c FROM users WHERE role IN ('admin', 'super_admin') AND (mobile IS NULL OR TRIM(mobile) = '') AND password_hash IS NOT NULL AND password_hash != ''")
    .get() as { c: number };
  const rzpState = getRazorpayState();
  const rzp = rzpState.config;
  const googleClientId = getConfiguredGoogleClientId();
  const encInfo = getFieldEncryptionKeyInfo();
  const firebaseCfg = getFirebasePublicConfig();
  const mapsKey = getConfiguredMapsKey();
  res.json({
    appMode: activeMode,
    allowEnvSwitch: isEnvSwitchAllowed(),
    sandboxEnabled: activeMode === 'test',
    dbLabel: activeMode === 'test' ? 'marketplace_test.db' : 'marketplace.db',
    googleMapsConfigured: Boolean(mapsKey),
    simulatedMapsActive: activeMode === 'test' || !mapsKey,
    razorpayConfigured: Boolean(rzp),
    razorpayKeyId: rzp ? rzp.keyId : null,
    razorpayMode: rzpState.mode,
    razorpayLiveApproved: rzpState.liveApproved,
    razorpaySandboxSimulated: rzpState.isSandboxSimulated,
    firebaseConfigured: Boolean(firebaseCfg),
    firebaseTestAuthEnabled: activeMode === 'test' && Boolean(firebaseCfg),
    googleOAuthConfigured: Boolean(googleClientId),
    googleOAuthClientId: googleClientId,
    smsOtpConfigured: Boolean(getConfiguredSmsOtpKey()),
    encryptionConfigured: encInfo.persistent,
    adminPasscodeConfigured: Boolean(getConfiguredAdminPasscode()),
    adminClaimed: adminRow.c > 0,
    adminNeedsMobileBind: adminMobileMissingRow.c > 0,
    simpleModeSupported: true,
    serverStartedAt: SERVER_STARTED_AT,
    commissionRatePct: Number(getSetting('commission_rate_pct', '10')),
    supportPhone: getSetting('support_phone', '+91-1800-120-4590'),
    supportEmail: getSetting('support_email', 'support@allinoneservicemarketplace.in'),
    upiMerchantVpa: getSetting('upi_merchant_vpa', 'marketplace@upi'),
    upiMerchantName: getSetting('upi_merchant_name', 'BIR'),
    cancellationFreeWindowHours: Number(getSetting('cancellation_free_window_hours', '4')),
    referralDiscountAmount: Number(getSetting('referral_discount_amount', '100')),
    referralMaxDiscountPct: Number(getSetting('referral_max_discount_pct', '50')),
  });
});

// Single-use short-lived SSE auth tickets (supports iframe/mobile environments where cookies are blocked)
const sseTickets = new Map<string, { userId: string; role: string; mode: AppMode; expiresAt: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sseTickets.entries()) {
    if (now > v.expiresAt) sseTickets.delete(k);
  }
}, 60 * 1000).unref();

app.post('/api/events/ticket', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const ticket = crypto.randomBytes(24).toString('hex');
  sseTickets.set(ticket, {
    userId: user.id,
    role: user.role,
    mode: getCurrentAppMode(),
    expiresAt: Date.now() + 30 * 1000,
  });
  res.json({ ticket });
});

// Real-time SSE stream
app.get('/api/events', (req: AuthedRequest, res) => {
  let authedId: string | null = null;
  let authedRole: string | null = null;
  const activeMode = getCurrentAppMode();

  const cookieOrBearerUser = getUserFromRequest(req);
  if (cookieOrBearerUser) {
    authedId = cookieOrBearerUser.id;
    authedRole = cookieOrBearerUser.role;
  } else if (typeof req.query.ticket === 'string' && req.query.ticket.length > 0) {
    const ticket = req.query.ticket;
    const entry = sseTickets.get(ticket);
    sseTickets.delete(ticket); // strictly single-use
    if (entry && entry.mode === activeMode && entry.expiresAt >= Date.now()) {
      const dbUser = db
        .prepare("SELECT id, role, status, locked_until FROM users WHERE id = ? AND status = 'active'")
        .get(entry.userId) as { id: string; role: string; status: string; locked_until: string | null } | undefined;
      if (dbUser && (!dbUser.locked_until || new Date(dbUser.locked_until).getTime() <= Date.now())) {
        authedId = dbUser.id;
        authedRole = dbUser.role;
      }
    }
  }

  if (!authedId || !authedRole) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const streamId = newId('sse');
  registerSseClient(streamId, authedId, authedRole, res, activeMode);
  res.write(`event: connected\ndata: ${JSON.stringify({ userId: authedId, role: authedRole, mode: activeMode })}\n\n`);

  const timer = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(timer);
      removeSseClient(streamId);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(timer);
    removeSseClient(streamId);
  });
});

// ==================== AUTHENTICATION (MOBILE NUMBER OTP ONLY — MODULE 6) ====================
function normalizeIndianMobile(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let digits = raw.replace(/[\s()-]+/g, '').trim();
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

async function dispatchSmsOtpMessage(mobile10Digits: string, code: string): Promise<{ ok: boolean; error?: string }> {
  const apiKey = getConfiguredSmsOtpKey();
  if (!apiKey) {
    return { ok: false, error: 'SMS_OTP_API_KEY is not configured.' };
  }
  const webhookUrl = cleanEnvValue(process.env.SMS_OTP_WEBHOOK_URL);
  const message = `Your BIR login OTP is ${code}. Valid for 5 minutes. Do not share with anyone.`;
  try {
    if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'x-api-key': apiKey,
        },
        body: JSON.stringify({ to: `+91${mobile10Digits}`, mobile: mobile10Digits, otp: code, message }),
      });
      if (!resp.ok) {
        return { ok: false, error: `SMS gateway returned status ${resp.status}.` };
      }
      return { ok: true };
    }
    const resp = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        route: 'otp',
        variables_values: code,
        numbers: mobile10Digits,
      }),
    });
    if (!resp.ok) {
      return { ok: false, error: `SMS OTP gateway rejected request (status ${resp.status}).` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach SMS OTP gateway.' };
  }
}

function rejectLegacyAuthMethod(_req: express.Request, res: express.Response): void {
  res.status(410).json({
    error: 'BIR uses Mobile Number + OTP authentication only. Email, password, and Google login are disabled.',
    mobileOtpOnly: true,
  });
}

app.post('/api/auth/register', rejectLegacyAuthMethod);
app.post('/api/auth/login', rejectLegacyAuthMethod);
app.post('/api/auth/google', rejectLegacyAuthMethod);
app.post('/api/auth/password-reset/request', rejectLegacyAuthMethod);
app.post('/api/auth/password-reset/verify', rejectLegacyAuthMethod);

app.post('/api/auth/otp/request', async (req, res) => {
  const isTestMode = getCurrentAppMode() === 'test';
  if (!isTestMode && !getConfiguredSmsOtpKey()) {
    res.status(503).json({
      error: 'Live SMS OTP delivery requires SMS_OTP_API_KEY in server configuration.',
      requiresConfig: 'SMS_OTP_API_KEY',
    });
    return;
  }
  const { mobile, purpose } = (req.body || {}) as { mobile?: string; purpose?: 'login' | 'admin_claim' };
  const cleanMobile = normalizeIndianMobile(mobile);
  if (!cleanMobile) {
    res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
    return;
  }
  const otpPurpose: 'login' | 'admin_claim' = purpose === 'admin_claim' ? 'admin_claim' : 'login';

  if (!isTestMode) {
    // Enforce 45-second per-mobile resend cooldown and 5 requests per 10 minutes in LIVE mode
    const fortyFiveSecAgo = new Date(Date.now() - 45 * 1000).toISOString();
    const latest = db
      .prepare('SELECT created_at FROM otp_tokens WHERE identifier = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1')
      .get(cleanMobile, otpPurpose) as { created_at: string } | undefined;
    if (latest && latest.created_at > fortyFiveSecAgo) {
      res.status(429).json({ error: 'Please wait 45 seconds before requesting another OTP.' });
      return;
    }
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const recentCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM otp_tokens WHERE identifier = ? AND created_at > ?')
        .get(cleanMobile, tenMinAgo) as { c: number }
    ).c;
    if (recentCount >= 5) {
      res.status(429).json({ error: 'Too many OTP requests for this mobile number. Please wait 10 minutes.' });
      return;
    }
  }

  const isSeededTestNumber = /^90000000(?:0[1-9]|10)$/.test(cleanMobile);
  const code = isTestMode && isSeededTestNumber ? '123456' : String(crypto.randomInt(100000, 1000000));
  const otpId = newId('otp');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
  const saltedCodeHash = hashToken(`${otpId}:${otpPurpose}:${cleanMobile}:${code}`);

  db.prepare(`
    INSERT INTO otp_tokens (id, identifier, purpose, code_hash, expires_at, consumed, failed_attempts, created_at)
    VALUES (?, ?, ?, ?, ?, 0, 0, ?)
  `).run(otpId, cleanMobile, otpPurpose, saltedCodeHash, expiresAt, now.toISOString());

  if (!isTestMode) {
    const delivery = await dispatchSmsOtpMessage(cleanMobile, code);
    if (!delivery.ok) {
      db.prepare('DELETE FROM otp_tokens WHERE id = ?').run(otpId);
      res.status(502).json({
        error: delivery.error || 'SMS OTP delivery failed. Verify SMS_OTP_API_KEY configuration.',
      });
      return;
    }
  }

  recordAuditLog({
    actorRole: 'anonymous',
    actorLabel: maskPhone(cleanMobile),
    action: isTestMode ? 'sandbox_test_otp_generated' : 'mobile_otp_dispatched',
    targetType: 'otp',
    targetId: otpId,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { purpose: otpPurpose, mode: isTestMode ? 'test' : 'live' },
  });

  if (isTestMode) {
    res.json({
      sent: true,
      expiresInSeconds: 300,
      sandboxTestOtp: true,
      testOtpPreview: code,
      message: `Sandbox Test OTP generated (${code}). Live SMS is disabled in Test Mode.`,
    });
    return;
  }

  res.json({ sent: true, expiresInSeconds: 300, message: 'OTP sent to your mobile number.' });
});

app.post('/api/auth/otp/verify', (req, res) => {
  const isTestMode = getCurrentAppMode() === 'test';
  if (!isTestMode && !getConfiguredSmsOtpKey()) {
    res.status(503).json({
      error: 'SMS OTP service is not configured yet (SMS_OTP_API_KEY required).',
      requiresConfig: 'SMS_OTP_API_KEY',
    });
    return;
  }
  const clientIp = getClientIp(req);
  const userAgent = getUserAgent(req);
  const {
    mobile,
    code,
    purpose,
    fullName,
    role,
    skills,
    workerCategory,
    vehicleType,
    vehicleNumber,
    payoutUpi,
    emergencyReady,
    businessName,
    shopName,
    shopCategory,
    referralCode,
    state,
    district,
    village,
    pinCode,
    address,
    preferredLanguage,
    lat,
    lng,
    adminPasscode,
    mfaCode,
  } = (req.body || {}) as Record<string, unknown>;

  const cleanMobile = normalizeIndianMobile(mobile);
  if (!cleanMobile || typeof code !== 'string' || !/^\d{4,8}$/.test(code.trim())) {
    res.status(400).json({ error: 'Valid 10-digit mobile number and numeric OTP are required.' });
    return;
  }

  const otpPurpose: 'login' | 'admin_claim' = purpose === 'admin_claim' ? 'admin_claim' : 'login';
  const accountLockRow = db
    .prepare('SELECT id, failed_login_count, locked_until FROM users WHERE mobile IN (?, ?)')
    .get(cleanMobile, `+91${cleanMobile}`) as
    | { id: string; failed_login_count: number; locked_until: string | null }
    | undefined;
  if (accountLockRow?.locked_until && new Date(accountLockRow.locked_until).getTime() > Date.now()) {
    const retrySec = Math.max(1, Math.ceil((new Date(accountLockRow.locked_until).getTime() - Date.now()) / 1000));
    res.status(423).json({ error: `Account temporarily locked due to repeated failed attempts. Try again in ${retrySec}s.` });
    return;
  }

  const tokenRow = db
    .prepare(`
      SELECT id, code_hash, expires_at, failed_attempts
      FROM otp_tokens
      WHERE identifier = ? AND purpose = ? AND consumed = 0
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(cleanMobile, otpPurpose) as
    | { id: string; code_hash: string; expires_at: string; failed_attempts: number }
    | undefined;

  if (!tokenRow || new Date(tokenRow.expires_at).getTime() < Date.now()) {
    res.status(400).json({ error: 'OTP has expired or was not requested. Please request a new OTP.' });
    return;
  }
  if ((tokenRow.failed_attempts || 0) >= 5) {
    db.prepare('UPDATE otp_tokens SET consumed = 1 WHERE id = ?').run(tokenRow.id);
    res.status(429).json({ error: 'Too many invalid OTP attempts. Please request a new OTP.' });
    return;
  }
  const expectedHash = hashToken(`${tokenRow.id}:${otpPurpose}:${cleanMobile}:${code.trim()}`);
  if (tokenRow.code_hash !== expectedHash) {
    const nextAttempts = (tokenRow.failed_attempts || 0) + 1;
    db.prepare('UPDATE otp_tokens SET failed_attempts = ?, consumed = CASE WHEN ? >= 5 THEN 1 ELSE 0 END WHERE id = ?').run(
      nextAttempts,
      nextAttempts,
      tokenRow.id
    );
    if (accountLockRow) {
      const nextUserFails = (accountLockRow.failed_login_count || 0) + 1;
      const lockUntil = nextUserFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      db.prepare('UPDATE users SET failed_login_count = ?, locked_until = COALESCE(?, locked_until), updated_at = ? WHERE id = ?').run(
        nextUserFails,
        lockUntil,
        new Date().toISOString(),
        accountLockRow.id
      );
      if (nextUserFails === 5) {
        raiseSecurityAlert({
          severity: 'medium',
          category: 'account_lockout',
          title: 'Account Temporarily Locked After Failed OTP Attempts',
          description: `Account ${maskPhone(cleanMobile)} was locked for 15 minutes after 5 failed OTP attempts.`,
          userId: accountLockRow.id,
          ipAddress: clientIp,
        });
      }
    }
    recordLoginEvent({
      userId: accountLockRow?.id,
      identifier: cleanMobile,
      roleAttempted: otpPurpose === 'admin_claim' ? 'admin' : 'mobile_otp',
      ipAddress: clientIp,
      userAgent,
      success: false,
      failureReason: 'invalid_otp',
    });
    res.status(401).json({ error: `Incorrect OTP code (${5 - nextAttempts} attempt(s) remaining).` });
    return;
  }

  const now = new Date().toISOString();
  const prevReqToken = extractToken(req);
  if (prevReqToken) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(prevReqToken));
  }

  // Super Admin first-time claim via Mobile Number + OTP + ADMIN_PASSCODE
  if (otpPurpose === 'admin_claim') {
    const limit = checkAdminAttemptLimit(clientIp);
    if (!limit.allowed) {
      res.status(429).json({ error: `Too many failed administrator attempts. Try again in ${limit.retryAfterSec}s.` });
      return;
    }
    const envPasscode = getConfiguredAdminPasscode();
    if (envPasscode) {
      const providedPass = typeof adminPasscode === 'string' ? adminPasscode.trim() : '';
      if (!providedPass || !verifyAdminPasscode(providedPass, envPasscode)) {
        recordAdminFailure(clientIp);
        res.status(403).json({
          error: 'Valid server ADMIN_PASSCODE is required to claim Super Admin access.',
          requiresAdminPasscode: true,
        });
        return;
      }
    }
    const cleanName = typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim().slice(0, 100) : 'BIR Super Admin';
    const adminId = newId('adm');
    const ownReferralCode = generateUniqueReferralCode();

    db.exec('BEGIN IMMEDIATE');
    try {
      const existingAdminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
      if (existingAdminCount > 0) {
        db.exec('ROLLBACK');
        res.status(403).json({ error: 'A Super Admin account is already registered. Please sign in with your admin mobile number + OTP.' });
        return;
      }
      const dupMob = db
        .prepare('SELECT id FROM users WHERE mobile IN (?, ?)')
        .get(cleanMobile, `+91${cleanMobile}`) as { id: string } | undefined;
      if (dupMob) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'This mobile number is already registered. Use a dedicated admin mobile number.' });
        return;
      }
      db.prepare('UPDATE otp_tokens SET consumed = 1 WHERE id = ?').run(tokenRow.id);
      db.prepare(`
        INSERT INTO users (id, full_name, mobile, role, status, preferred_language, mobile_verified, is_catalog_provider, is_super_admin, referral_code, last_login_at, last_login_ip, last_login_ua, created_at, updated_at)
        VALUES (?, ?, ?, 'admin', 'active', 'en', 1, 0, 1, ?, ?, ?, ?, ?, ?)
      `).run(adminId, cleanName, cleanMobile, ownReferralCode, now, clientIp, userAgent, now, now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    clearAdminFailures(clientIp);
    const { token, sessionId } = createSession(adminId, { ipAddress: clientIp, userAgent, mfaVerified: false, role: 'admin' });
    setSessionCookie(res, token);
    recordAuditLog({
      actorUserId: adminId,
      actorRole: 'admin',
      actorLabel: maskPhone(cleanMobile),
      action: 'super_admin_claimed_otp',
      targetType: 'user',
      targetId: adminId,
      ipAddress: clientIp,
      userAgent,
      status: 'success',
    });
    const adminUser = db.prepare(`
      SELECT id, full_name, email, mobile, role, status, avatar_url, preferred_language, state, district, village, pin_code, address, lat, lng, email_verified, mobile_verified, referral_code, referred_by_user_id, is_super_admin, mfa_enabled
      FROM users WHERE id = ?
    `).get(adminId) as Record<string, unknown>;
    res.status(201).json({ token, user: { ...adminUser, session_id: sessionId } });
    return;
  }

  // Standard Mobile OTP Login / Signup
  const existingRow = db.prepare(`
    SELECT u.id, u.full_name, u.email, u.mobile, u.role, u.status, u.avatar_url,
           u.preferred_language, u.state, u.district, u.village, u.pin_code, u.address, u.lat, u.lng,
           u.email_verified, u.mobile_verified, u.referral_code, u.referred_by_user_id,
           u.is_super_admin, u.mfa_enabled, u.mfa_secret_enc, u.last_login_ip, u.last_login_ua,
           sp.id as sp_id, sp.staff_code as sp_code, sp.staff_role as sp_role,
           sp.manager_user_id as sp_manager_user_id, sp.department as sp_department,
           sp.designation as sp_designation, sp.bio as sp_bio,
           sp.permissions_json as sp_permissions_json, sp.is_active as sp_is_active
    FROM users u
    LEFT JOIN staff_profiles sp ON sp.user_id = u.id
    WHERE u.mobile IN (?, ?)
  `).get(cleanMobile, `+91${cleanMobile}`) as
    | (Record<string, unknown> & {
        id: string;
        full_name: string;
        mobile: string | null;
        role: string;
        status: string;
        is_super_admin: number;
        mfa_enabled: number;
        mfa_secret_enc: string | null;
        last_login_ip: string | null;
        last_login_ua: string | null;
        sp_id: string | null;
        sp_code: string | null;
        sp_role: 'manager' | 'employee' | null;
        sp_manager_user_id: string | null;
        sp_department: string | null;
        sp_designation: string | null;
        sp_bio: string | null;
        sp_permissions_json: string | null;
        sp_is_active: number | null;
      })
    | undefined;

  if (existingRow) {
    if (existingRow.status === 'suspended') {
      res.status(403).json({ error: 'Your account has been suspended. Please contact your Administrator.' });
      return;
    }
    if ((existingRow.role === 'manager' || existingRow.role === 'employee') && (!existingRow.sp_id || existingRow.sp_is_active !== 1)) {
      res.status(403).json({ error: 'Your staff account is deactivated. Please contact your Administrator.' });
      return;
    }

    const envPasscode = getConfiguredAdminPasscode();
    if (existingRow.role === 'admin' && envPasscode) {
      const limit = checkAdminAttemptLimit(clientIp);
      if (!limit.allowed) {
        res.status(429).json({ error: `Too many failed administrator attempts. Try again in ${limit.retryAfterSec}s.` });
        return;
      }
      if (typeof adminPasscode !== 'string' || !adminPasscode.trim() || !verifyAdminPasscode(adminPasscode, envPasscode)) {
        recordAdminFailure(clientIp);
        res.status(403).json({
          error: 'Administrator login requires your server ADMIN_PASSCODE along with mobile OTP.',
          requiresAdminPasscode: true,
        });
        return;
      }
      clearAdminFailures(clientIp);
    }

    if (existingRow.mfa_enabled === 1) {
      const mfaCheck = verifyUserSecondFactor(existingRow.id, existingRow.mfa_secret_enc, mfaCode);
      if (!mfaCheck.ok) {
        res.status(403).json({
          error: mfaCode
            ? 'Invalid 2FA authenticator or recovery code.'
            : 'Two-factor authentication (2FA) is active. Enter your 6-digit authenticator code or recovery code.',
          requiresMfa: true,
        });
        return;
      }
    }

    db.prepare('UPDATE otp_tokens SET consumed = 1 WHERE id = ?').run(tokenRow.id);
    db.prepare('UPDATE users SET mobile_verified = 1, failed_login_count = 0, locked_until = NULL, last_login_at = ?, last_login_ip = ?, last_login_ua = ?, updated_at = ? WHERE id = ?').run(
      now,
      clientIp,
      userAgent,
      now,
      existingRow.id
    );

    const { token, sessionId } = createSession(existingRow.id, {
      ipAddress: clientIp,
      userAgent,
      mfaVerified: existingRow.mfa_enabled === 1,
      role: existingRow.role,
    });
    setSessionCookie(res, token);

    recordLoginEvent({
      userId: existingRow.id,
      identifier: cleanMobile,
      roleAttempted: existingRow.role,
      ipAddress: clientIp,
      userAgent,
      success: true,
    });
    recordAuditLog({
      actorUserId: existingRow.id,
      actorRole: existingRow.role,
      actorLabel: maskPhone(cleanMobile),
      action: existingRow.role === 'admin' ? 'admin_otp_login_success' : 'user_otp_login_success',
      targetType: 'session',
      targetId: sessionId,
      ipAddress: clientIp,
      userAgent,
      status: 'success',
    });

    const staff_profile =
      existingRow.sp_id && existingRow.sp_code && existingRow.sp_role
        ? {
            id: existingRow.sp_id,
            staff_code: existingRow.sp_code,
            staff_role: existingRow.sp_role,
            manager_user_id: existingRow.sp_manager_user_id,
            department: existingRow.sp_department || 'Operations',
            designation: existingRow.sp_designation || '',
            bio: existingRow.sp_bio || '',
            permissions: safeJsonParse<StaffPermissionKey[]>(existingRow.sp_permissions_json, []).filter((p) =>
              (STAFF_PERMISSION_KEYS as readonly string[]).includes(p)
            ),
            is_active: existingRow.sp_is_active ?? 1,
          }
        : null;

    const {
      mfa_secret_enc: _mfaSec,
      last_login_ip: _llip,
      last_login_ua: _llua,
      sp_id: _spId,
      sp_code: _spCode,
      sp_role: _spRole,
      sp_manager_user_id: _spMgr,
      sp_department: _spDept,
      sp_designation: _spDesig,
      sp_bio: _spBio,
      sp_permissions_json: _spPerms,
      sp_is_active: _spActive,
      ...safeUser
    } = existingRow;

    res.json({ token, user: { ...safeUser, session_id: sessionId, staff_profile } });
    return;
  }

  // New user registration via verified OTP
  if (typeof fullName !== 'string' || fullName.trim().length < 2) {
    // Do NOT consume OTP yet — ask client to complete Full Name & Role step using the same verified OTP
    res.status(400).json({
      error: 'Enter your full name and account role to finish creating your BIR account.',
      requiresSignupProfile: true,
    });
    return;
  }

  const normalizedSignupRole = role === 'ride_driver' ? 'worker' : role;
  const allowedSignupRoles = [
    'customer',
    'worker',
    'service_provider',
    'technician',
    'delivery_partner',
    'seller',
    'machine_owner',
  ] as const;
  if (normalizedSignupRole !== undefined && !allowedSignupRoles.includes(normalizedSignupRole as (typeof allowedSignupRoles)[number])) {
    res.status(403).json({ error: 'Selected role cannot be created via public signup.' });
    return;
  }
  const targetRole = (normalizedSignupRole as (typeof allowedSignupRoles)[number] | undefined) || 'customer';

  const cleanReferralCode = typeof referralCode === 'string' && referralCode.trim() ? referralCode.trim().toUpperCase() : '';
  if (cleanReferralCode && !findValidReferrer(cleanReferralCode)) {
    res.status(400).json({ error: 'Invalid referral code. Check the code with your friend or leave it blank.' });
    return;
  }

  db.prepare('UPDATE otp_tokens SET consumed = 1 WHERE id = ?').run(tokenRow.id);

  const userId = newId('usr');
  const ownReferralCode = generateUniqueReferralCode();
  const sState = typeof state === 'string' ? state.trim().slice(0, 60) : '';
  const sDistrict = typeof district === 'string' ? district.trim().slice(0, 60) : '';
  const sVillage = typeof village === 'string' ? village.trim().slice(0, 80) : '';
  const sPin = typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : '';
  const sAddress = typeof address === 'string' ? address.trim().slice(0, 240) : '';
  const sLang = typeof preferredLanguage === 'string' ? preferredLanguage.trim().slice(0, 12) : 'en';
  const nLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : null;
  const nLng = typeof lng === 'number' && Number.isFinite(lng) ? lng : null;

  db.prepare(`
    INSERT INTO users (id, full_name, mobile, role, status, avatar_url, preferred_language, state, district, village, pin_code, address, lat, lng, email_verified, mobile_verified, is_catalog_provider, referral_code, last_login_at, last_login_ip, last_login_ua, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'active', '', ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 0, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    fullName.trim().slice(0, 100),
    cleanMobile,
    targetRole,
    sLang || 'en',
    sState,
    sDistrict,
    sVillage,
    sPin,
    sAddress,
    nLat,
    nLng,
    ownReferralCode,
    now,
    clientIp,
    userAgent,
    now,
    now
  );

  db.prepare(`
    INSERT INTO customer_profiles (user_id, saved_worker_ids_json, saved_machine_ids_json, favourite_service_ids_json, updated_at)
    VALUES (?, '[]', '[]', '[]', ?)
  `).run(userId, now);

  if (sAddress && sPin) {
    db.prepare(`
      INSERT INTO addresses (id, user_id, label, full_address, state, district, village, pin_code, lat, lng, is_default, created_at)
      VALUES (?, ?, 'Primary Address', ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(newId('addr'), userId, sAddress, sState, sDistrict, sVillage, sPin, nLat, nLng, now);
  }

  if (isWorkerLikeRole(targetRole)) {
    const defaultSkillsByRole: Record<string, string[]> = {
      technician: ['Mobile Repair', 'Appliance Repair', 'Electronics Diagnostics'],
      delivery_partner: ['Local Delivery', 'Parcel Pickup & Drop', 'Ride Partner'],
      service_provider: ['Home Services', 'Maintenance & Installation'],
      worker: ['General Services'],
    };
    const defaultCatByRole: Record<string, string> = {
      technician: 'Mobile & Appliance Technicians',
      delivery_partner: 'Delivery Partners',
      service_provider: 'Home Service Professionals',
      worker: 'Independent Professionals',
    };
    const skillList =
      Array.isArray(skills) && skills.length > 0
        ? skills.filter((x): x is string => typeof x === 'string').slice(0, 15)
        : defaultSkillsByRole[targetRole] || ['General Services'];
    const cleanWorkerCat =
      typeof workerCategory === 'string' && workerCategory.trim()
        ? workerCategory.trim().slice(0, 80)
        : defaultCatByRole[targetRole] || 'Independent Professionals';
    const cleanVehicleType = typeof vehicleType === 'string' ? vehicleType.trim().slice(0, 40) : '';
    const cleanVehicleNum = typeof vehicleNumber === 'string' ? vehicleNumber.trim().toUpperCase().slice(0, 24) : '';
    const cleanPayoutUpi = typeof payoutUpi === 'string' ? payoutUpi.trim().slice(0, 80) : '';
    const isEmergencyReady = emergencyReady === true || cleanWorkerCat.toLowerCase().includes('mechanic') ? 1 : 0;
    db.prepare(`
      INSERT INTO worker_profiles (id, user_id, full_name, bio, skills_json, worker_category, category_ids_json, experience_years, service_area, radius_km, state, district, village, pin_code, lat, lng, hourly_rate, daily_rate, languages_json, available_dates_json, is_available, verification_status, rating_avg, review_count, completed_jobs, avatar_url, vehicle_type, vehicle_number, payout_upi, emergency_ready, created_at, updated_at)
      VALUES (?, ?, ?, '', ?, ?, '[]', 2, ?, 25, ?, ?, ?, ?, ?, ?, 300, 1200, '["Hindi","English"]', '[]', 1, 'pending', 0, 0, 0, '', ?, ?, ?, ?, ?, ?)
    `).run(
      newId('wp'),
      userId,
      fullName.trim().slice(0, 100),
      JSON.stringify(skillList),
      cleanWorkerCat,
      `${sVillage || sDistrict || 'Local Area'} (25 km)`,
      sState,
      sDistrict,
      sVillage,
      sPin,
      nLat,
      nLng,
      cleanVehicleType,
      cleanVehicleNum,
      cleanPayoutUpi,
      isEmergencyReady,
      now,
      now
    );
  } else if (targetRole === 'seller') {
    const sName =
      typeof shopName === 'string' && shopName.trim() ? shopName.trim().slice(0, 120) : `${fullName.trim().slice(0, 60)} Store`;
    const sCat =
      typeof shopCategory === 'string' && shopCategory.trim() ? shopCategory.trim().slice(0, 60) : 'Kirana & Groceries';
    db.prepare(`
      INSERT INTO seller_profiles (id, user_id, shop_name, owner_name, category, description, address, state, district, village, pin_code, lat, lng, verification_status, is_open, rating_avg, review_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, 'pending', 1, 0, 0, ?, ?)
    `).run(newId('sel'), userId, sName, fullName.trim().slice(0, 100), sCat, sAddress, sState, sDistrict, sVillage, sPin, nLat, nLng, now, now);
  } else if (targetRole === 'machine_owner') {
    const bName =
      typeof businessName === 'string' && businessName.trim() ? businessName.trim().slice(0, 120) : `${fullName.trim().slice(0, 60)} Machinery`;
    db.prepare(`
      INSERT INTO machine_owners (id, user_id, business_name, owner_name, state, district, village, pin_code, lat, lng, verification_status, total_machines, completed_bookings, rating_avg, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, 0, ?, ?)
    `).run(newId('mo'), userId, bName, fullName.trim().slice(0, 100), sState, sDistrict, sVillage, sPin, nLat, nLng, now, now);
  }

  if (cleanReferralCode) {
    applyReferralCodeForUser(userId, fullName.trim(), cleanReferralCode);
  }

  const { token, sessionId } = createSession(userId, { ipAddress: clientIp, userAgent, mfaVerified: false, role: targetRole });
  setSessionCookie(res, token);

  recordLoginEvent({
    userId,
    identifier: cleanMobile,
    roleAttempted: targetRole,
    ipAddress: clientIp,
    userAgent,
    success: true,
  });
  recordAuditLog({
    actorUserId: userId,
    actorRole: targetRole,
    actorLabel: maskPhone(cleanMobile),
    action: 'user_otp_registered',
    targetType: 'user',
    targetId: userId,
    ipAddress: clientIp,
    userAgent,
    status: 'success',
  });

  const fullUser = db.prepare(`
    SELECT id, full_name, email, mobile, role, status, avatar_url, preferred_language, state, district, village, pin_code, address, lat, lng, email_verified, mobile_verified, referral_code, referred_by_user_id, is_super_admin, mfa_enabled
    FROM users WHERE id = ?
  `).get(userId) as Record<string, unknown>;

  res.status(201).json({ token, user: { ...fullUser, session_id: sessionId } });
});

app.post('/api/auth/firebase-test', async (req, res) => {
  if (getCurrentAppMode() !== 'test') {
    res.status(403).json({ error: 'Firebase Test Authentication is only active in Sandbox TEST Mode.' });
    return;
  }
  const verifier = getFirebaseAuthVerifier();
  if (!verifier) {
    res.status(503).json({ error: 'Firebase project configuration not available.' });
    return;
  }
  const { idToken, role, fullName } = (req.body || {}) as { idToken?: string; role?: string; fullName?: string };
  if (typeof idToken !== 'string' || idToken.trim().length < 20) {
    res.status(400).json({ error: 'Valid Firebase ID token is required.' });
    return;
  }

  let decoded: { uid: string; email?: string; name?: string; phone_number?: string; firebase?: { sign_in_provider?: string } };
  try {
    decoded = await verifier.verifyIdToken(idToken.trim());
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? `Firebase token verification failed: ${err.message}` : 'Invalid Firebase token.',
    });
    return;
  }

  const normalizedRoleRaw = role === 'ride_driver' ? 'worker' : role;
  const allowedSandboxRoles = [
    'customer',
    'worker',
    'service_provider',
    'technician',
    'delivery_partner',
    'seller',
    'machine_owner',
    'admin',
  ] as const;
  const desiredRole = allowedSandboxRoles.includes(normalizedRoleRaw as (typeof allowedSandboxRoles)[number])
    ? (normalizedRoleRaw as (typeof allowedSandboxRoles)[number])
    : 'customer';

  const phoneDigits = decoded.phone_number ? normalizeIndianMobile(decoded.phone_number) : null;
  let userRow = db
    .prepare('SELECT * FROM users WHERE google_sub = ? OR (mobile IS NOT NULL AND mobile = ?) OR (email IS NOT NULL AND email = ?)')
    .get(decoded.uid, phoneDigits || '__none__', decoded.email || '__none__') as Record<string, unknown> | undefined;

  const now = new Date().toISOString();
  const clientIp = getClientIp(req);
  const userAgent = getUserAgent(req);

  if (!userRow) {
    const userId = newId('usr_fb');
    const displayName =
      (typeof fullName === 'string' && fullName.trim()) ||
      decoded.name ||
      (phoneDigits ? `Test User ${phoneDigits.slice(-4)}` : 'Firebase Test User');
    const safeMobile = phoneDigits || `99${String(crypto.randomInt(10000000, 99999999))}`;
    const refCode = generateUniqueReferralCode();

    db.prepare(`
      INSERT INTO users (
        id, full_name, email, mobile, google_sub, role, status, avatar_url, preferred_language,
        state, district, village, pin_code, address, lat, lng,
        email_verified, mobile_verified, is_catalog_provider, referral_code, is_super_admin,
        last_login_at, last_login_ip, last_login_ua, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'active', '', 'en', 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104', 'Chandauli Sandbox Test Address', 25.2602, 83.2683, 1, 1, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      displayName.slice(0, 100),
      decoded.email || null,
      safeMobile,
      decoded.uid,
      desiredRole,
      refCode,
      desiredRole === 'admin' ? 1 : 0,
      now,
      clientIp,
      userAgent,
      now,
      now
    );

    db.prepare(`
      INSERT OR IGNORE INTO customer_profiles (user_id, saved_worker_ids_json, saved_machine_ids_json, favourite_service_ids_json, updated_at)
      VALUES (?, '[]', '[]', '[]', ?)
    `).run(userId, now);

    if (isWorkerLikeRole(desiredRole)) {
      db.prepare(`
        INSERT OR IGNORE INTO worker_profiles (
          id, user_id, full_name, bio, skills_json, worker_category, category_ids_json,
          experience_years, service_area, radius_km, state, district, village, pin_code, lat, lng,
          hourly_rate, daily_rate, languages_json, available_dates_json, is_available,
          verification_status, rating_avg, review_count, completed_jobs, avatar_url,
          vehicle_type, vehicle_number, payout_upi, emergency_ready, created_at, updated_at
        ) VALUES (?, ?, ?, 'Firebase Sandbox Test Partner', '["Home Services","Ride Partner"]', 'Sandbox Test Partners', '[]', 4, 'Chandauli (30 km)', 30, 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104', 25.2602, 83.2683, 300, 1200, '["Hindi","English"]', '[]', 1, 'verified', 4.8, 5, 10, '', 'Auto / Bike', 'UP67FB1234', 'firebase.test@upi', 1, ?, ?)
      `).run(newId('wp'), userId, displayName.slice(0, 100), now, now);
    } else if (desiredRole === 'seller') {
      db.prepare(`
        INSERT OR IGNORE INTO seller_profiles (
          id, user_id, shop_name, owner_name, category, description, address,
          state, district, village, pin_code, lat, lng, verification_status, is_open, rating_avg, review_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'Kirana & Electronics', 'Firebase Sandbox Test Shop', 'Chandauli Sadar', 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104', 25.2602, 83.2683, 'verified', 1, 4.8, 5, ?, ?)
      `).run(newId('sel'), userId, `${displayName.slice(0, 40)} Test Mart`, displayName.slice(0, 100), now, now);
    } else if (desiredRole === 'machine_owner') {
      db.prepare(`
        INSERT OR IGNORE INTO machine_owners (
          id, user_id, business_name, owner_name, state, district, village, pin_code, lat, lng,
          verification_status, total_machines, completed_bookings, rating_avg, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104', 25.2602, 83.2683, 'verified', 0, 0, 0, ?, ?)
      `).run(newId('mo'), userId, `${displayName.slice(0, 40)} Machinery`, displayName.slice(0, 100), now, now);
    }

    userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  } else {
    db.prepare('UPDATE users SET google_sub = COALESCE(google_sub, ?), last_login_at = ?, last_login_ip = ?, last_login_ua = ?, updated_at = ? WHERE id = ?').run(
      decoded.uid,
      now,
      clientIp,
      userAgent,
      now,
      String(userRow.id)
    );
  }

  const userId = String(userRow.id);
  const { token, sessionId } = createSession(userId, {
    ipAddress: clientIp,
    userAgent,
    mfaVerified: false,
    role: String(userRow.role),
  });
  setSessionCookie(res, token);

  recordAuditLog({
    actorUserId: userId,
    actorRole: String(userRow.role),
    actorLabel: decoded.email || maskPhone(String(userRow.mobile || '')),
    action: 'firebase_test_auth_login',
    targetType: 'session',
    targetId: sessionId,
    ipAddress: clientIp,
    userAgent,
    status: 'success',
    metadata: { firebaseUid: decoded.uid, provider: decoded.firebase?.sign_in_provider || 'firebase' },
  });

  const safeUser = db.prepare(`
    SELECT id, full_name, email, mobile, role, status, avatar_url, preferred_language, state, district, village, pin_code, address, lat, lng, email_verified, mobile_verified, referral_code, referred_by_user_id, is_super_admin, mfa_enabled
    FROM users WHERE id = ?
  `).get(userId) as Record<string, unknown>;

  res.json({
    token,
    user: { ...safeUser, session_id: sessionId },
    firebaseUid: decoded.uid,
    provider: decoded.firebase?.sign_in_provider || 'firebase',
  });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractToken(req);
  const actor = getUserFromRequest(req);
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  if (actor) {
    recordAuditLog({
      actorUserId: actor.id,
      actorRole: actor.role,
      actorLabel: actor.email || actor.mobile || actor.full_name,
      action: 'user_logout',
      targetType: 'session',
      targetId: actor.session_id || '',
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'success',
    });
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/logout-all', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const count = revokeAllUserSessions(user.id);
  clearSessionCookie(res);
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'logout_all_devices',
    targetType: 'user',
    targetId: user.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { revokedSessions: count },
  });
  res.json({ ok: true, revokedCount: count });
});

app.get('/api/auth/sessions', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const currentToken = extractToken(req);
  const currentHash = currentToken ? hashToken(currentToken) : '';
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(`
      SELECT id, ip_address, user_agent, last_seen_at, idle_expires_at, expires_at, mfa_verified, created_at,
             CASE WHEN token_hash = ? THEN 1 ELSE 0 END as is_current
      FROM sessions
      WHERE user_id = ? AND expires_at > ? AND (idle_expires_at IS NULL OR idle_expires_at > ?)
      ORDER BY COALESCE(last_seen_at, created_at) DESC
    `)
    .all(currentHash, user.id, nowIso, nowIso);
  res.json({ sessions: rows });
});

app.delete('/api/auth/sessions/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const r = db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(req.params.id, user.id);
  if (Number(r.changes || 0) === 0) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'session_revoked',
    targetType: 'session',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.post('/api/auth/change-password', rejectLegacyAuthMethod);

app.post('/api/auth/mfa/setup', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const secret = generateTotpSecret();
  const encrypted = encryptField(secret);
  const label = user.email || user.mobile || user.full_name;
  const otpAuthUri = buildOtpAuthUri(label, secret);
  db.prepare('UPDATE users SET mfa_secret_enc = ?, updated_at = ? WHERE id = ?').run(encrypted, new Date().toISOString(), user.id);
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: label,
    action: 'mfa_setup_initiated',
    targetType: 'user',
    targetId: user.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ secret, otpAuthUri });
});

app.post('/api/auth/mfa/verify', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { code } = req.body as { code?: string };
  if (typeof code !== 'string' || !code.trim()) {
    res.status(400).json({ error: 'Enter the 6-digit code from your authenticator app.' });
    return;
  }
  const row = db.prepare('SELECT mfa_secret_enc FROM users WHERE id = ?').get(user.id) as { mfa_secret_enc: string | null } | undefined;
  const secret = decryptField(row?.mfa_secret_enc);
  if (!secret || !verifyTotpCode(secret, code.trim())) {
    res.status(400).json({ error: 'Verification code did not match. Ensure device time is synced and try again.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?').run(now, user.id);
  const currentToken = extractToken(req);
  if (currentToken) {
    db.prepare('UPDATE sessions SET mfa_verified = 1 WHERE token_hash = ?').run(hashToken(currentToken));
  }
  const recoveryCodes = generateRecoveryCodesForUser(user.id, 8);
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'mfa_enabled',
    targetType: 'user',
    targetId: user.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true, mfaEnabled: true, recoveryCodes });
});

app.post('/api/auth/mfa/disable', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { password, code } = req.body as { password?: string; code?: string };
  const row = db
    .prepare('SELECT password_hash, mfa_secret_enc, mfa_enabled FROM users WHERE id = ?')
    .get(user.id) as { password_hash: string | null; mfa_secret_enc: string | null; mfa_enabled: number } | undefined;
  if (!row || row.mfa_enabled !== 1) {
    res.status(400).json({ error: 'Two-factor authentication is not currently enabled.' });
    return;
  }
  if (row.password_hash && (typeof password !== 'string' || !verifyPassword(password, row.password_hash))) {
    res.status(401).json({ error: 'Password verification failed.' });
    return;
  }
  const check = verifyUserSecondFactor(user.id, row.mfa_secret_enc, code);
  if (!check.ok) {
    res.status(403).json({ error: 'Enter a valid authenticator code or recovery code to disable 2FA.' });
    return;
  }
  db.prepare('UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL, updated_at = ? WHERE id = ?').run(new Date().toISOString(), user.id);
  db.prepare('DELETE FROM security_recovery_codes WHERE user_id = ?').run(user.id);
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'mfa_disabled',
    targetType: 'user',
    targetId: user.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true, mfaEnabled: false });
});

app.post('/api/auth/recovery-codes/regenerate', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { password } = req.body as { password?: string };
  const row = db.prepare('SELECT password_hash, mfa_enabled FROM users WHERE id = ?').get(user.id) as
    | { password_hash: string | null; mfa_enabled: number }
    | undefined;
  if (row?.password_hash && (typeof password !== 'string' || !verifyPassword(password, row.password_hash))) {
    res.status(401).json({ error: 'Incorrect password.' });
    return;
  }
  const codes = generateRecoveryCodesForUser(user.id, 8);
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'recovery_codes_regenerated',
    targetType: 'user',
    targetId: user.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ recoveryCodes: codes });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const custProfile = db.prepare('SELECT * FROM customer_profiles WHERE user_id = ?').get(user.id) as
    | { saved_worker_ids_json: string; saved_machine_ids_json: string; favourite_service_ids_json: string }
    | undefined;
  const workerProfile = db.prepare('SELECT * FROM worker_profiles WHERE user_id = ?').get(user.id);
  const sellerProfile = db.prepare('SELECT * FROM seller_profiles WHERE user_id = ?').get(user.id);
  const machineOwner = db.prepare('SELECT * FROM machine_owners WHERE user_id = ?').get(user.id);
  const pendingRoleReq = db.prepare("SELECT * FROM role_switch_requests WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1").get(user.id);

  res.json({
    user,
    saved: {
      workerIds: safeJsonParse<string[]>(custProfile?.saved_worker_ids_json, []),
      machineIds: safeJsonParse<string[]>(custProfile?.saved_machine_ids_json, []),
      serviceIds: safeJsonParse<string[]>(custProfile?.favourite_service_ids_json, []),
    },
    workerProfile: workerProfile || null,
    sellerProfile: sellerProfile || null,
    machineOwner: machineOwner || null,
    pendingRoleRequest: pendingRoleReq || null,
  });
});

app.patch('/api/auth/profile', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { fullName, avatarUrl, preferredLanguage, state, district, village, pinCode, address, lat, lng } = req.body as Record<string, unknown>;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE users
    SET full_name = COALESCE(?, full_name),
        avatar_url = COALESCE(?, avatar_url),
        preferred_language = COALESCE(?, preferred_language),
        state = COALESCE(?, state),
        district = COALESCE(?, district),
        village = COALESCE(?, village),
        pin_code = COALESCE(?, pin_code),
        address = COALESCE(?, address),
        lat = COALESCE(?, lat),
        lng = COALESCE(?, lng),
        updated_at = ?
    WHERE id = ?
  `).run(
    typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim().slice(0, 100) : null,
    typeof avatarUrl === 'string' ? avatarUrl.trim().slice(0, 400) : null,
    typeof preferredLanguage === 'string' ? preferredLanguage.trim().slice(0, 12) : null,
    typeof state === 'string' ? state.trim().slice(0, 60) : null,
    typeof district === 'string' ? district.trim().slice(0, 60) : null,
    typeof village === 'string' ? village.trim().slice(0, 80) : null,
    typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : null,
    typeof address === 'string' ? address.trim().slice(0, 240) : null,
    typeof lat === 'number' && Number.isFinite(lat) ? lat : null,
    typeof lng === 'number' && Number.isFinite(lng) ? lng : null,
    now,
    user.id
  );

  if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
    markUploadScope(avatarUrl.trim(), user.id, 'avatar', isAdminUser(user));
  }

  const updated = db.prepare(`
    SELECT id, full_name, email, mobile, role, status, avatar_url, preferred_language, state, district, village, pin_code, address, lat, lng, email_verified, mobile_verified, referral_code, referred_by_user_id
    FROM users WHERE id = ?
  `).get(user.id);
  res.json({ user: updated });
});

// ==================== REFERRAL PROGRAM ====================
app.get('/api/referrals/validate', (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code.trim().toUpperCase() : '';
  if (!code) {
    res.status(400).json({ valid: false, error: 'Referral code is required.' });
    return;
  }
  const referrer = findValidReferrer(code);
  if (!referrer) {
    res.status(404).json({ valid: false, error: 'Referral code not found.' });
    return;
  }
  const discountAmount = Math.max(10, Number(getSetting('referral_discount_amount', '100')) || 100);
  res.json({
    valid: true,
    referrerFirstName: referrer.full_name.split(' ')[0],
    discountAmount,
  });
});

app.get('/api/referrals/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  let referralCode = user.referral_code || '';
  if (!referralCode) {
    referralCode = generateUniqueReferralCode();
    db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(referralCode, user.id);
  }

  const availableRewards = db
    .prepare(`
      SELECT id, user_id, referral_id, role_side, discount_amount, status, booking_id, created_at, redeemed_at
      FROM referral_rewards
      WHERE user_id = ? AND status = 'available'
      ORDER BY created_at ASC
    `)
    .all(user.id) as Array<Record<string, unknown>>;

  const redeemedRewards = db
    .prepare(`
      SELECT rr.id, rr.user_id, rr.referral_id, rr.role_side, rr.discount_amount, rr.status, rr.booking_id, rr.created_at, rr.redeemed_at,
             b.booking_code
      FROM referral_rewards rr
      LEFT JOIN bookings b ON b.id = rr.booking_id
      WHERE rr.user_id = ? AND rr.status = 'redeemed'
      ORDER BY rr.redeemed_at DESC
    `)
    .all(user.id) as Array<Record<string, unknown>>;

  const invitedFriends = db
    .prepare(`
      SELECT r.id, u.full_name as referred_name, r.discount_amount, r.status, r.created_at
      FROM referrals r
      JOIN users u ON u.id = r.referred_user_id
      WHERE r.referrer_user_id = ?
      ORDER BY r.created_at DESC
    `)
    .all(user.id) as Array<Record<string, unknown>>;

  const bookingsCountRow = db.prepare('SELECT COUNT(*) as c FROM bookings WHERE customer_id = ?').get(user.id) as { c: number };
  const discountAmount = Math.max(10, Number(getSetting('referral_discount_amount', '100')) || 100);
  const maxDiscountPct = Math.max(10, Math.min(100, Number(getSetting('referral_max_discount_pct', '50')) || 50));

  const availableDiscountTotal = availableRewards.reduce((acc, r) => acc + Number(r.discount_amount || 0), 0);
  const totalSaved = redeemedRewards.reduce((acc, r) => acc + Number(r.discount_amount || 0), 0);

  res.json({
    referralCode,
    referredByUserId: user.referred_by_user_id || null,
    discountAmount,
    maxDiscountPct,
    canClaimCode: !user.referred_by_user_id && bookingsCountRow.c === 0,
    availableRewards,
    redeemedRewards,
    invitedFriends: invitedFriends.map((f) => ({
      ...f,
      referred_name: String(f.referred_name || 'Friend').split(' ')[0],
    })),
    stats: {
      invitedCount: invitedFriends.length,
      availableCount: availableRewards.length,
      availableDiscountTotal,
      redeemedCount: redeemedRewards.length,
      totalSaved,
    },
  });
});

app.post('/api/referrals/claim', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { referralCode } = req.body as { referralCode?: string };
  if (typeof referralCode !== 'string' || !referralCode.trim()) {
    res.status(400).json({ error: 'Please enter a referral code.' });
    return;
  }
  const bookingsCountRow = db.prepare('SELECT COUNT(*) as c FROM bookings WHERE customer_id = ?').get(user.id) as { c: number };
  if (bookingsCountRow.c > 0) {
    res.status(400).json({ error: 'Referral codes can only be applied before your first booking.' });
    return;
  }
  const result = applyReferralCodeForUser(user.id, user.full_name, referralCode);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    discountAmount: result.discountAmount,
    referrerFirstName: result.referrerName.split(' ')[0],
  });
});

app.delete('/api/auth/account', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  if (user.is_super_admin === 1 || user.role === 'super_admin') {
    const otherSuperCount = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE (role = 'super_admin' OR (role = 'admin' AND is_super_admin = 1)) AND status = 'active' AND id != ?").get(user.id) as {
        c: number;
      }
    ).c;
    if (otherSuperCount === 0) {
      res.status(400).json({
        error: 'Protected Super Admin owner account cannot be deleted while no other active Super Admin exists.',
      });
      return;
    }
  }
  const { confirmText } = req.body as { confirmText?: string };
  if (confirmText !== 'DELETE') {
    res.status(400).json({ error: 'Please type DELETE to confirm account deletion.' });
    return;
  }
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'user_account_deleted',
    targetType: 'user',
    targetId: user.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  db.prepare('DELETE FROM reviews WHERE reviewer_id = ? OR target_user_id = ?').run(user.id, user.id);
  db.prepare('DELETE FROM bookings WHERE customer_id = ? OR provider_user_id = ?').run(user.id, user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  clearSessionCookie(res);
  res.json({ deleted: true });
});

// ==================== ADMIN BOOTSTRAP / CLAIM & SIGN IN ====================
app.post('/api/admin/check-passcode', requireSuperAdminAudited, (req, res) => {
  const clientIp = getClientIp(req);
  if (!checkAdminDiagLimit(clientIp)) {
    res.status(429).json({ error: 'Too many diagnostic checks. Please wait a few minutes.' });
    return;
  }
  const { passcode } = req.body as { passcode?: string };
  const envPasscode = getConfiguredAdminPasscode();
  const providedPass = typeof passcode === 'string' ? passcode.trim() : '';
  const adminCnt = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
  const matchesServerSecret = envPasscode ? (providedPass ? verifyAdminPasscode(providedPass, envPasscode) : false) : true;

  res.json({
    secretConfigured: Boolean(envPasscode),
    passcodeReceived: Boolean(providedPass),
    matchesServerSecret,
    adminAlreadyClaimed: adminCnt > 0,
    serverStartedAt: SERVER_STARTED_AT,
  });
});

app.post('/api/admin/claim', rejectLegacyAuthMethod);
app.post('/api/admin/login', (req, res) => {
  const clientIp = getClientIp(req);
  const userAgent = getUserAgent(req);
  const limit = checkAdminAttemptLimit(clientIp);
  if (!limit.allowed) {
    res.status(429).json({ error: `Too many failed administrator attempts. Try again in ${limit.retryAfterSec}s.` });
    return;
  }

  const { email, password, adminPasscode, mfaCode, bindMobile } = (req.body || {}) as {
    email?: string;
    password?: string;
    adminPasscode?: string;
    mfaCode?: string;
    bindMobile?: string;
  };
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanEmail || typeof password !== 'string' || !password) {
    res.status(400).json({ error: 'Administrator email and password are required.' });
    return;
  }

  const row = db.prepare(`
    SELECT id, full_name, email, mobile, password_hash, role, status, avatar_url,
           preferred_language, state, district, village, pin_code, address, lat, lng,
           email_verified, mobile_verified, referral_code, referred_by_user_id,
           is_super_admin, mfa_enabled, mfa_secret_enc, failed_login_count, locked_until
    FROM users
    WHERE lower(email) = ? AND role IN ('admin', 'super_admin')
  `).get(cleanEmail) as
    | (Record<string, unknown> & {
        id: string;
        full_name: string;
        email: string | null;
        mobile: string | null;
        password_hash: string | null;
        role: string;
        status: string;
        is_super_admin: number;
        mfa_enabled: number;
        mfa_secret_enc: string | null;
        failed_login_count: number;
        locked_until: string | null;
      })
    | undefined;

  if (!row || !row.password_hash) {
    recordAdminFailure(clientIp);
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }
  if (row.mobile && String(row.mobile).trim() !== '') {
    res.status(410).json({
      error: 'This administrator account has a verified mobile number. Please sign in using Mobile Number + OTP.',
      mobileOtpOnly: true,
    });
    return;
  }
  if (row.status === 'suspended') {
    res.status(403).json({ error: 'This administrator account is suspended.' });
    return;
  }
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
    const retrySec = Math.max(1, Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 1000));
    res.status(423).json({ error: `Account temporarily locked. Try again in ${retrySec}s.` });
    return;
  }

  if (!verifyPassword(password, row.password_hash)) {
    recordAdminFailure(clientIp);
    const nextFails = (row.failed_login_count || 0) + 1;
    const lockUntil = nextFails >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
    db.prepare('UPDATE users SET failed_login_count = ?, locked_until = COALESCE(?, locked_until), updated_at = ? WHERE id = ?').run(
      nextFails,
      lockUntil,
      new Date().toISOString(),
      row.id
    );
    recordLoginEvent({
      userId: row.id,
      identifier: cleanEmail,
      roleAttempted: row.role,
      ipAddress: clientIp,
      userAgent,
      success: false,
      failureReason: 'invalid_admin_password',
    });
    res.status(401).json({ error: 'Invalid administrator email or password.' });
    return;
  }

  const envPasscode = getConfiguredAdminPasscode();
  if (envPasscode) {
    const providedPass = typeof adminPasscode === 'string' ? adminPasscode.trim() : '';
    if (!providedPass || !verifyAdminPasscode(providedPass, envPasscode)) {
      recordAdminFailure(clientIp);
      res.status(403).json({
        error: 'Valid server ADMIN_PASSCODE is required for administrator login.',
        requiresAdminPasscode: true,
      });
      return;
    }
  }

  if (row.mfa_enabled === 1) {
    const mfaCheck = verifyUserSecondFactor(row.id, row.mfa_secret_enc, mfaCode);
    if (!mfaCheck.ok) {
      res.status(403).json({
        error: mfaCode
          ? 'Invalid 2FA authenticator or recovery code.'
          : 'Two-factor authentication (2FA) is active. Enter your 6-digit authenticator code or recovery code.',
        requiresMfa: true,
      });
      return;
    }
  }

  clearAdminFailures(clientIp);
  const now = new Date().toISOString();
  let finalMobile = row.mobile;
  if (typeof bindMobile === 'string' && bindMobile.trim()) {
    const cleanBind = normalizeIndianMobile(bindMobile);
    if (!cleanBind) {
      res.status(400).json({ error: 'Optional bind mobile must be a valid 10-digit Indian mobile number.' });
      return;
    }
    const dupMob = db.prepare('SELECT id FROM users WHERE mobile IN (?, ?) AND id != ?').get(cleanBind, `+91${cleanBind}`, row.id);
    if (dupMob) {
      res.status(409).json({ error: 'That mobile number is already registered to another account.' });
      return;
    }
    finalMobile = cleanBind;
  }

  db.prepare(
    'UPDATE users SET mobile = COALESCE(?, mobile), failed_login_count = 0, locked_until = NULL, last_login_at = ?, last_login_ip = ?, last_login_ua = ?, updated_at = ? WHERE id = ?'
  ).run(finalMobile, now, clientIp, userAgent, now, row.id);

  const { token, sessionId } = createSession(row.id, {
    ipAddress: clientIp,
    userAgent,
    mfaVerified: row.mfa_enabled === 1,
    role: row.role,
  });
  setSessionCookie(res, token);

  recordLoginEvent({
    userId: row.id,
    identifier: cleanEmail,
    roleAttempted: row.role,
    ipAddress: clientIp,
    userAgent,
    success: true,
  });
  recordAuditLog({
    actorUserId: row.id,
    actorRole: row.role,
    actorLabel: cleanEmail,
    action: 'admin_legacy_login_success',
    targetType: 'session',
    targetId: sessionId,
    ipAddress: clientIp,
    userAgent,
    status: 'success',
    metadata: { boundMobile: Boolean(bindMobile && finalMobile) },
  });

  const { password_hash: _ph, mfa_secret_enc: _ms, failed_login_count: _fl, locked_until: _lu, ...safeAdmin } = row;
  res.json({ token, user: { ...safeAdmin, mobile: finalMobile, session_id: sessionId, staff_profile: null } });
});
app.post('/api/session/access', rejectLegacyAuthMethod);

// ==================== PUBLIC CATALOG & LOCATIONS ====================
app.get('/api/locations/india', (_req, res) => {
  res.json({ states: INDIA_LOCATIONS });
});

app.get('/api/categories', (req, res) => {
  const includeInactive = req.query.all === '1';
  const rows = (includeInactive
    ? db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all()
    : db.prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC').all()) as Array<Record<string, unknown>>;
  const catFallbackByGroup: Record<string, string> = {
    'HOME AND CONSTRUCTION': '/src/assets/images/cat_home_construction_1795840803463.jpg',
    'REPAIR SERVICES': '/src/assets/images/bir_repair_technician_1796296787609.jpg',
    'AGRICULTURE SERVICES': '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg',
    'TRANSPORT & VEHICLES': '/src/assets/images/bir_ride_vehicles_1796296787942.jpg',
    'LIFESTYLE & PERSONAL': '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg',
    'SHOPPING & ELECTRONICS': '/src/assets/images/bir_resale_electronics_1796296789058.jpg',
    'DAILY NEEDS & SHOPPING': '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
    'EDUCATION & PRO SERVICES': '/src/assets/images/brand_hero_marketplace_1795840803226.jpg',
    'OTHER SERVICES': '/src/assets/images/brand_hero_marketplace_1795840803226.jpg',
  };
  const enriched = rows.map((r) => ({
    ...r,
    image_url:
      typeof r.image_url === 'string' && r.image_url.trim()
        ? r.image_url.trim()
        : catFallbackByGroup[String(r.group_name || '')] || '/src/assets/images/brand_hero_marketplace_1795840803226.jpg',
  }));
  res.json({ categories: enriched });
});

app.get('/api/services', (req, res) => {
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const popular = req.query.popular === '1';
  const uLat = req.query.lat ? Number(req.query.lat) : null;
  const uLng = req.query.lng ? Number(req.query.lng) : null;
  const stateFilter = typeof req.query.state === 'string' ? req.query.state.trim().toLowerCase() : '';
  const districtFilter = typeof req.query.district === 'string' ? req.query.district.trim().toLowerCase() : '';

  let sql = `
    SELECT s.*, c.name as category_name, c.group_name, c.icon_name
    FROM services s
    JOIN categories c ON c.id = s.category_id
    WHERE s.is_active = 1 AND c.is_active = 1
  `;
  const params: Array<string | number> = [];
  if (categoryId) {
    sql += ' AND s.category_id = ?';
    params.push(categoryId);
  }
  if (popular) {
    sql += ' AND s.is_popular = 1';
  }
  if (q) {
    sql += ' AND (lower(s.name) LIKE ? OR lower(s.description) LIKE ? OR lower(c.group_name) LIKE ?)';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY s.is_popular DESC, c.sort_order ASC';
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  const workerRows = db.prepare(`
    SELECT w.id, w.full_name, w.skills_json, w.category_ids_json, w.state, w.district, w.lat, w.lng,
           w.is_available, w.verification_status, w.rating_avg, w.review_count
    FROM worker_profiles w
    JOIN users u ON u.id = w.user_id
    WHERE u.status = 'active'
  `).all() as Array<Record<string, unknown>>;

  const machineRows = db.prepare(`
    SELECT m.id, m.machine_type, m.machine_name, m.description, m.state, m.district, m.lat, m.lng,
           m.booking_status, m.rating_avg, m.review_count, o.business_name, o.owner_name, o.verification_status as owner_verified
    FROM machine_listings m
    JOIN machine_owners o ON o.id = m.owner_id
    JOIN users u ON u.id = m.owner_user_id
    WHERE m.approval_status = 'approved' AND u.status = 'active'
  `).all() as Array<Record<string, unknown>>;

  const parsedWorkers = workerRows.map((w) => ({
    id: w.id as string,
    fullName: w.full_name as string,
    skills: safeJsonParse<string[]>(w.skills_json as string, []),
    categoryIds: safeJsonParse<string[]>(w.category_ids_json as string, []),
    state: (w.state as string) || '',
    district: (w.district as string) || '',
    lat: (w.lat as number | null) ?? null,
    lng: (w.lng as number | null) ?? null,
    isAvailable: Boolean(w.is_available),
    verified: w.verification_status === 'verified',
    ratingAvg: Number(w.rating_avg || 0),
    reviewCount: Number(w.review_count || 0),
    distanceKm: haversineKm(uLat, uLng, (w.lat as number | null) ?? null, (w.lng as number | null) ?? null),
  }));

  const parsedMachines = machineRows.map((m) => ({
    id: m.id as string,
    machineType: (m.machine_type as string) || '',
    machineName: (m.machine_name as string) || '',
    businessName: (m.business_name as string) || (m.owner_name as string) || '',
    state: (m.state as string) || '',
    district: (m.district as string) || '',
    lat: (m.lat as number | null) ?? null,
    lng: (m.lng as number | null) ?? null,
    isAvailable: m.booking_status === 'available',
    verified: m.owner_verified === 'verified',
    ratingAvg: Number(m.rating_avg || 0),
    reviewCount: Number(m.review_count || 0),
    distanceKm: haversineKm(uLat, uLng, (m.lat as number | null) ?? null, (m.lng as number | null) ?? null),
  }));

  const fallbackByGroup: Record<string, string> = {
    'HOME AND CONSTRUCTION': '/src/assets/images/cat_home_construction_1795840803463.jpg',
    'REPAIR SERVICES': '/src/assets/images/bir_repair_technician_1796296787609.jpg',
    'AGRICULTURE SERVICES': '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg',
    'TRANSPORT & VEHICLES': '/src/assets/images/bir_ride_vehicles_1796296787942.jpg',
    'LIFESTYLE & PERSONAL': '/src/assets/images/bir_home_salon_cleaning_1796296789170.jpg',
    'SHOPPING & ELECTRONICS': '/src/assets/images/bir_resale_electronics_1796296789058.jpg',
    'DAILY NEEDS & SHOPPING': '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
    'EDUCATION & PRO SERVICES': '/src/assets/images/brand_hero_marketplace_1795840803226.jpg',
    'OTHER SERVICES': '/src/assets/images/brand_hero_marketplace_1795840803226.jpg',
  };

  const enriched = rows.map((row) => {
    const svcName = String(row.name || '');
    const catName = String(row.category_name || '');
    const groupName = String(row.group_name || '');
    const svcId = String(row.id || '');
    const catId = String(row.category_id || '');
    const keywords = Array.from(
      new Set(
        `${svcName} ${catName}`
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 3 && !['and', 'the', 'for', 'services', 'service', 'repair', 'workers'].includes(w))
      )
    );

    const matchedWorkers = parsedWorkers.filter((w) => {
      if (stateFilter && w.state.toLowerCase() !== stateFilter) return false;
      if (districtFilter && w.district.toLowerCase() !== districtFilter) return false;
      if (w.categoryIds.includes(catId)) return true;
      const skillText = w.skills.join(' ').toLowerCase();
      return keywords.some((kw) => skillText.includes(kw.slice(0, 5)));
    });

    const matchedMachines = parsedMachines.filter((m) => {
      if (stateFilter && m.state.toLowerCase() !== stateFilter) return false;
      if (districtFilter && m.district.toLowerCase() !== districtFilter) return false;
      const machText = `${m.machineType} ${m.machineName}`.toLowerCase();
      return keywords.some((kw) => machText.includes(kw.slice(0, 5)));
    });

    type ProviderRef = {
      kind: 'worker' | 'machine';
      id: string;
      name: string;
      verified: boolean;
      isAvailable: boolean;
      ratingAvg: number;
      reviewCount: number;
      distanceKm: number | null;
      locationLabel: string;
    };

    const allMatched: ProviderRef[] = [
      ...matchedWorkers.map((w) => ({
        kind: 'worker' as const,
        id: w.id,
        name: w.fullName,
        verified: w.verified,
        isAvailable: w.isAvailable,
        ratingAvg: w.ratingAvg,
        reviewCount: w.reviewCount,
        distanceKm: w.distanceKm,
        locationLabel: [w.district, w.state].filter(Boolean).join(', '),
      })),
      ...matchedMachines.map((m) => ({
        kind: 'machine' as const,
        id: m.id,
        name: m.businessName || m.machineName,
        verified: m.verified,
        isAvailable: m.isAvailable,
        ratingAvg: m.ratingAvg,
        reviewCount: m.reviewCount,
        distanceKm: m.distanceKm,
        locationLabel: [m.district, m.state].filter(Boolean).join(', '),
      })),
    ];

    allMatched.sort((a, b) => {
      if (a.distanceKm !== null && b.distanceKm !== null && Math.abs(a.distanceKm - b.distanceKm) > 1) {
        return a.distanceKm - b.distanceKm;
      }
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1;
      return b.ratingAvg - a.ratingAvg || b.reviewCount - a.reviewCount;
    });

    const totalReviews = allMatched.reduce((acc, p) => acc + p.reviewCount, 0);
    const weightedRatingSum = allMatched.reduce((acc, p) => acc + p.ratingAvg * p.reviewCount, 0);
    const realRatingAvg = totalReviews > 0 ? Number((weightedRatingSum / totalReviews).toFixed(1)) : 0;
    const top = allMatched[0] || null;
    const distances = allMatched.map((p) => p.distanceKm).filter((d): d is number => d !== null);
    const nearestDistanceKm = distances.length > 0 ? Number(Math.min(...distances).toFixed(1)) : null;

    const rawImg = typeof row.image_url === 'string' && row.image_url.trim() ? row.image_url.trim() : '';
    const resolvedImg =
      rawImg ||
      (svcId.includes('ac') || svcId.includes('fridge') || svcId.includes('elec')
        ? '/src/assets/images/cat_repair_services_1795840804502.jpg'
        : svcId.includes('tractor') || svcId.includes('harvest') || svcId.includes('rotavator')
        ? '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg'
        : fallbackByGroup[groupName] || '/src/assets/images/brand_hero_marketplace_1795840803226.jpg');

    return {
      ...row,
      image_url: resolvedImg,
      active_providers_count: allMatched.length,
      verified_providers_count: allMatched.filter((p) => p.verified).length,
      top_provider_name: top ? top.name : null,
      top_provider_kind: top ? top.kind : null,
      top_provider_id: top ? top.id : null,
      top_provider_verified: top ? top.verified : false,
      top_provider_location: top && top.locationLabel ? top.locationLabel : null,
      rating_avg: realRatingAvg,
      review_count: totalReviews,
      nearest_distance_km: nearestDistanceKm,
      is_available_now: allMatched.some((p) => p.isAvailable),
    };
  });

  res.json({ services: enriched });
});

app.get('/api/offers', (_req, res) => {
  const rows = db.prepare('SELECT * FROM advertisements WHERE is_active = 1 ORDER BY created_at DESC').all();
  res.json({ offers: rows });
});

app.get('/api/workers', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const skill = typeof req.query.skill === 'string' ? req.query.skill.trim().toLowerCase() : '';
  const workerCategory = typeof req.query.workerCategory === 'string' ? req.query.workerCategory.trim().toLowerCase() : '';
  const state = typeof req.query.state === 'string' ? req.query.state.trim().toLowerCase() : '';
  const district = typeof req.query.district === 'string' ? req.query.district.trim().toLowerCase() : '';
  const pin = typeof req.query.pin === 'string' ? req.query.pin.trim() : '';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'nearest';
  const uLat = req.query.lat ? Number(req.query.lat) : null;
  const uLng = req.query.lng ? Number(req.query.lng) : null;

  const rows = db.prepare(`
    SELECT w.*, u.mobile as raw_mobile, u.status as account_status
    FROM worker_profiles w
    JOIN users u ON u.id = w.user_id
    WHERE u.status = 'active'
  `).all() as Array<Record<string, unknown>>;

  const mapped = rows
    .map((r) => {
      const skills = safeJsonParse<string[]>(r.skills_json as string, []);
      const languages = safeJsonParse<string[]>(r.languages_json as string, []);
      const availableDates = safeJsonParse<string[]>(r.available_dates_json as string, []);
      const dist = haversineKm(uLat, uLng, (r.lat as number | null) ?? null, (r.lng as number | null) ?? null);
      return {
        id: r.id as string,
        userId: r.user_id as string,
        fullName: r.full_name as string,
        bio: r.bio as string,
        workerCategory: (r.worker_category as string) || 'Independent Professionals',
        skills,
        categoryIds: safeJsonParse<string[]>(r.category_ids_json as string, []),
        experienceYears: r.experience_years as number,
        serviceArea: r.service_area as string,
        radiusKm: r.radius_km as number,
        state: r.state as string,
        district: r.district as string,
        village: r.village as string,
        pinCode: r.pin_code as string,
        lat: r.lat as number | null,
        lng: r.lng as number | null,
        hourlyRate: r.hourly_rate as number,
        dailyRate: r.daily_rate as number,
        languages,
        availableDates,
        isAvailable: Boolean(r.is_available),
        verificationStatus: r.verification_status as string,
        vehicleType: String(r.vehicle_type || ''),
        vehicleNumber: String(r.vehicle_number || ''),
        emergencyReady: Boolean(r.emergency_ready),
        ratingAvg: r.rating_avg as number,
        reviewCount: r.review_count as number,
        completedJobs: r.completed_jobs as number,
        avatarUrl: (r.avatar_url as string) || '/src/assets/images/worker_avatar_verified_1795840804965.jpg',
        contactMasked: maskPhone(r.raw_mobile as string | null),
        distanceKm: dist,
      };
    })
    .filter((w) => {
      if (q) {
        const hay = `${w.fullName} ${w.bio} ${w.workerCategory} ${w.skills.join(' ')} ${w.village} ${w.district} ${w.state}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (workerCategory && w.workerCategory.toLowerCase() !== workerCategory) return false;
      if (skill && !w.skills.some((s) => s.toLowerCase().includes(skill))) return false;
      if (state && w.state.toLowerCase() !== state) return false;
      if (district && w.district.toLowerCase() !== district) return false;
      if (pin && w.pinCode !== pin) return false;
      return true;
    });

  mapped.sort((a, b) => {
    if (sort === 'price_low') return a.dailyRate - b.dailyRate;
    if (sort === 'rating') return b.ratingAvg - a.ratingAvg || b.completedJobs - a.completedJobs;
    if (sort === 'nearest' && a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
    return (b.verificationStatus === 'verified' ? 1 : 0) - (a.verificationStatus === 'verified' ? 1 : 0);
  });

  res.json({ workers: mapped });
});

app.get('/api/machines', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const machineType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : '';
  const state = typeof req.query.state === 'string' ? req.query.state.trim().toLowerCase() : '';
  const district = typeof req.query.district === 'string' ? req.query.district.trim().toLowerCase() : '';
  const pin = typeof req.query.pin === 'string' ? req.query.pin.trim() : '';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'nearest';
  const uLat = req.query.lat ? Number(req.query.lat) : null;
  const uLng = req.query.lng ? Number(req.query.lng) : null;

  const rows = db.prepare(`
    SELECT m.*, o.business_name, o.owner_name, o.verification_status as owner_verified, u.status as account_status
    FROM machine_listings m
    JOIN machine_owners o ON o.id = m.owner_id
    JOIN users u ON u.id = m.owner_user_id
    WHERE m.approval_status = 'approved' AND u.status = 'active'
  `).all() as Array<Record<string, unknown>>;

  const mapped = rows
    .map((r) => {
      const photos = safeJsonParse<string[]>(r.photos_json as string, []);
      const availabilityDates = safeJsonParse<string[]>(r.availability_dates_json as string, []);
      const dist = haversineKm(uLat, uLng, (r.lat as number | null) ?? null, (r.lng as number | null) ?? null);
      return {
        id: r.id as string,
        ownerId: r.owner_id as string,
        ownerUserId: r.owner_user_id as string,
        businessName: r.business_name as string,
        ownerName: r.owner_name as string,
        ownerVerified: r.owner_verified as string,
        machineType: r.machine_type as string,
        machineName: r.machine_name as string,
        description: r.description as string,
        photos: photos.length > 0 ? photos : ['/src/assets/images/cat_machinery_jcb_1795840804918.jpg'],
        videoUrl: r.video_url as string,
        state: r.state as string,
        district: r.district as string,
        village: r.village as string,
        pinCode: r.pin_code as string,
        lat: r.lat as number | null,
        lng: r.lng as number | null,
        hourlyRate: r.hourly_rate as number,
        dailyRate: r.daily_rate as number,
        perAcreRate: r.per_acre_rate as number,
        operatorIncluded: Boolean(r.operator_included),
        operatorName: r.operator_name as string,
        deliveryCharge: r.delivery_charge as number,
        availabilityDates,
        bookingStatus: r.booking_status as string,
        approvalStatus: r.approval_status as string,
        ratingAvg: r.rating_avg as number,
        reviewCount: r.review_count as number,
        distanceKm: dist,
      };
    })
    .filter((m) => {
      if (q) {
        const hay = `${m.machineName} ${m.machineType} ${m.description} ${m.businessName} ${m.village} ${m.district} ${m.state}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (machineType && !m.machineType.toLowerCase().includes(machineType)) return false;
      if (state && m.state.toLowerCase() !== state) return false;
      if (district && m.district.toLowerCase() !== district) return false;
      if (pin && m.pinCode !== pin) return false;
      return true;
    });

  mapped.sort((a, b) => {
    if (sort === 'price_low') return a.hourlyRate - b.hourlyRate;
    if (sort === 'rating') return b.ratingAvg - a.ratingAvg;
    if (sort === 'nearest' && a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
    return 0;
  });

  res.json({ machines: mapped });
});

app.get('/api/reviews/target/:type/:id', (req, res) => {
  const { type, id } = req.params;
  const rows = db.prepare(`
    SELECT r.id, r.rating, r.comment, r.created_at, u.full_name as reviewer_name
    FROM reviews r
    JOIN users u ON u.id = r.reviewer_id
    WHERE r.target_type = ? AND r.target_id = ?
    ORDER BY r.created_at DESC
  `).all(type, id);
  res.json({ reviews: rows });
});

// ==================== CUSTOMER SAVED & ADDRESSES ====================
app.get('/api/addresses', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC').all(req.user!.id);
  res.json({ addresses: rows });
});

app.post('/api/addresses', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { label, fullAddress, state, district, village, pinCode, lat, lng, isDefault } = req.body as Record<string, unknown>;
  if (typeof fullAddress !== 'string' || typeof state !== 'string' || typeof district !== 'string' || typeof pinCode !== 'string') {
    res.status(400).json({ error: 'Address, state, district, and PIN code are required.' });
    return;
  }
  const id = newId('addr');
  const now = new Date().toISOString();
  if (isDefault) {
    db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(user.id);
  }
  db.prepare(`
    INSERT INTO addresses (id, user_id, label, full_address, state, district, village, pin_code, lat, lng, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    user.id,
    typeof label === 'string' && label.trim() ? label.trim().slice(0, 40) : 'Home',
    fullAddress.trim().slice(0, 240),
    state.trim().slice(0, 60),
    district.trim().slice(0, 60),
    typeof village === 'string' ? village.trim().slice(0, 80) : '',
    pinCode.trim().slice(0, 10),
    typeof lat === 'number' && Number.isFinite(lat) ? lat : null,
    typeof lng === 'number' && Number.isFinite(lng) ? lng : null,
    isDefault ? 1 : 0,
    now
  );
  res.status(201).json({ address: db.prepare('SELECT * FROM addresses WHERE id = ?').get(id) });
});

app.delete('/api/addresses/:id', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

app.post('/api/saved/toggle', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { kind, targetId } = req.body as { kind?: 'worker' | 'machine' | 'service'; targetId?: string };
  if (!kind || !targetId) {
    res.status(400).json({ error: 'Kind and targetId are required.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO customer_profiles (user_id, saved_worker_ids_json, saved_machine_ids_json, favourite_service_ids_json, updated_at)
    VALUES (?, '[]', '[]', '[]', ?)
  `).run(user.id, now);
  const row = db.prepare('SELECT * FROM customer_profiles WHERE user_id = ?').get(user.id) as {
    saved_worker_ids_json: string;
    saved_machine_ids_json: string;
    favourite_service_ids_json: string;
  };

  const col =
    kind === 'worker' ? 'saved_worker_ids_json' : kind === 'machine' ? 'saved_machine_ids_json' : 'favourite_service_ids_json';
  const current = safeJsonParse<string[]>(row[col], []);
  const next = current.includes(targetId) ? current.filter((x) => x !== targetId) : [...current, targetId];
  db.prepare(`UPDATE customer_profiles SET ${col} = ?, updated_at = ? WHERE user_id = ?`).run(JSON.stringify(next), now, user.id);

  res.json({
    saved: {
      workerIds: kind === 'worker' ? next : safeJsonParse<string[]>(row.saved_worker_ids_json, []),
      machineIds: kind === 'machine' ? next : safeJsonParse<string[]>(row.saved_machine_ids_json, []),
      serviceIds: kind === 'service' ? next : safeJsonParse<string[]>(row.favourite_service_ids_json, []),
    },
  });
});

// ==================== COMPLETE BOOKING SYSTEM ====================
app.get('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const scope = req.query.scope === 'provider' ? 'provider' : req.query.scope === 'all' && isAdminUser(user) ? 'all' : 'customer';

  let sql = `
    SELECT b.*,
           cu.full_name as customer_name, cu.mobile as customer_mobile, cu.email as customer_email,
           pu.full_name as provider_name, pu.mobile as provider_mobile, pu.email as provider_email,
           m.machine_name, m.machine_type,
           w.skills_json as worker_skills_json,
           p.id as payment_id, p.method as payment_method, p.payment_channel, p.gateway_mode,
           p.gateway_order_id, p.gateway_payment_id, p.transaction_id, p.status as payment_status,
           p.refund_status, p.refund_id, p.refund_amount, p.failure_reason,
           p.receipt_number, p.upi_reference_id,
           rev.id as review_id, rev.rating as review_rating, rev.comment as review_comment
    FROM bookings b
    JOIN users cu ON cu.id = b.customer_id
    JOIN users pu ON pu.id = b.provider_user_id
    LEFT JOIN machine_listings m ON m.id = b.machine_id
    LEFT JOIN worker_profiles w ON w.id = b.worker_profile_id
    LEFT JOIN payments p ON p.id = (
      SELECT p2.id FROM payments p2
      WHERE p2.booking_id = b.id
      ORDER BY CASE WHEN p2.status = 'verified_paid' THEN 0 WHEN p2.status = 'refunded' THEN 1 ELSE 2 END, p2.created_at DESC
      LIMIT 1
    )
    LEFT JOIN reviews rev ON rev.booking_id = b.id
  `;
  let rows: Array<Record<string, unknown>> = [];
  if (scope === 'all') {
    rows = db.prepare(`${sql} ORDER BY b.created_at DESC`).all() as Array<Record<string, unknown>>;
  } else if (scope === 'provider') {
    rows = db.prepare(`${sql} WHERE b.provider_user_id = ? ORDER BY b.created_at DESC`).all(user.id) as Array<Record<string, unknown>>;
  } else {
    rows = db.prepare(`${sql} WHERE b.customer_id = ? ORDER BY b.created_at DESC`).all(user.id) as Array<Record<string, unknown>>;
  }

  const sanitized = rows.map((r) => {
    const activeStatuses = ['Accepted', 'Confirmed', 'In Progress', 'Completed'];
    const canSeeContact = isAdminUser(user) || activeStatuses.includes(r.status as string);
    return {
      ...r,
      photos: safeJsonParse<string[]>(r.photos_json as string, []),
      pickupDropRequired: Boolean(r.pickup_drop_required),
      videoUrl: (r.video_url as string) || '',
      quotedAmount: r.quoted_amount ?? null,
      quoteStatus: (r.quote_status as string) || 'none',
      quoteNotes: (r.quote_notes as string) || '',
      couponCode: (r.coupon_code as string) || '',
      couponDiscount: Number(r.coupon_discount || 0),
      customer_mobile: canSeeContact ? r.customer_mobile : maskPhone(r.customer_mobile as string | null),
      provider_mobile: canSeeContact ? r.provider_mobile : maskPhone(r.provider_mobile as string | null),
    };
  });

  res.json({ bookings: sanitized });
});

function resolveCouponDiscount(
  rawCode: unknown,
  baseAmount: number
): { valid: boolean; code: string; discount: number; title?: string; discountText?: string; reason?: string } {
  const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase().slice(0, 32) : '';
  if (!code) return { valid: false, code: '', discount: 0, reason: 'Enter a coupon code.' };
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) {
    return { valid: false, code, discount: 0, reason: 'Coupon applies only to orders above ₹0.' };
  }
  if (code.startsWith('BIRRW')) {
    const rw = db
      .prepare("SELECT id, points, title FROM reward_transactions WHERE reference_id = ? AND txn_type = 'redeem' LIMIT 1")
      .get(code) as { id: string; points: number; title: string } | undefined;
    if (rw) {
      const usedInBooking = db.prepare("SELECT id FROM bookings WHERE UPPER(coupon_code) = ? AND status != 'Cancelled' LIMIT 1").get(code);
      const usedInShop = db.prepare("SELECT id FROM shop_orders WHERE UPPER(coupon_code) = ? AND order_status != 'Cancelled' LIMIT 1").get(code);
      if (usedInBooking || usedInShop) {
        return { valid: false, code, discount: 0, reason: 'Reward voucher has already been used.' };
      }
      const rupeeVal = Math.max(25, Math.round(Math.abs(rw.points) / 4));
      const discount = Math.min(rupeeVal, Math.floor(baseAmount));
      return { valid: discount > 0, code, discount, title: rw.title, discountText: `₹${rupeeVal} BIR Reward` };
    }
  }
  const ad = db
    .prepare('SELECT id, title, offer_code, discount_text FROM advertisements WHERE UPPER(offer_code) = ? AND is_active = 1 LIMIT 1')
    .get(code) as { id: string; title: string; offer_code: string; discount_text: string } | undefined;
  if (!ad) {
    return { valid: false, code, discount: 0, reason: 'Invalid or expired coupon code.' };
  }
  const upperCode = ad.offer_code.toUpperCase();
  let discount = 0;
  if (upperCode === 'BIR50') {
    if (baseAmount < 199) {
      return { valid: false, code: upperCode, discount: 0, reason: 'BIR50 requires a minimum subtotal of ₹199.' };
    }
    discount = Math.min(50, Math.floor(baseAmount * 0.5));
  } else if (upperCode === 'KISAN0') {
    discount = Math.min(Math.round(baseAmount * 0.1), 150);
  } else if (upperCode === 'HOMECARE') {
    discount = Math.min(50, Math.floor(baseAmount * 0.2));
  } else {
    const pctMatch = ad.discount_text.match(/(\d+)\s*%/);
    const flatMatch = ad.discount_text.match(/(?:₹|Rs\.?\s*)(\d+)/i);
    if (pctMatch) {
      const pct = Math.min(50, Math.max(1, Number(pctMatch[1])));
      discount = Math.min(Math.round(baseAmount * (pct / 100)), Math.floor(baseAmount * 0.25));
    } else if (flatMatch) {
      discount = Math.min(Number(flatMatch[1]), Math.floor(baseAmount * 0.25));
    } else {
      discount = Math.min(40, Math.floor(baseAmount * 0.25));
    }
  }
  return {
    valid: discount > 0,
    code: upperCode,
    discount: Math.max(0, discount),
    title: ad.title,
    discountText: ad.discount_text,
  };
}

app.post('/api/coupons/validate', (req, res) => {
  const { code, amount } = (req.body || {}) as { code?: string; amount?: number };
  const base = Number(amount) || 0;
  const result = resolveCouponDiscount(code, base);
  if (!result.valid) {
    res.status(400).json({ error: result.reason || 'Invalid coupon code.', ...result });
    return;
  }
  res.json(result);
});

app.post('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const {
    providerType,
    workerProfileId,
    machineId,
    serviceId,
    categoryId,
    serviceTitle,
    jobDetails,
    scheduledDate,
    scheduledTime,
    durationValue,
    durationUnit,
    serviceAddress,
    state,
    district,
    village,
    pinCode,
    lat,
    lng,
    photos,
    videoUrl,
    pickupDropRequired,
    couponCode,
    applyReferralDiscount,
    referralRewardId,
  } = req.body as Record<string, unknown>;

  if (providerType !== 'worker' && providerType !== 'machine_owner') {
    res.status(400).json({ error: 'Valid provider type (worker or machine_owner) is required.' });
    return;
  }
  if (typeof jobDetails !== 'string' || jobDetails.trim().length < 5) {
    res.status(400).json({ error: 'Please describe the job details (at least 5 characters).' });
    return;
  }
  if (typeof scheduledDate !== 'string' || typeof scheduledTime !== 'string' || !scheduledDate || !scheduledTime) {
    res.status(400).json({ error: 'Scheduled date and time are required.' });
    return;
  }
  if (typeof serviceAddress !== 'string' || serviceAddress.trim().length < 5) {
    res.status(400).json({ error: 'Please enter a complete service location address.' });
    return;
  }

  const dur = Math.max(1, Number(durationValue) || 1);
  const unit = ['hours', 'days', 'acres', 'job'].includes(String(durationUnit)) ? String(durationUnit) : 'hours';

  let providerUserId = '';
  let resolvedTitle = typeof serviceTitle === 'string' && serviceTitle.trim() ? serviceTitle.trim().slice(0, 120) : 'Service Booking';
  let estimatedPrice = 500;

  if (providerType === 'worker') {
    const wp = db.prepare('SELECT * FROM worker_profiles WHERE id = ?').get(String(workerProfileId || '')) as
      | { id: string; user_id: string; full_name: string; hourly_rate: number; daily_rate: number }
      | undefined;
    if (!wp) {
      res.status(404).json({ error: 'Selected worker profile not found.' });
      return;
    }
    providerUserId = wp.user_id;
    const rate = unit === 'days' ? wp.daily_rate : wp.hourly_rate;
    estimatedPrice = Math.round(rate * dur);
    if (!serviceTitle) resolvedTitle = `${wp.full_name} — Service Request`;
  } else {
    const mach = db.prepare('SELECT * FROM machine_listings WHERE id = ?').get(String(machineId || '')) as
      | {
          id: string;
          owner_user_id: string;
          machine_name: string;
          hourly_rate: number;
          daily_rate: number;
          per_acre_rate: number;
          delivery_charge: number;
        }
      | undefined;
    if (!mach) {
      res.status(404).json({ error: 'Selected machine listing not found.' });
      return;
    }
    providerUserId = mach.owner_user_id;
    const baseRate =
      unit === 'days'
        ? mach.daily_rate
        : unit === 'acres' && mach.per_acre_rate > 0
          ? mach.per_acre_rate
          : mach.hourly_rate;
    estimatedPrice = Math.round(baseRate * dur + (mach.delivery_charge || 0));
    if (!serviceTitle) resolvedTitle = mach.machine_name;
  }

  const commRate = Number(getSetting('commission_rate_pct', '10')) / 100;
  const maxDiscPct = Math.max(10, Math.min(100, Number(getSetting('referral_max_discount_pct', '50')) || 50)) / 100;

  // Anti-fraud: prevent duplicate active bookings for the same customer, provider, date and time slot
  const duplicateActiveBooking = db
    .prepare(
      "SELECT id, booking_code FROM bookings WHERE customer_id = ? AND provider_user_id = ? AND scheduled_date = ? AND scheduled_time = ? AND status NOT IN ('Cancelled', 'Rejected')"
    )
    .get(user.id, providerUserId, scheduledDate, scheduledTime) as { id: string; booking_code: string } | undefined;
  if (duplicateActiveBooking) {
    res.status(409).json({
      error: `Duplicate booking blocked: active booking ${duplicateActiveBooking.booking_code} already exists for this provider and slot.`,
    });
    return;
  }

  const bookingId = newId('bkg');
  const bookingCode = `AISM-${String(crypto.randomInt(100000, 999999))}`;
  const now = new Date().toISOString();
  const safePhotos = Array.isArray(photos) ? photos.filter((p): p is string => typeof p === 'string').slice(0, 5) : [];
  const cleanVideoUrl = typeof videoUrl === 'string' ? videoUrl.trim().slice(0, 300) : '';
  if (cleanVideoUrl) {
    const videoFilename = extractUploadFilename(cleanVideoUrl);
    if (!videoFilename) {
      res.status(400).json({ error: 'Invalid uploaded video reference.' });
      return;
    }
    const videoMeta = db
      .prepare('SELECT uploader_user_id FROM uploaded_files WHERE filename = ?')
      .get(videoFilename) as { uploader_user_id: string } | undefined;
    if (videoMeta && videoMeta.uploader_user_id !== user.id && user.role !== 'admin') {
      res.status(403).json({ error: 'You cannot attach a video uploaded by another user.' });
      return;
    }
  }

  let appliedCouponCode = '';
  let couponDiscount = 0;
  if (typeof couponCode === 'string' && couponCode.trim()) {
    const couponCheck = resolveCouponDiscount(couponCode, estimatedPrice);
    if (!couponCheck.valid) {
      res.status(400).json({ error: couponCheck.reason || 'Coupon code is not valid for this booking.' });
      return;
    }
    appliedCouponCode = couponCheck.code;
    couponDiscount = couponCheck.discount;
  }

  let appliedDiscount = 0;
  let redeemedRewardId: string | null = null;
  const wantsReferral = applyReferralDiscount === true || (typeof referralRewardId === 'string' && referralRewardId.trim().length > 0);

  db.exec('BEGIN IMMEDIATE');
  try {
    if (wantsReferral) {
      const rewardQuery =
        typeof referralRewardId === 'string' && referralRewardId.trim()
          ? db
              .prepare("SELECT id, discount_amount FROM referral_rewards WHERE id = ? AND user_id = ? AND status = 'available'")
              .get(referralRewardId.trim(), user.id)
          : db
              .prepare("SELECT id, discount_amount FROM referral_rewards WHERE user_id = ? AND status = 'available' ORDER BY created_at ASC LIMIT 1")
              .get(user.id);
      const reward = rewardQuery as { id: string; discount_amount: number } | undefined;
      if (!reward) {
        db.exec('ROLLBACK');
        res.status(400).json({ error: 'Selected referral discount reward is no longer available.' });
        return;
      }
      appliedDiscount = Math.min(Math.round(reward.discount_amount), Math.floor(estimatedPrice * maxDiscPct));
      redeemedRewardId = reward.id;
    }

    const totalDiscount = Math.min(estimatedPrice, appliedDiscount + couponDiscount);
    const totalAmount = Math.max(0, estimatedPrice - totalDiscount);
    const platformCommission = Math.round(totalAmount * commRate);
    const providerEarnings = Math.max(0, totalAmount - platformCommission);

    db.prepare(`
      INSERT INTO bookings (
        id, booking_code, customer_id, provider_user_id, provider_type, worker_profile_id, machine_id,
        service_id, category_id, service_title, job_details, scheduled_date, scheduled_time,
        duration_value, duration_unit, service_address, state, district, village, pin_code, lat, lng,
        photos_json, pickup_drop_required, video_url, estimated_price, discount_amount, referral_reward_id,
        coupon_code, coupon_discount, platform_commission, provider_earnings, total_amount,
        status, customer_confirmed_completion, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 0, ?, ?)
    `).run(
      bookingId,
      bookingCode,
      user.id,
      providerUserId,
      providerType,
      workerProfileId ? String(workerProfileId) : null,
      machineId ? String(machineId) : null,
      serviceId ? String(serviceId) : null,
      categoryId ? String(categoryId) : null,
      resolvedTitle,
      jobDetails.trim().slice(0, 1000),
      scheduledDate,
      scheduledTime,
      dur,
      unit,
      serviceAddress.trim().slice(0, 300),
      typeof state === 'string' ? state.trim().slice(0, 60) : '',
      typeof district === 'string' ? district.trim().slice(0, 60) : '',
      typeof village === 'string' ? village.trim().slice(0, 80) : '',
      typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : '',
      typeof lat === 'number' && Number.isFinite(lat) ? lat : null,
      typeof lng === 'number' && Number.isFinite(lng) ? lng : null,
      JSON.stringify(safePhotos),
      pickupDropRequired === true ? 1 : 0,
      cleanVideoUrl,
      estimatedPrice,
      totalDiscount,
      redeemedRewardId,
      appliedCouponCode,
      couponDiscount,
      platformCommission,
      providerEarnings,
      totalAmount,
      now,
      now
    );

    for (const photoUrl of safePhotos) {
      markUploadScope(photoUrl, user.id, 'booking', isAdminUser(user));
    }
    if (cleanVideoUrl) {
      markUploadScope(cleanVideoUrl, user.id, 'booking', isAdminUser(user));
    }

    if (redeemedRewardId) {
      const upd = db
        .prepare("UPDATE referral_rewards SET status = 'redeemed', booking_id = ?, redeemed_at = ? WHERE id = ? AND user_id = ? AND status = 'available'")
        .run(bookingId, now, redeemedRewardId, user.id);
      if (upd.changes !== 1) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Referral discount could not be applied. Please try again.' });
        return;
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const notifProvider = createNotification(
    providerUserId,
    'booking_request',
    `New Booking Request (${bookingCode})`,
    `${user.full_name} requested ${resolvedTitle} for ${scheduledDate} at ${scheduledTime}.`,
    providerType === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
    bookingId
  );
  const notifCustomer = createNotification(
    user.id,
    'booking_submitted',
    `Booking Request Sent (${bookingCode})`,
    appliedDiscount > 0 || couponDiscount > 0
      ? `Your request for ${resolvedTitle} was sent with ₹${appliedDiscount + couponDiscount} savings applied.`
      : `Your request for ${resolvedTitle} has been sent to the provider.`,
    'bookings',
    bookingId
  );

  emitToUser(providerUserId, 'booking_created', { bookingId, bookingCode });
  emitToUser(providerUserId, 'notification', notifProvider);
  emitToUser(user.id, 'notification', notifCustomer);
  emitToAdmins('booking_created', { bookingId, bookingCode });

  const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  res.status(201).json({ booking: created });
});

function evaluateBookingCancellationWindow(scheduledDate: unknown, scheduledTime: unknown): {
  freeWindowHours: number;
  hoursRemaining: number | null;
  withinFreeWindow: boolean;
} {
  const freeWindowHours = Math.max(0, Number(getSetting('cancellation_free_window_hours', '4')) || 4);
  if (typeof scheduledDate !== 'string' || !scheduledDate.trim()) {
    return { freeWindowHours, hoursRemaining: null, withinFreeWindow: true };
  }
  const timePart = typeof scheduledTime === 'string' && /^\d{2}:\d{2}/.test(scheduledTime.trim()) ? scheduledTime.trim().slice(0, 5) : '09:00';
  const parsed = new Date(`${scheduledDate.trim()}T${timePart}:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { freeWindowHours, hoursRemaining: null, withinFreeWindow: true };
  }
  const hoursRemaining = Number(((parsed.getTime() - Date.now()) / (1000 * 60 * 60)).toFixed(1));
  return {
    freeWindowHours,
    hoursRemaining,
    withinFreeWindow: hoursRemaining >= freeWindowHours,
  };
}

function applyBookingStatusTransition(opts: {
  booking: Record<string, SQLInputValue>;
  actor: NonNullable<AuthedRequest['user']>;
  next: string;
  reason?: string;
  isStaffOps?: boolean;
  req: AuthedRequest;
}): {
  booking: unknown;
  cancellationPolicy?: {
    freeWindowHours: number;
    hoursRemaining: number | null;
    withinFreeWindow: boolean;
  };
} {
  const { booking, actor, next, reason, isStaffOps, req } = opts;
  const cur = booking.status as string;
  const now = new Date().toISOString();
  const cancellationPolicy =
    next === 'Cancelled' ? evaluateBookingCancellationWindow(booking.scheduled_date, booking.scheduled_time) : undefined;

  const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 300) : null;
  const effectiveReason =
    next === 'Cancelled' && cancellationPolicy && !cancellationPolicy.withinFreeWindow
      ? cleanReason
        ? `${cleanReason} (Late cancellation within ${cancellationPolicy.freeWindowHours}h window)`
        : `Cancelled within ${cancellationPolicy.freeWindowHours}h of schedule`
      : cleanReason;

  db.prepare(`
    UPDATE bookings
    SET status = ?,
        cancellation_reason = COALESCE(?, cancellation_reason),
        cancelled_by = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    next,
    effectiveReason,
    next === 'Cancelled' ? actor.role : (booking.cancelled_by as string) || '',
    now,
    booking.id
  );

  // Restore unused referral reward if booking is cancelled or rejected before payment
  if ((next === 'Cancelled' || next === 'Rejected') && booking.referral_reward_id) {
    const paidRow = db.prepare("SELECT id FROM payments WHERE booking_id = ? AND status = 'verified_paid'").get(booking.id as string);
    if (!paidRow) {
      db.prepare("UPDATE referral_rewards SET status = 'available', booking_id = NULL, redeemed_at = NULL WHERE id = ? AND status = 'redeemed'")
        .run(booking.referral_reward_id);
      const restoredNotif = createNotification(
        booking.customer_id as string,
        'referral_reward',
        `Referral Discount Restored (${booking.booking_code})`,
        'Your referral booking discount has been returned to your account and is ready for your next booking.',
        'account',
        booking.referral_reward_id as string
      );
      emitToUser(booking.customer_id as string, 'notification', restoredNotif);
    }
  }

  // Increment completed jobs counters if newly completed
  if (next === 'Completed' && cur !== 'Completed') {
    if (booking.worker_profile_id) {
      db.prepare('UPDATE worker_profiles SET completed_jobs = completed_jobs + 1 WHERE id = ?').run(booking.worker_profile_id);
    }
    if (booking.machine_id) {
      db.prepare("UPDATE machine_listings SET booking_status = 'available' WHERE id = ?").run(booking.machine_id);
      db.prepare('UPDATE machine_owners SET completed_bookings = completed_bookings + 1 WHERE user_id = ?').run(booking.provider_user_id);
    }
    db.prepare(`
      INSERT OR IGNORE INTO platform_commissions (id, booking_id, gross_amount, commission_rate, commission_amount, provider_payout, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'accrued', ?)
    `).run(
      newId('comm'),
      booking.id,
      booking.total_amount,
      Number(getSetting('commission_rate_pct', '10')),
      booking.platform_commission,
      booking.provider_earnings,
      now
    );
  }

  if (next === 'Disputed') {
    db.prepare(`
      INSERT INTO complaints (id, booking_id, user_id, against_user_id, category, subject, description, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'booking_dispute', ?, ?, 'open', ?, ?)
    `).run(
      newId('cmp'),
      booking.id,
      actor.id,
      actor.id === booking.customer_id ? booking.provider_user_id : booking.customer_id,
      `Dispute on booking ${booking.booking_code}`,
      cleanReason || 'Customer/provider raised a booking dispute.',
      now,
      now
    );
  }

  if (cancellationPolicy) {
    recordAuditLog({
      actorUserId: actor.id,
      actorRole: actor.role,
      actorLabel: actor.email || actor.mobile || actor.full_name,
      action: isStaffOps ? 'staff_booking_cancelled' : 'booking_cancelled',
      targetType: 'booking',
      targetId: String(booking.id),
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: {
        from: cur,
        withinFreeWindow: cancellationPolicy.withinFreeWindow,
        hoursRemaining: cancellationPolicy.hoursRemaining,
        freeWindowHours: cancellationPolicy.freeWindowHours,
      },
    });
  } else if (isStaffOps) {
    recordAuditLog({
      actorUserId: actor.id,
      actorRole: actor.role,
      actorLabel: actor.email || actor.mobile || actor.full_name,
      action: 'staff_booking_status_updated',
      targetType: 'booking',
      targetId: String(booking.id),
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: { from: cur, to: next },
    });
  }

  const cancelNote =
    cancellationPolicy && !cancellationPolicy.withinFreeWindow
      ? ` (Cancelled within ${cancellationPolicy.freeWindowHours}h of schedule)`
      : '';
  const notifBody = `${booking.service_title} status updated to ${next}${cancelNote}.`;

  if (isStaffOps) {
    const custNotif = createNotification(
      booking.customer_id as string,
      `booking_${next.toLowerCase().replace(/\s+/g, '_')}`,
      `Booking ${next} (${booking.booking_code})`,
      notifBody,
      'bookings',
      booking.id as string
    );
    const provNotif = createNotification(
      booking.provider_user_id as string,
      `booking_${next.toLowerCase().replace(/\s+/g, '_')}`,
      `Booking ${next} (${booking.booking_code})`,
      notifBody,
      booking.provider_type === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
      booking.id as string
    );
    emitToUser(booking.customer_id as string, 'booking_updated', { bookingId: booking.id, status: next });
    emitToUser(booking.provider_user_id as string, 'booking_updated', { bookingId: booking.id, status: next });
    emitToUser(booking.customer_id as string, 'notification', custNotif);
    emitToUser(booking.provider_user_id as string, 'notification', provNotif);
  } else {
    const isCustomerActor = actor.id === booking.customer_id;
    const targetUserId = isCustomerActor ? (booking.provider_user_id as string) : (booking.customer_id as string);
    const notif = createNotification(
      targetUserId,
      `booking_${next.toLowerCase().replace(/\s+/g, '_')}`,
      `Booking ${next} (${booking.booking_code})`,
      notifBody,
      targetUserId === booking.customer_id ? 'bookings' : booking.provider_type === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
      booking.id as string
    );
    emitToUser(targetUserId, 'booking_updated', { bookingId: booking.id, status: next });
    emitToUser(actor.id, 'booking_updated', { bookingId: booking.id, status: next });
    emitToUser(targetUserId, 'notification', notif);
  }
  emitToAdmins('booking_updated', { bookingId: booking.id, status: next });

  return {
    booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id),
    cancellationPolicy,
  };
}

app.patch('/api/bookings/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { status, reason, customerConfirmCompletion } = req.body as {
    status?: string;
    reason?: string;
    customerConfirmCompletion?: boolean;
  };
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }

  const isCustomer = booking.customer_id === user.id;
  const isProvider = booking.provider_user_id === user.id;
  const isAdmin = isAdminUser(user);
  if (!isCustomer && !isProvider && !isAdmin) {
    res.status(403).json({ error: 'You do not have access to this booking.' });
    return;
  }

  const now = new Date().toISOString();

  // Customer confirmation of completed job
  if (customerConfirmCompletion) {
    if (!isCustomer && !isAdmin) {
      res.status(403).json({ error: 'Only the customer can confirm job completion.' });
      return;
    }
    if (booking.status !== 'Completed') {
      res.status(400).json({ error: 'Job must be marked Completed by the provider first.' });
      return;
    }
    db.prepare('UPDATE bookings SET customer_confirmed_completion = 1, updated_at = ? WHERE id = ?').run(now, booking.id);
    const n = createNotification(
      booking.provider_user_id as string,
      'job_confirmed',
      `Customer Confirmed Completion (${booking.booking_code})`,
      `${user.full_name} confirmed the work is completed. Payment & review unlocked.`,
      booking.provider_type === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
      booking.id as string
    );
    emitToUser(booking.provider_user_id as string, 'notification', n);
    emitToUser(booking.provider_user_id as string, 'booking_updated', { bookingId: booking.id });
    res.json({ booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id) });
    return;
  }

  const cur = booking.status as string;
  const next = status || '';
  const allowedProviderMap: Record<string, string[]> = {
    Pending: ['Accepted', 'Rejected'],
    Accepted: ['In Progress', 'Cancelled'],
    Confirmed: ['In Progress', 'Cancelled'],
    'In Progress': ['Completed'],
  };
  const allowedCustomerMap: Record<string, string[]> = {
    Pending: ['Cancelled'],
    Accepted: ['Confirmed', 'Cancelled', 'Disputed'],
    Confirmed: ['Cancelled', 'Disputed'],
    'In Progress': ['Disputed'],
    Completed: ['Disputed'],
  };

  let permitted = false;
  if (isAdmin && ['Pending', 'Accepted', 'Rejected', 'Confirmed', 'In Progress', 'Completed', 'Cancelled', 'Disputed'].includes(next)) {
    permitted = true;
  } else if (isProvider && allowedProviderMap[cur]?.includes(next)) {
    permitted = true;
  } else if (isCustomer && allowedCustomerMap[cur]?.includes(next)) {
    permitted = true;
  }

  if (!permitted) {
    res.status(400).json({ error: `Cannot change booking status from "${cur}" to "${next}".` });
    return;
  }

  if (isProvider && next === 'Accepted' && booking.provider_type === 'worker' && !isAdmin) {
    const wp = db
      .prepare('SELECT verification_status FROM worker_profiles WHERE user_id = ?')
      .get(user.id) as { verification_status: string } | undefined;
    if (!wp || wp.verification_status !== 'verified') {
      res.status(403).json({
        error: 'Complete KYC verification before accepting jobs. Upload your KYC document and wait for admin approval.',
        requiresKyc: true,
      });
      return;
    }
  }

  const result = applyBookingStatusTransition({ booking, actor: user, next, reason, req });
  res.json(result);
});

app.post('/api/bookings/:id/quote', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { quotedAmount, quoteNotes } = (req.body || {}) as { quotedAmount?: number; quoteNotes?: string };
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.provider_user_id !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Only the assigned provider or admin can submit a final quotation.' });
    return;
  }
  if (!['Accepted', 'Confirmed', 'In Progress'].includes(String(booking.status))) {
    res.status(400).json({ error: 'Quotations can only be sent for Accepted, Confirmed, or In Progress bookings.' });
    return;
  }
  const amt = Number(quotedAmount);
  if (!Number.isFinite(amt) || amt <= 0 || amt > 500000) {
    res.status(400).json({ error: 'Enter a valid quotation amount between ₹1 and ₹5,00,000.' });
    return;
  }
  const notes = typeof quoteNotes === 'string' ? quoteNotes.trim().slice(0, 500) : '';
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE bookings
    SET quoted_amount = ?,
        quote_status = 'pending_customer',
        quote_notes = ?,
        updated_at = ?
    WHERE id = ?
  `).run(Math.round(amt), notes, now, booking.id);

  const notif = createNotification(
    booking.customer_id as string,
    'booking_quote',
    `Final Quotation Ready (${booking.booking_code})`,
    `${user.full_name} submitted a quotation of ₹${Math.round(amt)}. Review and approve before repair continues.`,
    'bookings',
    booking.id as string
  );
  emitToUser(booking.customer_id as string, 'notification', notif);
  emitToUser(booking.customer_id as string, 'booking_updated', { bookingId: booking.id, quoteStatus: 'pending_customer' });
  emitToUser(booking.provider_user_id as string, 'booking_updated', { bookingId: booking.id, quoteStatus: 'pending_customer' });

  res.json({ booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id) });
});

app.patch('/api/bookings/:id/quote-response', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { decision } = (req.body || {}) as { decision?: 'approved' | 'rejected' };
  if (decision !== 'approved' && decision !== 'rejected') {
    res.status(400).json({ error: 'Decision must be approved or rejected.' });
    return;
  }
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.customer_id !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Only the customer can approve or decline the quotation.' });
    return;
  }
  if (booking.quote_status !== 'pending_customer' || booking.quoted_amount === null || booking.quoted_amount === undefined) {
    res.status(400).json({ error: 'No pending quotation found on this booking.' });
    return;
  }

  const now = new Date().toISOString();
  if (decision === 'approved') {
    const commRate = Number(getSetting('commission_rate_pct', '10')) / 100;
    const nextTotal = Math.max(0, Math.round(Number(booking.quoted_amount)));
    const nextComm = Math.round(nextTotal * commRate);
    const nextEarn = Math.max(0, nextTotal - nextComm);
    db.prepare(`
      UPDATE bookings
      SET quote_status = 'approved',
          total_amount = ?,
          platform_commission = ?,
          provider_earnings = ?,
          updated_at = ?
      WHERE id = ?
    `).run(nextTotal, nextComm, nextEarn, now, booking.id);
  } else {
    db.prepare("UPDATE bookings SET quote_status = 'rejected', updated_at = ? WHERE id = ?").run(now, booking.id);
  }

  const notif = createNotification(
    booking.provider_user_id as string,
    'booking_quote_response',
    `Quotation ${decision === 'approved' ? 'Approved' : 'Declined'} (${booking.booking_code})`,
    decision === 'approved'
      ? `${user.full_name} approved your final quotation of ₹${booking.quoted_amount}.`
      : `${user.full_name} declined the extra quotation. Contact customer or proceed with original scope.`,
    booking.provider_type === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
    booking.id as string
  );
  emitToUser(booking.provider_user_id as string, 'notification', notif);
  emitToUser(booking.provider_user_id as string, 'booking_updated', { bookingId: booking.id, quoteStatus: decision });
  emitToUser(booking.customer_id as string, 'booking_updated', { bookingId: booking.id, quoteStatus: decision });

  res.json({ booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id) });
});

app.get('/api/bookings/:id/messages', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const booking = db.prepare('SELECT id, customer_id, provider_user_id FROM bookings WHERE id = ?').get(req.params.id) as
    | { id: string; customer_id: string; provider_user_id: string }
    | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.customer_id !== user.id && booking.provider_user_id !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'You do not have access to messages for this booking.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM booking_messages WHERE booking_id = ? ORDER BY created_at ASC LIMIT 200')
    .all(booking.id);
  res.json({ messages });
});

app.post('/api/bookings/:id/messages', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { message } = (req.body || {}) as { message?: string };
  if (typeof message !== 'string' || message.trim().length === 0) {
    res.status(400).json({ error: 'Message text cannot be empty.' });
    return;
  }
  const booking = db
    .prepare('SELECT id, booking_code, customer_id, provider_user_id, provider_type FROM bookings WHERE id = ?')
    .get(req.params.id) as
    | { id: string; booking_code: string; customer_id: string; provider_user_id: string; provider_type: string }
    | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.customer_id !== user.id && booking.provider_user_id !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'You do not have access to messages for this booking.' });
    return;
  }
  const id = newId('bmsg');
  const now = new Date().toISOString();
  const cleanMsg = message.trim().slice(0, 1000);
  db.prepare(`
    INSERT INTO booking_messages (id, booking_id, sender_user_id, sender_role, sender_name, message, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, booking.id, user.id, user.role, user.full_name, cleanMsg, now);

  const row = db.prepare('SELECT * FROM booking_messages WHERE id = ?').get(id);
  const recipientId = user.id === booking.customer_id ? booking.provider_user_id : booking.customer_id;
  const notif = createNotification(
    recipientId,
    'booking_message',
    `New Message (${booking.booking_code})`,
    `${user.full_name}: ${cleanMsg.slice(0, 100)}`,
    recipientId === booking.customer_id ? 'bookings' : booking.provider_type === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
    booking.id
  );
  emitToUser(booking.customer_id, 'booking_message', { bookingId: booking.id, message: row });
  emitToUser(booking.provider_user_id, 'booking_message', { bookingId: booking.id, message: row });
  emitToUser(recipientId, 'notification', notif);
  emitToAdmins('booking_message', { bookingId: booking.id, message: row });

  res.status(201).json({ message: row });
});

// ==================== PAYMENTS, RAZORPAY CHECKOUT, WEBHOOKS & REFUND TRACKING ====================
function verifyRazorpayHmacSignature(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  if (expected.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signature, 'utf8'));
}

function verifyRazorpayWebhookHmac(rawBody: Buffer, signature: string, webhookSecret: string): boolean {
  if (!signature || !webhookSecret) return false;
  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  if (expected.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signature, 'utf8'));
}

function finalizeVerifiedRazorpayPayment(params: {
  paymentId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
  paymentChannel: string;
  verifiedBy: 'razorpay_hmac' | 'razorpay_webhook' | 'razorpay_webhook_order_paid' | 'razorpay_test_sandbox';
  webhookEvent?: string;
}): { ok: true; payment: Record<string, SQLInputValue>; bookingConfirmed: boolean; alreadyVerified: boolean } | { ok: false; status: number; error: string } {
  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(params.paymentId) as Record<string, SQLInputValue> | undefined;
    if (!payment) {
      db.exec('ROLLBACK');
      return { ok: false, status: 404, error: 'Payment record not found.' };
    }
    if (payment.status === 'verified_paid') {
      db.exec('COMMIT');
      return { ok: true, payment, bookingConfirmed: false, alreadyVerified: true };
    }

    const otherPaid = db
      .prepare("SELECT id FROM payments WHERE booking_id = ? AND status = 'verified_paid' AND id != ?")
      .get(payment.booking_id, payment.id);
    if (otherPaid) {
      db.exec('ROLLBACK');
      return { ok: false, status: 409, error: 'Another verified payment already exists for this booking.' };
    }

    const dupGatewayPid = db
      .prepare('SELECT id FROM payments WHERE gateway_payment_id = ? AND id != ?')
      .get(params.gatewayPaymentId, payment.id);
    if (dupGatewayPid) {
      db.exec('ROLLBACK');
      return { ok: false, status: 409, error: 'This Razorpay transaction ID has already been credited to another order.' };
    }

    const receiptNo =
      typeof payment.receipt_number === 'string' && payment.receipt_number.trim()
        ? payment.receipt_number
        : `RCP-${String(crypto.randomInt(100000, 999999))}`;
    const channel = (params.paymentChannel || String(payment.payment_channel || 'razorpay')).toLowerCase().slice(0, 32);
    const effectiveMethod = channel === 'upi' ? 'upi' : 'razorpay';

    db.prepare(`
      UPDATE payments
      SET status = 'verified_paid',
          method = ?,
          payment_channel = ?,
          gateway_payment_id = ?,
          transaction_id = ?,
          gateway_signature = ?,
          receipt_number = ?,
          verified_by = ?,
          verified_at = ?,
          webhook_event = COALESCE(NULLIF(?, ''), webhook_event),
          failure_code = '',
          failure_reason = '',
          updated_at = ?
      WHERE id = ?
    `).run(
      effectiveMethod,
      channel,
      params.gatewayPaymentId,
      params.gatewayPaymentId,
      params.gatewaySignature,
      receiptNo,
      params.verifiedBy,
      now,
      params.webhookEvent || '',
      now,
      payment.id
    );

    const booking = db.prepare('SELECT id, booking_code, status FROM bookings WHERE id = ?').get(payment.booking_id) as
      | { id: string; booking_code: string; status: string }
      | undefined;
    let bookingConfirmed = false;
    if (booking && (booking.status === 'Pending' || booking.status === 'Accepted')) {
      db.prepare("UPDATE bookings SET status = 'Confirmed', updated_at = ? WHERE id = ?").run(now, booking.id);
      bookingConfirmed = true;
    }

    db.prepare("UPDATE platform_commissions SET payment_id = ?, status = 'settled' WHERE booking_id = ?").run(payment.id, payment.booking_id);
    db.exec('COMMIT');

    const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id) as Record<string, SQLInputValue>;
    const bookingCode = booking?.booking_code || String(payment.booking_id);

    const custNotif = createNotification(
      payment.customer_id as string,
      'payment_verified',
      `Payment Verified (${bookingCode}) — ${receiptNo}`,
      `₹${payment.amount} verified via ${channel.toUpperCase()} (${params.gatewayPaymentId}). Booking is ${bookingConfirmed ? 'Confirmed' : booking?.status || 'updated'}.`,
      'bookings',
      payment.booking_id as string
    );
    const provNotif = createNotification(
      payment.provider_user_id as string,
      'payment_verified',
      `Payment Received (${bookingCode})`,
      `₹${payment.amount} verified via Razorpay (${channel.toUpperCase()}). Receipt ${receiptNo} issued.`,
      'bookings',
      payment.booking_id as string
    );
    emitToUser(payment.customer_id as string, 'notification', custNotif);
    emitToUser(payment.provider_user_id as string, 'notification', provNotif);
    emitToUser(payment.customer_id as string, 'payment_updated', { paymentId: payment.id, bookingId: payment.booking_id });
    emitToUser(payment.provider_user_id as string, 'payment_updated', { paymentId: payment.id, bookingId: payment.booking_id });
    emitToAdmins('payment_updated', { paymentId: payment.id, bookingId: payment.booking_id, status: 'verified_paid' });

    return { ok: true, payment: updatedPayment, bookingConfirmed, alreadyVerified: false };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

app.get('/api/payments', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const sql = `
    SELECT p.*, b.booking_code, b.service_title, b.status as booking_status, b.scheduled_date, b.service_address,
           cu.full_name as customer_name, pu.full_name as provider_name
    FROM payments p
    JOIN bookings b ON b.id = p.booking_id
    JOIN users cu ON cu.id = p.customer_id
    JOIN users pu ON pu.id = p.provider_user_id
  `;
  const rows =
    isAdminUser(user)
      ? db.prepare(`${sql} ORDER BY p.created_at DESC`).all()
      : db.prepare(`${sql} WHERE p.customer_id = ? OR p.provider_user_id = ? ORDER BY p.created_at DESC`).all(user.id, user.id);
  res.json({ payments: rows });
});

app.post('/api/payments/cash', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { bookingId } = req.body as { bookingId?: string };
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND customer_id = ?').get(String(bookingId || ''), user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (booking.status === 'Cancelled' || booking.status === 'Rejected') {
    res.status(400).json({ error: 'Cannot initiate payment for a cancelled or rejected booking.' });
    return;
  }
  const existingPay = db.prepare("SELECT id FROM payments WHERE booking_id = ? AND status = 'verified_paid'").get(booking.id as string);
  if (existingPay) {
    res.status(409).json({ error: 'This booking is already paid and verified.' });
    return;
  }

  const now = new Date().toISOString();
  const payId = newId('pay');
  db.prepare("DELETE FROM payments WHERE booking_id = ? AND status IN ('awaiting_payment', 'cash_pending_confirmation')").run(booking.id);
  db.prepare(`
    INSERT INTO payments (id, booking_id, customer_id, provider_user_id, method, payment_channel, gateway_mode, amount, platform_commission, provider_payout, currency, status, refund_status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'cash', 'cash', ?, ?, ?, ?, 'INR', 'cash_pending_confirmation', 'none', ?, ?)
  `).run(
    payId,
    booking.id,
    user.id,
    booking.provider_user_id,
    getCurrentAppMode(),
    booking.total_amount,
    booking.platform_commission,
    booking.provider_earnings,
    now,
    now
  );

  const notif = createNotification(
    booking.provider_user_id as string,
    'payment_cash_selected',
    `Cash Payment Selected (${booking.booking_code})`,
    `${user.full_name} selected Cash payment of ₹${booking.total_amount}. Confirm receipt after collecting cash.`,
    booking.provider_type === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
    booking.id as string
  );
  emitToUser(booking.provider_user_id as string, 'notification', notif);
  emitToUser(booking.provider_user_id as string, 'payment_updated', { bookingId: booking.id });

  res.status(201).json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(payId) });
});

// Disabled: never confirm UPI payments via screenshots or user-submitted UTR claims
app.post('/api/payments/upi-submit', paymentLimiter, requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'unverified_upi_claim_rejected',
    targetType: 'payment',
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'denied',
  });
  res.status(410).json({
    error: 'Manual UPI UTR and screenshot claims are disabled. Please pay via UPI inside Razorpay Checkout for server-verified instant confirmation.',
  });
});

// Cash receipt confirmation ONLY by the assigned provider; admins and online/UPI payments cannot be manually confirmed
app.post('/api/payments/:id/confirm', paymentLimiter, requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!payment) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }
  if (isAdminUser(user)) {
    recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      actorLabel: user.email || user.mobile || user.full_name,
      action: 'admin_manual_payment_confirm_blocked',
      targetType: 'payment',
      targetId: String(payment.id),
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'denied',
    });
    res.status(403).json({
      error: 'Administrators cannot manually mark payments as paid. Online and UPI payments must be verified by Razorpay signature or webhook.',
    });
    return;
  }
  if (payment.method !== 'cash') {
    res.status(403).json({
      error: 'UPI and Razorpay online payments cannot be manually confirmed. Server-side Razorpay verification or webhook is required.',
    });
    return;
  }
  if (payment.provider_user_id !== user.id) {
    res.status(403).json({ error: 'Only the assigned service provider can confirm cash receipt.' });
    return;
  }
  if (payment.status === 'verified_paid') {
    res.json({ payment });
    return;
  }

  const now = new Date().toISOString();
  const receiptNo = `RCP-${String(crypto.randomInt(100000, 999999))}`;
  db.prepare(`
    UPDATE payments
    SET status = 'verified_paid', transaction_id = ?, receipt_number = ?, verified_by = ?, verified_at = ?, updated_at = ?
    WHERE id = ?
  `).run(receiptNo, receiptNo, user.id, now, now, payment.id);

  db.prepare("UPDATE platform_commissions SET payment_id = ?, status = 'settled' WHERE booking_id = ?").run(payment.id, payment.booking_id);
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'cash_payment_confirmed',
    targetType: 'payment',
    targetId: String(payment.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { receiptNo, amount: payment.amount, method: payment.method },
  });

  const notif = createNotification(
    payment.customer_id as string,
    'payment_confirmed',
    `Cash Payment Verified — Receipt ${receiptNo}`,
    `Your cash payment of ₹${payment.amount} has been confirmed by the provider. Digital invoice is ready.`,
    'bookings',
    payment.booking_id as string
  );
  emitToUser(payment.customer_id as string, 'notification', notif);
  emitToUser(payment.customer_id as string, 'payment_updated', { paymentId: payment.id });
  emitToUser(payment.provider_user_id as string, 'payment_updated', { paymentId: payment.id });
  emitToAdmins('payment_updated', { paymentId: payment.id });

  res.json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id) });
});

app.post('/api/payments/razorpay/order', paymentLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const rzpState = getRazorpayState();
  if (rzpState.mode === 'live_locked') {
    res.status(403).json({
      error: 'Live Razorpay payments are locked until verified merchant credentials are approved (RAZORPAY_LIVE_APPROVED=true). Use Razorpay Test Mode keys (rzp_test_*) during testing.',
      requiresConfig: 'RAZORPAY_LIVE_APPROVED',
    });
    return;
  }
  const rzp = rzpState.config;
  if (!rzp) {
    res.status(503).json({
      error: 'Razorpay Checkout requires RAZORPAY_KEY_ID (rzp_test_*) and RAZORPAY_KEY_SECRET in server environment variables.',
      requiresConfig: 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET',
    });
    return;
  }

  const { keyId, keySecret, mode } = rzp;
  const user = req.user!;
  const { bookingId, preferredMethod } = req.body as { bookingId?: string; preferredMethod?: 'upi' | 'razorpay' };
  const channel: 'upi' | 'razorpay' = preferredMethod === 'upi' ? 'upi' : 'razorpay';

  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND customer_id = ?').get(String(bookingId || ''), user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  if (['Cancelled', 'Rejected', 'Disputed'].includes(String(booking.status))) {
    res.status(400).json({ error: `Payment cannot be created for a booking in "${booking.status}" status.` });
    return;
  }

  const alreadyPaid = db
    .prepare("SELECT id, receipt_number FROM payments WHERE booking_id = ? AND status = 'verified_paid'")
    .get(booking.id) as { id: string; receipt_number: string } | undefined;
  if (alreadyPaid) {
    res.status(409).json({
      error: `Duplicate payment prevented: booking ${booking.booking_code} is already paid (Receipt ${alreadyPaid.receipt_number}).`,
    });
    return;
  }

  const expectedAmountPaise = Math.round(Number(booking.total_amount) * 100);
  if (!Number.isFinite(expectedAmountPaise) || expectedAmountPaise <= 0) {
    res.status(400).json({ error: 'Invalid payable booking amount.' });
    return;
  }

  // Reuse open awaiting_payment order if amount and gateway mode match (prevents duplicate orders for the same unpaid booking)
  const existingPending = db
    .prepare(
      "SELECT * FROM payments WHERE booking_id = ? AND status = 'awaiting_payment' AND gateway_order_id != '' AND gateway_mode = ? AND amount = ? ORDER BY created_at DESC LIMIT 1"
    )
    .get(booking.id, mode, booking.total_amount) as Record<string, SQLInputValue> | undefined;

  if (existingPending) {
    const now = new Date().toISOString();
    db.prepare('UPDATE payments SET method = ?, payment_channel = ?, updated_at = ? WHERE id = ?').run(
      channel,
      channel,
      now,
      existingPending.id
    );
    res.json({
      orderId: existingPending.gateway_order_id,
      amount: expectedAmountPaise,
      currency: 'INR',
      keyId,
      paymentId: existingPending.id,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
      reusedOrder: true,
    });
    return;
  }

  try {
    let order: { id: string; amount: number; currency: string };
    if (rzp.isSandboxSimulated) {
      order = {
        id: `order_test_${crypto.randomBytes(7).toString('hex')}`,
        amount: expectedAmountPaise,
        currency: 'INR',
      };
    } else {
      const authB64 = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authB64}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: expectedAmountPaise,
          currency: 'INR',
          receipt: String(booking.booking_code).slice(0, 40),
          payment_capture: 1,
          notes: {
            booking_id: String(booking.id),
            booking_code: String(booking.booking_code),
            customer_id: user.id,
            preferred_method: channel,
            mode,
          },
        }),
      });
      if (!rzpRes.ok) {
        const errBody = await rzpRes.text().catch(() => '');
        recordAuditLog({
          actorUserId: user.id,
          actorRole: user.role,
          actorLabel: user.email || user.mobile || user.full_name,
          action: 'razorpay_order_create_failed',
          targetType: 'booking',
          targetId: String(booking.id),
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
          status: 'denied',
          metadata: { httpStatus: rzpRes.status, detail: errBody.slice(0, 200) },
        });
        res.status(502).json({ error: 'Could not create Razorpay payment order. Check Test Mode API keys.' });
        return;
      }
      order = (await rzpRes.json()) as { id: string; amount: number; currency: string };
    }

    const now = new Date().toISOString();
    const payId = newId('pay');

    db.prepare(`
      INSERT INTO payments (
        id, booking_id, customer_id, provider_user_id, method, payment_channel, gateway_mode,
        amount, platform_commission, provider_payout, currency, status, gateway_order_id,
        refund_status, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', 'awaiting_payment', ?, 'none', ?, ?)
    `).run(
      payId,
      booking.id,
      user.id,
      booking.provider_user_id,
      channel,
      channel,
      mode,
      booking.total_amount,
      booking.platform_commission,
      booking.provider_earnings,
      order.id,
      now,
      now
    );

    recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      actorLabel: user.email || user.mobile || user.full_name,
      action: rzp.isSandboxSimulated ? 'sandbox_razorpay_order_created' : 'razorpay_order_created',
      targetType: 'payment',
      targetId: payId,
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: { orderId: order.id, bookingId: booking.id, amountPaise: order.amount, mode, channel, sandboxSimulated: rzp.isSandboxSimulated },
    });

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
      paymentId: payId,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
    });
  } catch {
    res.status(502).json({ error: 'Failed to reach Razorpay API.' });
  }
});

app.post('/api/payments/razorpay/verify', paymentLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const rzp = getConfiguredRazorpay();
  if (!rzp) {
    res.status(503).json({ error: 'Razorpay credentials are not configured or live mode is not approved.' });
    return;
  }
  const { keyId, keySecret } = rzp;
  const user = req.user!;
  const ip = getClientIp(req);
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, preferredMethod } = req.body as Record<string, string>;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    res.status(400).json({ error: 'Missing Razorpay verification fields.' });
    return;
  }

  const payment = db.prepare('SELECT * FROM payments WHERE gateway_order_id = ?').get(razorpay_order_id) as Record<string, SQLInputValue> | undefined;
  if (!payment || (payment.customer_id !== user.id && user.role !== 'admin')) {
    res.status(404).json({ error: 'Payment order not found.' });
    return;
  }

  if (!verifyRazorpayHmacSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, keySecret)) {
    const now = new Date().toISOString();
    if (payment.status !== 'verified_paid') {
      db.prepare(
        "UPDATE payments SET status = 'failed', failure_code = 'SIGNATURE_MISMATCH', failure_reason = 'Invalid gateway HMAC signature rejected by server', updated_at = ? WHERE id = ?"
      ).run(now, payment.id);
    }
    raiseSecurityAlert({
      severity: 'high',
      category: 'payment_signature_tamper',
      title: 'Invalid Razorpay Signature Rejected',
      description: `HMAC signature verification failed on Razorpay order ${razorpay_order_id}.`,
      userId: user.id,
      ipAddress: ip,
      notifyOwner: true,
    });
    res.status(400).json({ error: 'Invalid payment gateway signature.' });
    return;
  }

  if (payment.status === 'verified_paid') {
    const bookingRow = db.prepare('SELECT status FROM bookings WHERE id = ?').get(payment.booking_id) as { status: string } | undefined;
    res.json({ payment, bookingStatus: bookingRow?.status, alreadyVerified: true });
    return;
  }

  let detectedChannel = preferredMethod === 'upi' ? 'upi' : String(payment.payment_channel || 'razorpay');

  // Cross-verify Razorpay Payment status & amount when live/external API credentials are used
  if (!rzp.isSandboxSimulated) try {
    const authB64 = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rpRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
      method: 'GET',
      headers: { Authorization: `Basic ${authB64}` },
    });
    if (rpRes.ok) {
      const rpPay = (await rpRes.json()) as {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        method?: string;
        error_code?: string;
        error_description?: string;
      };
      const expectedPaise = Math.round(Number(payment.amount) * 100);
      if (rpPay.order_id && rpPay.order_id !== razorpay_order_id) {
        res.status(400).json({ error: 'Razorpay payment order mismatch rejected.' });
        return;
      }
      if (rpPay.currency && rpPay.currency.toUpperCase() !== 'INR') {
        res.status(400).json({ error: 'Only INR currency payments are accepted.' });
        return;
      }
      if (typeof rpPay.amount === 'number' && rpPay.amount < expectedPaise) {
        res.status(400).json({ error: 'Paid amount is less than booking total.' });
        return;
      }
      if (rpPay.status === 'failed' || rpPay.status === 'refunded') {
        const now = new Date().toISOString();
        db.prepare(
          "UPDATE payments SET status = 'failed', gateway_payment_id = ?, transaction_id = ?, failure_code = ?, failure_reason = ?, updated_at = ? WHERE id = ?"
        ).run(
          razorpay_payment_id,
          razorpay_payment_id,
          rpPay.error_code || 'GATEWAY_FAILED',
          rpPay.error_description || `Gateway reported payment status: ${rpPay.status}`,
          now,
          payment.id
        );
        res.status(400).json({ error: `Gateway reported payment ${rpPay.status}.` });
        return;
      }
      if (rpPay.status === 'authorized') {
        await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}/capture`, {
          method: 'POST',
          headers: { Authorization: `Basic ${authB64}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: expectedPaise, currency: 'INR' }),
        }).catch(() => undefined);
      }
      if (typeof rpPay.method === 'string' && rpPay.method.trim()) {
        detectedChannel = rpPay.method.trim().toLowerCase();
      }
    }
  } catch {
    // Non-fatal if Razorpay network fetch is unreachable; cryptographic HMAC already proved server key authenticity
  }

  const finalized = finalizeVerifiedRazorpayPayment({
    paymentId: String(payment.id),
    gatewayPaymentId: razorpay_payment_id,
    gatewaySignature: razorpay_signature,
    paymentChannel: detectedChannel,
    verifiedBy: 'razorpay_hmac',
  });
  if (!finalized.ok) {
    res.status(finalized.status).json({ error: finalized.error });
    return;
  }

  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'razorpay_payment_verified',
    targetType: 'payment',
    targetId: String(payment.id),
    ipAddress: ip,
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: {
      razorpay_order_id,
      razorpay_payment_id,
      receiptNo: finalized.payment.receipt_number,
      paymentChannel: detectedChannel,
      bookingConfirmed: finalized.bookingConfirmed,
    },
  });

  const bookingRow = db.prepare('SELECT status FROM bookings WHERE id = ?').get(payment.booking_id) as { status: string } | undefined;
  res.json({
    payment: finalized.payment,
    bookingStatus: bookingRow?.status,
    bookingConfirmed: finalized.bookingConfirmed,
  });
});

app.post('/api/payments/razorpay/failed', paymentLimiter, requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { orderId, paymentId, code, reason } = req.body as {
    orderId?: string;
    paymentId?: string;
    code?: string;
    reason?: string;
  };
  if (!orderId || typeof orderId !== 'string') {
    res.status(400).json({ error: 'orderId is required.' });
    return;
  }
  const payment = db
    .prepare('SELECT * FROM payments WHERE gateway_order_id = ? AND customer_id = ?')
    .get(orderId.trim(), user.id) as Record<string, SQLInputValue> | undefined;
  if (!payment) {
    res.status(404).json({ error: 'Payment order not found.' });
    return;
  }
  if (payment.status === 'verified_paid') {
    res.json({ payment });
    return;
  }

  const now = new Date().toISOString();
  const safeCode = typeof code === 'string' ? code.trim().slice(0, 64) : 'CHECKOUT_FAILED';
  const safeReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 300) : 'Payment was cancelled or failed in Razorpay Checkout.';
  const safePayId = typeof paymentId === 'string' ? paymentId.trim().slice(0, 64) : '';

  db.prepare(`
    UPDATE payments
    SET status = 'failed',
        gateway_payment_id = CASE WHEN ? != '' THEN ? ELSE gateway_payment_id END,
        transaction_id = CASE WHEN ? != '' THEN ? ELSE transaction_id END,
        failure_code = ?,
        failure_reason = ?,
        updated_at = ?
    WHERE id = ?
  `).run(safePayId, safePayId, safePayId, safePayId, safeCode, safeReason, now, payment.id);

  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'razorpay_checkout_failed',
    targetType: 'payment',
    targetId: String(payment.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'denied',
    metadata: { orderId, paymentId: safePayId, code: safeCode, reason: safeReason },
  });
  emitToAdmins('payment_updated', { paymentId: payment.id, bookingId: payment.booking_id, status: 'failed' });

  res.json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id) });
});

app.post('/api/webhooks/razorpay', (req: AuthedRequest, res) => {
  const webhookSecret = getRazorpayWebhookSecretForMode(getCurrentAppMode());
  const ip = getClientIp(req);
  if (!webhookSecret) {
    res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.' });
    return;
  }
  const signature = String(req.headers['x-razorpay-signature'] || '').trim();
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');

  if (!verifyRazorpayWebhookHmac(rawBody, signature, webhookSecret)) {
    raiseSecurityAlert({
      severity: 'high',
      category: 'webhook_signature_failed',
      title: 'Invalid Razorpay Webhook Signature',
      description: `Rejected untrusted webhook request from IP ${ip}.`,
      ipAddress: ip,
      notifyOwner: true,
    });
    recordAuditLog({
      actorRole: 'webhook',
      actorLabel: 'razorpay',
      action: 'razorpay_webhook_rejected',
      targetType: 'webhook',
      ipAddress: ip,
      userAgent: getUserAgent(req),
      status: 'denied',
    });
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }

  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const headerEventId = String(req.headers['x-razorpay-event-id'] || '').trim();
  const webhookEventKey = headerEventId ? `rzp_evt_${headerEventId}` : `rzp_sha256_${payloadHash}`;
  const existingWebhook = db.prepare('SELECT event_key FROM webhook_events WHERE event_key = ?').get(webhookEventKey) as
    | { event_key: string }
    | undefined;
  if (existingWebhook) {
    res.json({ received: true, duplicateIgnored: true, eventKey: webhookEventKey });
    return;
  }

  const event = (req.body || {}) as {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          currency?: string;
          status?: string;
          method?: string;
          error_code?: string;
          error_description?: string;
          error_reason?: string;
        };
      };
      order?: {
        entity?: {
          id?: string;
          amount?: number;
          amount_paid?: number;
          currency?: string;
          status?: string;
        };
      };
      refund?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          status?: string;
        };
      };
    };
  };

  const eventName = event.event || '';
  const payEntity = event.payload?.payment?.entity;
  const orderEntity = event.payload?.order?.entity;
  const refundEntity = event.payload?.refund?.entity;

  const markWebhookProcessed = () => {
    db.prepare(
      'INSERT OR IGNORE INTO webhook_events (event_key, provider, event_name, payload_hash, processed_at) VALUES (?, ?, ?, ?, ?)'
    ).run(webhookEventKey, 'razorpay', eventName || 'unknown', payloadHash, new Date().toISOString());
  };

  if (payEntity?.currency && payEntity.currency.toUpperCase() !== 'INR') {
    res.status(400).json({ error: 'Unsupported webhook payment currency.' });
    return;
  }
  if (orderEntity?.currency && orderEntity.currency.toUpperCase() !== 'INR') {
    res.status(400).json({ error: 'Unsupported webhook order currency.' });
    return;
  }

  if (eventName === 'payment.captured' && payEntity?.order_id && payEntity?.id) {
    const payment = db.prepare('SELECT * FROM payments WHERE gateway_order_id = ?').get(payEntity.order_id) as Record<string, SQLInputValue> | undefined;
    if (payment) {
      const expectedPaise = Math.round(Number(payment.amount) * 100);
      if (typeof payEntity.amount === 'number' && payEntity.amount < expectedPaise) {
        res.status(400).json({ error: 'Webhook payment amount mismatch.' });
        return;
      }
      const finalized = finalizeVerifiedRazorpayPayment({
        paymentId: String(payment.id),
        gatewayPaymentId: payEntity.id,
        gatewaySignature: signature,
        paymentChannel: payEntity.method || String(payment.payment_channel || 'razorpay'),
        verifiedBy: 'razorpay_webhook',
        webhookEvent: 'payment.captured',
      });
      if (!finalized.ok) {
        res.status(finalized.status).json({ error: finalized.error });
        return;
      }
    } else {
      const shopOrder = db.prepare('SELECT * FROM shop_orders WHERE gateway_order_id = ?').get(payEntity.order_id) as Record<string, SQLInputValue> | undefined;
      if (shopOrder) {
        const expectedPaise = Math.round(Number(shopOrder.total_amount) * 100);
        if (typeof payEntity.amount === 'number' && payEntity.amount < expectedPaise) {
          res.status(400).json({ error: 'Webhook shop payment amount mismatch.' });
          return;
        }
        finalizeVerifiedShopOrderPayment({
          orderId: String(shopOrder.id),
          gatewayPaymentId: payEntity.id,
          gatewaySignature: signature,
          paymentChannel: payEntity.method || String(shopOrder.payment_channel || 'razorpay'),
        });
      } else {
        const ride = db.prepare('SELECT * FROM rides WHERE gateway_order_id = ?').get(payEntity.order_id) as Record<string, SQLInputValue> | undefined;
        if (ride) {
          const expectedPaise = Math.round(Number(ride.final_fare) * 100);
          if (typeof payEntity.amount === 'number' && payEntity.amount < expectedPaise) {
            res.status(400).json({ error: 'Webhook ride payment amount mismatch.' });
            return;
          }
          finalizeVerifiedRidePayment({
            rideId: String(ride.id),
            gatewayPaymentId: payEntity.id,
            gatewaySignature: signature,
            paymentChannel: payEntity.method || String(ride.payment_channel || 'razorpay'),
          });
        }
      }
    }
    recordAuditLog({
      actorRole: 'webhook',
      actorLabel: 'razorpay',
      action: 'razorpay_webhook_payment_captured',
      targetType: 'payment',
      targetId: String(payment?.id || payEntity.order_id),
      ipAddress: ip,
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: { orderId: payEntity.order_id, paymentId: payEntity.id, method: payEntity.method },
    });
    markWebhookProcessed();
    res.json({
      received: true,
      event: 'payment.captured',
      matched: Boolean(
        payment ||
          db.prepare('SELECT id FROM shop_orders WHERE gateway_order_id = ?').get(payEntity.order_id) ||
          db.prepare('SELECT id FROM rides WHERE gateway_order_id = ?').get(payEntity.order_id)
      ),
    });
    return;
  }

  if (eventName === 'order.paid' && orderEntity?.id) {
    const payment = db.prepare('SELECT * FROM payments WHERE gateway_order_id = ?').get(orderEntity.id) as Record<string, SQLInputValue> | undefined;
    let matchedSecondary = false;
    if (payment) {
      const expectedPaise = Math.round(Number(payment.amount) * 100);
      const paidPaise = Number(orderEntity.amount_paid ?? orderEntity.amount ?? 0);
      if (paidPaise > 0 && paidPaise < expectedPaise) {
        res.status(400).json({ error: 'Order paid amount mismatch.' });
        return;
      }
      const gatewayPid = payEntity?.id || String(payment.gateway_payment_id || `order_paid_${orderEntity.id}`);
      const finalized = finalizeVerifiedRazorpayPayment({
        paymentId: String(payment.id),
        gatewayPaymentId: gatewayPid,
        gatewaySignature: signature,
        paymentChannel: payEntity?.method || String(payment.payment_channel || 'razorpay'),
        verifiedBy: 'razorpay_webhook_order_paid',
        webhookEvent: 'order.paid',
      });
      if (!finalized.ok) {
        res.status(finalized.status).json({ error: finalized.error });
        return;
      }
    } else {
      const shopOrder = db.prepare('SELECT * FROM shop_orders WHERE gateway_order_id = ?').get(orderEntity.id) as Record<string, SQLInputValue> | undefined;
      if (shopOrder) {
        matchedSecondary = true;
        const expectedPaise = Math.round(Number(shopOrder.total_amount) * 100);
        const paidPaise = Number(orderEntity.amount_paid ?? orderEntity.amount ?? 0);
        if (paidPaise > 0 && paidPaise < expectedPaise) {
          res.status(400).json({ error: 'Shop order paid amount mismatch.' });
          return;
        }
        const gatewayPid = payEntity?.id || String(shopOrder.gateway_payment_id || `order_paid_${orderEntity.id}`);
        finalizeVerifiedShopOrderPayment({
          orderId: String(shopOrder.id),
          gatewayPaymentId: gatewayPid,
          gatewaySignature: signature,
          paymentChannel: payEntity?.method || String(shopOrder.payment_channel || 'razorpay'),
        });
      } else {
        const ride = db.prepare('SELECT * FROM rides WHERE gateway_order_id = ?').get(orderEntity.id) as Record<string, SQLInputValue> | undefined;
        if (ride) {
          matchedSecondary = true;
          const expectedPaise = Math.round(Number(ride.final_fare) * 100);
          const paidPaise = Number(orderEntity.amount_paid ?? orderEntity.amount ?? 0);
          if (paidPaise > 0 && paidPaise < expectedPaise) {
            res.status(400).json({ error: 'Ride order paid amount mismatch.' });
            return;
          }
          const gatewayPid = payEntity?.id || String(ride.gateway_payment_id || `order_paid_${orderEntity.id}`);
          finalizeVerifiedRidePayment({
            rideId: String(ride.id),
            gatewayPaymentId: gatewayPid,
            gatewaySignature: signature,
            paymentChannel: payEntity?.method || String(ride.payment_channel || 'razorpay'),
          });
        }
      }
    }
    recordAuditLog({
      actorRole: 'webhook',
      actorLabel: 'razorpay',
      action: 'razorpay_webhook_order_paid',
      targetType: 'payment',
      targetId: String(payment?.id || orderEntity.id),
      ipAddress: ip,
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: { orderId: orderEntity.id, paymentId: payEntity?.id || null, status: orderEntity.status },
    });
    markWebhookProcessed();
    res.json({ received: true, event: 'order.paid', matched: Boolean(payment) || matchedSecondary });
    return;
  }

  if (eventName === 'payment.failed' && payEntity?.order_id) {
    const payment = db.prepare('SELECT * FROM payments WHERE gateway_order_id = ?').get(payEntity.order_id) as Record<string, SQLInputValue> | undefined;
    let matchedSecondary = false;
    if (payment && payment.status !== 'verified_paid') {
      const now = new Date().toISOString();
      const reason = payEntity.error_description || payEntity.error_reason || 'Payment failed at Razorpay gateway';
      const code = payEntity.error_code || 'PAYMENT_FAILED';
      db.prepare(`
        UPDATE payments
        SET status = 'failed',
            gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
            transaction_id = COALESCE(NULLIF(?, ''), transaction_id),
            payment_channel = COALESCE(NULLIF(?, ''), payment_channel),
            failure_code = ?,
            failure_reason = ?,
            webhook_event = 'payment.failed',
            updated_at = ?
        WHERE id = ?
      `).run(payEntity.id || '', payEntity.id || '', payEntity.method || '', code, reason, now, payment.id);

      const notif = createNotification(
        payment.customer_id as string,
        'payment_failed',
        'Payment Failed — Action Required',
        `Your online payment of ₹${payment.amount} failed (${reason}). Please retry safely from My Bookings.`,
        'bookings',
        payment.booking_id as string
      );
      emitToUser(payment.customer_id as string, 'notification', notif);
      emitToUser(payment.customer_id as string, 'payment_updated', { paymentId: payment.id, status: 'failed' });
      emitToAdmins('payment_updated', { paymentId: payment.id, bookingId: payment.booking_id, status: 'failed' });
    } else if (!payment) {
      const shopOrder = db.prepare('SELECT * FROM shop_orders WHERE gateway_order_id = ?').get(payEntity.order_id) as Record<string, SQLInputValue> | undefined;
      if (shopOrder && shopOrder.payment_status !== 'verified_paid') {
        matchedSecondary = true;
        const now = new Date().toISOString();
        const reason = payEntity.error_description || payEntity.error_reason || 'Payment failed at Razorpay gateway';
        db.prepare(`
          UPDATE shop_orders
          SET payment_status = 'failed',
              gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
              transaction_id = COALESCE(NULLIF(?, ''), transaction_id),
              failure_reason = ?,
              updated_at = ?
          WHERE id = ?
        `).run(payEntity.id || '', payEntity.id || '', reason, now, shopOrder.id);
        emitToUser(shopOrder.customer_id as string, 'shop_order_updated', { orderId: shopOrder.id, paymentStatus: 'failed' });
        emitToAdmins('shop_order_updated', { orderId: shopOrder.id, paymentStatus: 'failed' });
      } else if (!shopOrder) {
        const ride = db.prepare('SELECT * FROM rides WHERE gateway_order_id = ?').get(payEntity.order_id) as Record<string, SQLInputValue> | undefined;
        if (ride && ride.payment_status !== 'verified_paid') {
          matchedSecondary = true;
          const now = new Date().toISOString();
          const reason = payEntity.error_description || payEntity.error_reason || 'Payment failed at Razorpay gateway';
          db.prepare(`
            UPDATE rides
            SET payment_status = 'failed',
                gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
                transaction_id = COALESCE(NULLIF(?, ''), transaction_id),
                failure_reason = ?,
                updated_at = ?
            WHERE id = ?
          `).run(payEntity.id || '', payEntity.id || '', reason, now, ride.id);
          emitToUser(ride.customer_id as string, 'ride_updated', { rideId: ride.id, paymentStatus: 'failed' });
          emitToAdmins('ride_updated', { rideId: ride.id, paymentStatus: 'failed' });
        }
      }
    }
    recordAuditLog({
      actorRole: 'webhook',
      actorLabel: 'razorpay',
      action: 'razorpay_webhook_payment_failed',
      targetType: 'payment',
      targetId: String(payment?.id || payEntity.order_id),
      ipAddress: ip,
      userAgent: getUserAgent(req),
      status: 'denied',
      metadata: { orderId: payEntity.order_id, paymentId: payEntity.id, code: payEntity.error_code, reason: payEntity.error_description },
    });
    markWebhookProcessed();
    res.json({ received: true, event: 'payment.failed', matched: Boolean(payment) || matchedSecondary });
    return;
  }

  if ((eventName === 'refund.processed' || eventName === 'refund.failed') && refundEntity?.payment_id) {
    const payment = db.prepare('SELECT * FROM payments WHERE gateway_payment_id = ?').get(refundEntity.payment_id) as
      | Record<string, SQLInputValue>
      | undefined;
    if (payment) {
      const now = new Date().toISOString();
      const nextRefundStatus = eventName === 'refund.processed' ? 'refunded' : 'refund_failed';
      const refundAmt = typeof refundEntity.amount === 'number' ? Math.round(refundEntity.amount / 100) : Number(payment.amount);
      db.prepare(`
        UPDATE payments
        SET refund_status = ?, refund_id = ?, refund_amount = ?, webhook_event = ?, refund_updated_at = ?, updated_at = ?
        WHERE id = ?
      `).run(nextRefundStatus, refundEntity.id || '', refundAmt, eventName, now, now, payment.id);
      if (nextRefundStatus === 'refunded') {
        db.prepare("UPDATE platform_commissions SET status = 'refunded' WHERE booking_id = ?").run(payment.booking_id);
      }
      emitToUser(payment.customer_id as string, 'payment_updated', { paymentId: payment.id, refundStatus: nextRefundStatus });
      emitToAdmins('payment_updated', { paymentId: payment.id, refundStatus: nextRefundStatus });
    }
    markWebhookProcessed();
    res.json({ received: true, event: eventName, matched: Boolean(payment) });
    return;
  }

  markWebhookProcessed();
  res.json({ received: true, event: eventName });
});

app.post('/api/payments/:id/refund-request', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { reason } = (req.body || {}) as { reason?: string };
  const payment = db.prepare('SELECT * FROM payments WHERE id = ? AND customer_id = ?').get(req.params.id, user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!payment) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }
  if (payment.status !== 'verified_paid') {
    res.status(400).json({ error: 'Only verified paid transactions are eligible for refund requests.' });
    return;
  }
  if (payment.refund_status === 'refunded' || payment.refund_status === 'refund_processing') {
    res.status(400).json({ error: `Refund is already in "${payment.refund_status}" state.` });
    return;
  }
  const now = new Date().toISOString();
  const safeReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 300) : 'Customer requested refund';
  db.prepare(`
    UPDATE payments
    SET refund_status = 'refund_requested', refund_reason = ?, refund_amount = ?, refund_updated_at = ?, updated_at = ?
    WHERE id = ?
  `).run(safeReason, payment.amount, now, now, payment.id);

  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'customer_refund_requested',
    targetType: 'payment',
    targetId: String(payment.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { reason: safeReason, amount: payment.amount },
  });
  emitToAdmins('payment_updated', { paymentId: payment.id, refundStatus: 'refund_requested' });
  res.json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id) });
});

app.get('/api/admin/payments', requireRole('admin'), (_req, res) => {
  const payments = db
    .prepare(`
      SELECT p.*, b.booking_code, b.service_title, b.status as booking_status, b.scheduled_date,
             cu.full_name as customer_name, cu.mobile as customer_mobile,
             pu.full_name as provider_name
      FROM payments p
      JOIN bookings b ON b.id = p.booking_id
      JOIN users cu ON cu.id = p.customer_id
      JOIN users pu ON pu.id = p.provider_user_id
      ORDER BY p.created_at DESC
      LIMIT 300
    `)
    .all() as Array<Record<string, unknown>>;

  const agg = db
    .prepare(`
      SELECT
        COUNT(*) as totalCount,
        SUM(CASE WHEN status = 'verified_paid' THEN 1 ELSE 0 END) as successfulCount,
        COALESCE(SUM(CASE WHEN status = 'verified_paid' THEN amount ELSE 0 END), 0) as successfulAmount,
        SUM(CASE WHEN status IN ('awaiting_payment', 'cash_pending_confirmation', 'upi_reference_submitted') THEN 1 ELSE 0 END) as pendingCount,
        COALESCE(SUM(CASE WHEN status IN ('awaiting_payment', 'cash_pending_confirmation', 'upi_reference_submitted') THEN amount ELSE 0 END), 0) as pendingAmount,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failedCount,
        COALESCE(SUM(CASE WHEN status = 'failed' THEN amount ELSE 0 END), 0) as failedAmount,
        SUM(CASE WHEN refund_status = 'refund_requested' THEN 1 ELSE 0 END) as refundRequestedCount,
        SUM(CASE WHEN refund_status = 'refund_processing' THEN 1 ELSE 0 END) as refundProcessingCount,
        SUM(CASE WHEN refund_status = 'refunded' THEN 1 ELSE 0 END) as refundedCount,
        COALESCE(SUM(CASE WHEN refund_status = 'refunded' THEN CASE WHEN refund_amount > 0 THEN refund_amount ELSE amount END ELSE 0 END), 0) as refundedAmount,
        COALESCE(SUM(CASE WHEN status = 'verified_paid' AND refund_status != 'refunded' THEN platform_commission ELSE 0 END), 0) as totalCommission
      FROM payments
    `)
    .get() as Record<string, number>;

  res.json({ summary: agg, payments });
});

type RefundTargetStatus = 'refund_processing' | 'refunded' | 'refund_failed' | 'refund_rejected';

async function dispatchPaymentRefund(params: {
  payment: Record<string, SQLInputValue>;
  refundStatus: RefundTargetStatus;
  requestedAmt: number;
  notes: string;
  actor: NonNullable<AuthedRequest['user']>;
  req: AuthedRequest;
  processViaRazorpay?: boolean;
}): Promise<{ ok: true; payment: unknown; finalRefundStatus: RefundTargetStatus } | { ok: false; statusCode: number; error: string }> {
  const { payment, refundStatus, requestedAmt, notes, actor, req, processViaRazorpay } = params;
  let gatewayRefundId = String(payment.refund_id || '');
  let finalRefundStatus: RefundTargetStatus = refundStatus;
  const hasGatewayPayment = Boolean(payment.gateway_payment_id && String(payment.gateway_payment_id).trim());

  if ((processViaRazorpay || hasGatewayPayment) && (refundStatus === 'refund_processing' || refundStatus === 'refunded')) {
    if (!hasGatewayPayment) {
      return { ok: false, statusCode: 400, error: 'Online gateway refund requires a verified gateway_payment_id.' };
    }
    const rzp = getConfiguredRazorpay();
    if (!rzp) {
      return {
        ok: false,
        statusCode: 503,
        error: 'Razorpay credentials are not configured on the server. Configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET before approving online gateway refunds.',
      };
    }
    try {
      const authB64 = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
      const rpRes = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(String(payment.gateway_payment_id))}/refund`,
        {
          method: 'POST',
          headers: { Authorization: `Basic ${authB64}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: Math.round(requestedAmt * 100),
            notes: { reason: notes || 'Admin approved marketplace refund', payment_id: String(payment.id) },
          }),
        }
      );
      if (!rpRes.ok) {
        finalRefundStatus = 'refund_failed';
      } else {
        const rpRefund = (await rpRes.json()) as { id?: string; status?: string };
        gatewayRefundId = rpRefund.id || gatewayRefundId;
        finalRefundStatus = rpRefund.status === 'processed' ? 'refunded' : 'refund_processing';
      }
    } catch {
      finalRefundStatus = 'refund_failed';
    }
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE payments
    SET refund_status = ?,
        refund_id = ?,
        refund_amount = ?,
        refund_reason = ?,
        refund_updated_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(finalRefundStatus, gatewayRefundId, requestedAmt, notes, now, now, payment.id);

  if (finalRefundStatus === 'refunded') {
    db.prepare("UPDATE platform_commissions SET status = 'refunded' WHERE booking_id = ?").run(payment.booking_id);
  }

  recordAuditLog({
    actorUserId: actor.id,
    actorRole: actor.role,
    actorLabel: actor.email || actor.mobile || actor.full_name,
    action: `admin_refund_${finalRefundStatus}`,
    targetType: 'payment',
    targetId: String(payment.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: finalRefundStatus === 'refund_failed' ? 'denied' : 'success',
    metadata: { refundStatus: finalRefundStatus, refundAmount: requestedAmt, gatewayRefundId },
  });

  const custNotif = createNotification(
    payment.customer_id as string,
    'refund_status_updated',
    `Refund Update: ${finalRefundStatus.replace(/_/g, ' ')}`,
    `Refund tracking for ₹${requestedAmt} is now "${finalRefundStatus.replace(/_/g, ' ')}"${gatewayRefundId ? ` (Ref: ${gatewayRefundId})` : ''}.`,
    'bookings',
    payment.booking_id as string
  );
  emitToUser(payment.customer_id as string, 'notification', custNotif);
  emitToUser(payment.customer_id as string, 'payment_updated', { paymentId: payment.id, refundStatus: finalRefundStatus });
  emitToAdmins('payment_updated', { paymentId: payment.id, refundStatus: finalRefundStatus });

  if (finalRefundStatus === 'refund_failed') {
    return {
      ok: false,
      statusCode: 502,
      error: 'Razorpay rejected or could not process the refund request. Payment has been marked refund_failed.',
    };
  }

  return {
    ok: true,
    finalRefundStatus,
    payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id),
  };
}

app.patch('/api/admin/payments/:id/refund', requireRole('admin'), async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const { refundStatus, refundAmount, refundReason, processViaRazorpay } = req.body as {
    refundStatus?: RefundTargetStatus;
    refundAmount?: number;
    refundReason?: string;
    processViaRazorpay?: boolean;
  };
  const allowedStatuses = ['refund_processing', 'refunded', 'refund_failed', 'refund_rejected'] as const;
  if (!refundStatus || !allowedStatuses.includes(refundStatus)) {
    res.status(400).json({ error: 'Valid refundStatus (refund_processing, refunded, refund_failed, refund_rejected) is required.' });
    return;
  }

  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!payment) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }
  if (payment.status !== 'verified_paid') {
    res.status(400).json({ error: 'Refund tracking is only permitted for verified paid transactions.' });
    return;
  }

  const maxAmount = Number(payment.amount);
  const requestedAmt = refundAmount !== undefined ? Number(refundAmount) : maxAmount;
  if (!Number.isFinite(requestedAmt) || requestedAmt <= 0 || requestedAmt > maxAmount) {
    res.status(400).json({ error: `Refund amount must be between ₹1 and ₹${maxAmount}.` });
    return;
  }

  const notes = typeof refundReason === 'string' && refundReason.trim() ? refundReason.trim().slice(0, 300) : String(payment.refund_reason || '');
  const result = await dispatchPaymentRefund({
    payment,
    refundStatus,
    requestedAmt,
    notes,
    actor,
    req,
    processViaRazorpay: Boolean(processViaRazorpay || payment.gateway_payment_id),
  });

  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }

  res.json({ payment: result.payment });
});

// ==================== REVIEWS ====================
app.post('/api/reviews', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { bookingId, rating, comment } = req.body as { bookingId?: string; rating?: number; comment?: string };
  const nRating = Number(rating);
  if (!bookingId || !Number.isInteger(nRating) || nRating < 1 || nRating > 5 || typeof comment !== 'string' || comment.trim().length < 3) {
    res.status(400).json({ error: 'Valid rating (1–5) and review comment are required.' });
    return;
  }
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND customer_id = ?').get(bookingId, user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!booking || booking.status !== 'Completed') {
    res.status(400).json({ error: 'Reviews can only be submitted for Completed bookings.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM reviews WHERE booking_id = ?').get(bookingId);
  if (existing) {
    res.status(409).json({ error: 'You have already reviewed this booking.' });
    return;
  }

  const targetType = booking.worker_profile_id ? 'worker' : 'machine';
  const targetId = (booking.worker_profile_id || booking.machine_id) as string;
  const revId = newId('rev');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO reviews (id, booking_id, reviewer_id, target_user_id, target_type, target_id, rating, comment, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(revId, bookingId, user.id, booking.provider_user_id, targetType, targetId, nRating, comment.trim().slice(0, 600), now);

  const stats = db.prepare('SELECT AVG(rating) as avg_r, COUNT(*) as cnt FROM reviews WHERE target_type = ? AND target_id = ?').get(
    targetType,
    targetId
  ) as { avg_r: number; cnt: number };
  const roundedAvg = Math.round((stats.avg_r || 0) * 10) / 10;

  if (targetType === 'worker') {
    db.prepare('UPDATE worker_profiles SET rating_avg = ?, review_count = ? WHERE id = ?').run(roundedAvg, stats.cnt, targetId);
  } else {
    db.prepare('UPDATE machine_listings SET rating_avg = ?, review_count = ? WHERE id = ?').run(roundedAvg, stats.cnt, targetId);
  }

  const notif = createNotification(
    booking.provider_user_id as string,
    'new_review',
    `New ${nRating}★ Review (${booking.booking_code})`,
    comment.trim().slice(0, 120),
    booking.provider_type === 'worker' ? 'worker_dashboard' : 'owner_dashboard',
    bookingId
  );
  emitToUser(booking.provider_user_id as string, 'notification', notif);

  res.status(201).json({ review: db.prepare('SELECT * FROM reviews WHERE id = ?').get(revId) });
});

// ==================== NOTIFICATIONS, ROLE SWITCH, COMPLAINTS, SUPPORT ====================
app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').all(req.user!.id);
  res.json({ notifications: rows });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

app.get('/api/role-requests', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM role_switch_requests WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  res.json({ requests: rows });
});

app.post('/api/role-requests', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { requestedRole, details } = req.body as {
    requestedRole?: 'worker' | 'service_provider' | 'technician' | 'delivery_partner' | 'seller' | 'machine_owner';
    details?: Record<string, unknown>;
  };
  const allowedRequested = ['worker', 'service_provider', 'technician', 'delivery_partner', 'seller', 'machine_owner'];
  if (!requestedRole || !allowedRequested.includes(requestedRole)) {
    res.status(400).json({ error: 'Selected role upgrade is not valid.' });
    return;
  }
  const existing = db.prepare("SELECT id FROM role_switch_requests WHERE user_id = ? AND status = 'pending'").get(user.id);
  if (existing) {
    res.status(409).json({ error: 'You already have a pending role verification request.' });
    return;
  }
  const id = newId('rreq');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO role_switch_requests (id, user_id, requested_role, details_json, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'pending', ?, ?)
  `).run(id, user.id, requestedRole, JSON.stringify(details || {}), now, now);

  emitToAdmins('role_request_created', { id, userId: user.id, requestedRole });
  res.status(201).json({ request: db.prepare('SELECT * FROM role_switch_requests WHERE id = ?').get(id) });
});

app.get('/api/complaints', requireAuth, (req: AuthedRequest, res) => {
  const isPrivileged = req.user!.role === 'admin' || req.user!.role === 'support' || req.user!.role === 'manager';
  const rows = isPrivileged
    ? db.prepare(`
        SELECT c.*, u.full_name as reporter_name
        FROM complaints c JOIN users u ON u.id = c.user_id
        ORDER BY c.created_at DESC
      `).all()
    : db.prepare('SELECT * FROM complaints WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  res.json({ complaints: rows });
});

app.post('/api/complaints', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { bookingId, againstUserId, category, subject, description } = req.body as Record<string, string>;
  const validCats = ['booking_dispute', 'payment_issue', 'safety', 'fraud', 'service_quality', 'other'];
  if (!validCats.includes(category) || !subject?.trim() || !description?.trim()) {
    res.status(400).json({ error: 'Category, subject, and description are required.' });
    return;
  }
  const id = newId('cmp');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO complaints (id, booking_id, user_id, against_user_id, category, subject, description, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
  `).run(id, bookingId || '', user.id, againstUserId || '', category, subject.trim().slice(0, 120), description.trim().slice(0, 1000), now, now);

  emitToAdmins('complaint_created', { id });
  res.status(201).json({ complaint: db.prepare('SELECT * FROM complaints WHERE id = ?').get(id) });
});

app.get('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const isSupportStaff = isAdminUser(user) || user.role === 'support' || user.role === 'manager';
  const rows = isSupportStaff
    ? db.prepare('SELECT * FROM support_messages ORDER BY created_at DESC LIMIT 200').all()
    : db.prepare('SELECT * FROM support_messages WHERE user_id = ? ORDER BY created_at ASC').all(user.id);
  res.json({ messages: rows });
});

app.post('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { message, targetUserId } = req.body as { message?: string; targetUserId?: string };
  if (typeof message !== 'string' || message.trim().length < 2) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }
  const isAdminReply = (isAdminUser(user) || user.role === 'support' || user.role === 'manager') && targetUserId;
  const ownerId = isAdminReply ? targetUserId : user.id;
  const id = newId('sup');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO support_messages (id, user_id, ticket_id, sender_role, sender_name, message, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, ownerId, `TKT-${ownerId.slice(-6)}`, isAdminReply ? 'support' : 'user', user.full_name, message.trim().slice(0, 1000), now);

  const row = db.prepare('SELECT * FROM support_messages WHERE id = ?').get(id);
  if (isAdminReply) {
    emitToUser(ownerId, 'support_message', row);
  } else {
    emitToAdmins('support_message', row);
  }
  res.status(201).json({ message: row });
});

// ==================== WORKER & MACHINE OWNER DASHBOARDS ====================
app.get('/api/documents', requireAuth, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
  res.json({ documents: rows });
});

app.post('/api/documents', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { docType, docNumberMasked, fileUrl } = req.body as { docType?: string; docNumberMasked?: string; fileUrl?: string };
  const allowed = ['aadhaar_masked', 'pan', 'driving_license', 'rc_book', 'skill_certificate'];
  if (!docType || !allowed.includes(docType) || !docNumberMasked?.trim() || !fileUrl?.trim()) {
    res.status(400).json({ error: 'Document type, masked number, and uploaded document file are required.' });
    return;
  }
  const cleanUrl = fileUrl.trim().slice(0, 300);
  const uploadFilename = extractUploadFilename(cleanUrl);
  if (!uploadFilename) {
    res.status(400).json({ error: 'Invalid uploaded document file reference.' });
    return;
  }
  const uploadMeta = db
    .prepare('SELECT uploader_user_id FROM uploaded_files WHERE filename = ?')
    .get(uploadFilename) as { uploader_user_id: string } | undefined;
  if (uploadMeta && uploadMeta.uploader_user_id !== user.id && !isAdminUser(user)) {
    res.status(403).json({ error: 'You cannot attach a file uploaded by another user.' });
    return;
  }
  markUploadScope(uploadFilename, user.id, 'kyc', isAdminUser(user));

  const id = newId('doc');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO documents (id, user_id, doc_type, doc_number_masked, file_url, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(id, user.id, docType, docNumberMasked.trim().slice(0, 40), cleanUrl, now, now);

  emitToAdmins('document_submitted', { id, userId: user.id });
  res.status(201).json({ document: db.prepare('SELECT * FROM documents WHERE id = ?').get(id) });
});

app.get('/api/worker/dashboard', requireRole(...WORKER_LIKE_ROLES, 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = db.prepare('SELECT * FROM worker_profiles WHERE user_id = ?').get(user.id);
  const bookings = db.prepare(`
    SELECT b.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
           p.id as payment_id, p.method as payment_method, p.payment_channel, p.status as payment_status,
           p.refund_status, p.transaction_id, p.upi_reference_id, p.receipt_number
    FROM bookings b
    JOIN users cu ON cu.id = b.customer_id
    LEFT JOIN payments p ON p.id = (
      SELECT p2.id FROM payments p2
      WHERE p2.booking_id = b.id
      ORDER BY CASE WHEN p2.status = 'verified_paid' THEN 0 WHEN p2.status = 'refunded' THEN 1 ELSE 2 END, p2.created_at DESC
      LIMIT 1
    )
    WHERE b.provider_user_id = ? AND b.provider_type = 'worker'
    ORDER BY b.created_at DESC
  `).all(user.id);
  const reviews = db.prepare(`
    SELECT r.*, u.full_name as reviewer_name
    FROM reviews r JOIN users u ON u.id = r.reviewer_id
    WHERE r.target_user_id = ? AND r.target_type = 'worker'
    ORDER BY r.created_at DESC
  `).all(user.id);
  const earningsRow = db.prepare(`
    SELECT COALESCE(SUM(provider_payout), 0) as total_earned
    FROM payments WHERE provider_user_id = ? AND status = 'verified_paid'
  `).get(user.id) as { total_earned: number };

  res.json({ profile, bookings, reviews, totalEarned: earningsRow.total_earned });
});

app.put('/api/worker/profile', requireRole(...WORKER_LIKE_ROLES, 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const {
    fullName,
    bio,
    workerCategory,
    skills,
    categoryIds,
    experienceYears,
    serviceArea,
    radiusKm,
    hourlyRate,
    dailyRate,
    languages,
    availableDates,
    isAvailable,
    state,
    district,
    village,
    pinCode,
    lat,
    lng,
    vehicleType,
    vehicleNumber,
    payoutUpi,
    emergencyReady,
  } = req.body as Record<string, unknown>;

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE worker_profiles
    SET full_name = COALESCE(?, full_name),
        bio = COALESCE(?, bio),
        worker_category = COALESCE(?, worker_category),
        skills_json = COALESCE(?, skills_json),
        category_ids_json = COALESCE(?, category_ids_json),
        experience_years = COALESCE(?, experience_years),
        service_area = COALESCE(?, service_area),
        radius_km = COALESCE(?, radius_km),
        hourly_rate = COALESCE(?, hourly_rate),
        daily_rate = COALESCE(?, daily_rate),
        languages_json = COALESCE(?, languages_json),
        available_dates_json = COALESCE(?, available_dates_json),
        is_available = COALESCE(?, is_available),
        state = COALESCE(?, state),
        district = COALESCE(?, district),
        village = COALESCE(?, village),
        pin_code = COALESCE(?, pin_code),
        lat = COALESCE(?, lat),
        lng = COALESCE(?, lng),
        vehicle_type = COALESCE(?, vehicle_type),
        vehicle_number = COALESCE(?, vehicle_number),
        payout_upi = COALESCE(?, payout_upi),
        emergency_ready = COALESCE(?, emergency_ready),
        updated_at = ?
    WHERE user_id = ?
  `).run(
    typeof fullName === 'string' && fullName.trim() ? fullName.trim().slice(0, 100) : null,
    typeof bio === 'string' ? bio.trim().slice(0, 600) : null,
    typeof workerCategory === 'string' && workerCategory.trim() ? workerCategory.trim().slice(0, 60) : null,
    Array.isArray(skills) ? JSON.stringify(skills.slice(0, 20)) : null,
    Array.isArray(categoryIds) ? JSON.stringify(categoryIds.slice(0, 20)) : null,
    typeof experienceYears === 'number' ? Math.max(0, Math.min(60, experienceYears)) : null,
    typeof serviceArea === 'string' ? serviceArea.trim().slice(0, 120) : null,
    typeof radiusKm === 'number' ? Math.max(5, Math.min(250, radiusKm)) : null,
    typeof hourlyRate === 'number' ? Math.max(50, hourlyRate) : null,
    typeof dailyRate === 'number' ? Math.max(100, dailyRate) : null,
    Array.isArray(languages) ? JSON.stringify(languages.slice(0, 15)) : null,
    Array.isArray(availableDates) ? JSON.stringify(availableDates.slice(0, 60)) : null,
    typeof isAvailable === 'boolean' ? (isAvailable ? 1 : 0) : null,
    typeof state === 'string' ? state.trim() : null,
    typeof district === 'string' ? district.trim() : null,
    typeof village === 'string' ? village.trim() : null,
    typeof pinCode === 'string' ? pinCode.trim() : null,
    typeof lat === 'number' && Number.isFinite(lat) ? lat : null,
    typeof lng === 'number' && Number.isFinite(lng) ? lng : null,
    typeof vehicleType === 'string' ? vehicleType.trim().slice(0, 40) : null,
    typeof vehicleNumber === 'string' ? vehicleNumber.trim().toUpperCase().slice(0, 24) : null,
    typeof payoutUpi === 'string' ? payoutUpi.trim().slice(0, 80) : null,
    typeof emergencyReady === 'boolean' ? (emergencyReady ? 1 : 0) : null,
    now,
    user.id
  );
  res.json({ profile: db.prepare('SELECT * FROM worker_profiles WHERE user_id = ?').get(user.id) });
});

app.get('/api/owner/dashboard', requireRole('machine_owner', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const owner = db.prepare('SELECT * FROM machine_owners WHERE user_id = ?').get(user.id);
  const machines = db.prepare('SELECT * FROM machine_listings WHERE owner_user_id = ? ORDER BY created_at DESC').all(user.id);
  const bookings = db.prepare(`
    SELECT b.*, cu.full_name as customer_name, cu.mobile as customer_mobile, m.machine_name,
           p.id as payment_id, p.method as payment_method, p.payment_channel, p.status as payment_status,
           p.refund_status, p.transaction_id, p.upi_reference_id, p.receipt_number
    FROM bookings b
    JOIN users cu ON cu.id = b.customer_id
    LEFT JOIN machine_listings m ON m.id = b.machine_id
    LEFT JOIN payments p ON p.id = (
      SELECT p2.id FROM payments p2
      WHERE p2.booking_id = b.id
      ORDER BY CASE WHEN p2.status = 'verified_paid' THEN 0 WHEN p2.status = 'refunded' THEN 1 ELSE 2 END, p2.created_at DESC
      LIMIT 1
    )
    WHERE b.provider_user_id = ? AND b.provider_type = 'machine_owner'
    ORDER BY b.created_at DESC
  `).all(user.id);
  const earningsRow = db.prepare(`
    SELECT COALESCE(SUM(provider_payout), 0) as total_earned
    FROM payments WHERE provider_user_id = ? AND status = 'verified_paid'
  `).get(user.id) as { total_earned: number };
  res.json({ owner, machines, bookings, totalEarned: earningsRow.total_earned });
});

app.put('/api/owner/profile', requireRole('machine_owner', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { businessName, ownerName, payoutUpi, state, district, village, pinCode } = (req.body || {}) as Record<string, unknown>;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE machine_owners
    SET business_name = COALESCE(?, business_name),
        owner_name = COALESCE(?, owner_name),
        payout_upi = COALESCE(?, payout_upi),
        state = COALESCE(?, state),
        district = COALESCE(?, district),
        village = COALESCE(?, village),
        pin_code = COALESCE(?, pin_code),
        updated_at = ?
    WHERE user_id = ?
  `).run(
    typeof businessName === 'string' && businessName.trim() ? businessName.trim().slice(0, 120) : null,
    typeof ownerName === 'string' && ownerName.trim() ? ownerName.trim().slice(0, 100) : null,
    typeof payoutUpi === 'string' ? payoutUpi.trim().slice(0, 80) : null,
    typeof state === 'string' ? state.trim().slice(0, 60) : null,
    typeof district === 'string' ? district.trim().slice(0, 60) : null,
    typeof village === 'string' ? village.trim().slice(0, 80) : null,
    typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : null,
    now,
    user.id
  );
  res.json({ owner: db.prepare('SELECT * FROM machine_owners WHERE user_id = ?').get(user.id) });
});

app.post('/api/owner/machines', requireRole('machine_owner', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const owner = db.prepare('SELECT * FROM machine_owners WHERE user_id = ?').get(user.id) as { id: string } | undefined;
  if (!owner) {
    res.status(400).json({ error: 'Machine owner profile not found.' });
    return;
  }
  const {
    machineType,
    machineName,
    description,
    photos,
    videoUrl,
    state,
    district,
    village,
    pinCode,
    lat,
    lng,
    hourlyRate,
    dailyRate,
    perAcreRate,
    operatorIncluded,
    operatorName,
    deliveryCharge,
    availabilityDates,
  } = req.body as Record<string, unknown>;

  if (typeof machineType !== 'string' || typeof machineName !== 'string' || !machineType.trim() || !machineName.trim()) {
    res.status(400).json({ error: 'Machine type and machine name are required.' });
    return;
  }

  const id = newId('mach');
  const now = new Date().toISOString();
  const safePhotos = Array.isArray(photos) ? photos.filter((p): p is string => typeof p === 'string').slice(0, 6) : [];

  db.prepare(`
    INSERT INTO machine_listings (
      id, owner_id, owner_user_id, machine_type, machine_name, description, photos_json, video_url,
      state, district, village, pin_code, lat, lng, hourly_rate, daily_rate, per_acre_rate,
      operator_included, operator_name, delivery_charge, availability_dates_json,
      booking_status, approval_status, rating_avg, review_count, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', 'pending', 0, 0, ?, ?)
  `).run(
    id,
    owner.id,
    user.id,
    machineType.trim().slice(0, 60),
    machineName.trim().slice(0, 120),
    typeof description === 'string' ? description.trim().slice(0, 800) : '',
    JSON.stringify(safePhotos),
    typeof videoUrl === 'string' ? videoUrl.trim().slice(0, 240) : '',
    typeof state === 'string' ? state.trim() : user.state,
    typeof district === 'string' ? district.trim() : user.district,
    typeof village === 'string' ? village.trim() : user.village,
    typeof pinCode === 'string' ? pinCode.trim() : user.pin_code,
    typeof lat === 'number' && Number.isFinite(lat) ? lat : user.lat,
    typeof lng === 'number' && Number.isFinite(lng) ? lng : user.lng,
    Math.max(100, Number(hourlyRate) || 800),
    Math.max(500, Number(dailyRate) || 5000),
    Math.max(0, Number(perAcreRate) || 0),
    operatorIncluded ? 1 : 0,
    typeof operatorName === 'string' ? operatorName.trim().slice(0, 80) : '',
    Math.max(0, Number(deliveryCharge) || 0),
    Array.isArray(availabilityDates) ? JSON.stringify(availabilityDates.slice(0, 60)) : '[]',
    now,
    now
  );

  db.prepare('UPDATE machine_owners SET total_machines = total_machines + 1, updated_at = ? WHERE id = ?').run(now, owner.id);
  for (const photoUrl of safePhotos) {
    markUploadScope(photoUrl, user.id, 'machine', isAdminUser(user));
  }
  emitToAdmins('machine_submitted', { id, machineName });

  res.status(201).json({ machine: db.prepare('SELECT * FROM machine_listings WHERE id = ?').get(id) });
});

app.put('/api/owner/machines/:id', requireRole('machine_owner', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const existing = db.prepare('SELECT * FROM machine_listings WHERE id = ?').get(req.params.id) as { owner_user_id: string } | undefined;
  if (!existing || (existing.owner_user_id !== user.id && !isAdminUser(user))) {
    res.status(404).json({ error: 'Machine listing not found.' });
    return;
  }
  const { machineName, description, hourlyRate, dailyRate, perAcreRate, operatorIncluded, operatorName, deliveryCharge, bookingStatus, availabilityDates } =
    req.body as Record<string, unknown>;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE machine_listings
    SET machine_name = COALESCE(?, machine_name),
        description = COALESCE(?, description),
        hourly_rate = COALESCE(?, hourly_rate),
        daily_rate = COALESCE(?, daily_rate),
        per_acre_rate = COALESCE(?, per_acre_rate),
        operator_included = COALESCE(?, operator_included),
        operator_name = COALESCE(?, operator_name),
        delivery_charge = COALESCE(?, delivery_charge),
        booking_status = COALESCE(?, booking_status),
        availability_dates_json = COALESCE(?, availability_dates_json),
        updated_at = ?
    WHERE id = ?
  `).run(
    typeof machineName === 'string' && machineName.trim() ? machineName.trim() : null,
    typeof description === 'string' ? description.trim() : null,
    typeof hourlyRate === 'number' ? Math.max(100, hourlyRate) : null,
    typeof dailyRate === 'number' ? Math.max(500, dailyRate) : null,
    typeof perAcreRate === 'number' ? Math.max(0, perAcreRate) : null,
    typeof operatorIncluded === 'boolean' ? (operatorIncluded ? 1 : 0) : null,
    typeof operatorName === 'string' ? operatorName.trim() : null,
    typeof deliveryCharge === 'number' ? Math.max(0, deliveryCharge) : null,
    ['available', 'booked', 'maintenance'].includes(String(bookingStatus)) ? String(bookingStatus) : null,
    Array.isArray(availabilityDates) ? JSON.stringify(availabilityDates) : null,
    now,
    req.params.id
  );
  res.json({ machine: db.prepare('SELECT * FROM machine_listings WHERE id = ?').get(req.params.id) });
});

app.delete('/api/owner/machines/:id', requireRole('machine_owner', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const existing = db.prepare('SELECT * FROM machine_listings WHERE id = ?').get(req.params.id) as { owner_user_id: string } | undefined;
  if (!existing || (existing.owner_user_id !== user.id && user.role !== 'admin')) {
    res.status(404).json({ error: 'Machine listing not found.' });
    return;
  }
  db.prepare('DELETE FROM machine_listings WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== ADMIN PANEL ROUTES ====================
app.get('/api/admin/overview', requireRole('admin'), (_req, res) => {
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_catalog_provider = 0').get() as { c: number }).c;
  const workersCount = (db.prepare('SELECT COUNT(*) as c FROM worker_profiles').get() as { c: number }).c;
  const sellersCount = (db.prepare('SELECT COUNT(*) as c FROM seller_profiles').get() as { c: number }).c;
  const machinesCount = (db.prepare('SELECT COUNT(*) as c FROM machine_listings').get() as { c: number }).c;
  const bookingsCount = (db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c;
  const productsCount = (db.prepare('SELECT COUNT(*) as c FROM shop_products').get() as { c: number }).c;
  const shopOrdersCount = (db.prepare('SELECT COUNT(*) as c FROM shop_orders').get() as { c: number }).c;
  const ridesCount = (db.prepare('SELECT COUNT(*) as c FROM rides').get() as { c: number }).c;
  const revenueRow = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) as gross, COALESCE(SUM(platform_commission), 0) as commission
    FROM payments WHERE status = 'verified_paid'
  `).get() as { gross: number; commission: number };

  const users = db.prepare(`
    SELECT id, full_name, email, mobile, role, status, state, district, village, pin_code, preferred_language, is_catalog_provider, created_at
    FROM users ORDER BY created_at DESC LIMIT 200
  `).all();
  const sellers = db.prepare(`
    SELECT s.*, u.mobile, u.status as account_status,
           (SELECT COUNT(*) FROM shop_products p WHERE p.seller_id = s.id) as products_count
    FROM seller_profiles s
    JOIN users u ON u.id = s.user_id
    ORDER BY s.created_at DESC
  `).all();
  const documents = db.prepare(`
    SELECT d.*, u.full_name, u.role
    FROM documents d JOIN users u ON u.id = d.user_id
    ORDER BY d.created_at DESC
  `).all();
  const machines = db.prepare(`
    SELECT m.*, o.business_name, o.owner_name
    FROM machine_listings m JOIN machine_owners o ON o.id = m.owner_id
    ORDER BY m.created_at DESC
  `).all();
  const roleRequests = db.prepare(`
    SELECT r.*, u.full_name, u.email, u.mobile
    FROM role_switch_requests r JOIN users u ON u.id = r.user_id
    ORDER BY r.created_at DESC
  `).all();
  const complaints = db.prepare(`
    SELECT c.*, u.full_name as reporter_name
    FROM complaints c JOIN users u ON u.id = c.user_id
    ORDER BY c.created_at DESC
  `).all();
  const advertisements = db.prepare('SELECT * FROM advertisements ORDER BY created_at DESC').all();
  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all();
  const services = db.prepare(`
    SELECT s.*, c.name as category_name, c.group_name
    FROM services s
    LEFT JOIN categories c ON c.id = s.category_id
    ORDER BY s.created_at DESC
  `).all();
  const shopProducts = db.prepare('SELECT * FROM shop_products ORDER BY sort_order ASC, created_at DESC').all();
  const shopOrdersRaw = db.prepare(`
    SELECT o.*, u.full_name as customer_name, u.mobile as customer_mobile
    FROM shop_orders o JOIN users u ON u.id = o.customer_id
    ORDER BY o.created_at DESC LIMIT 150
  `).all() as Array<Record<string, SQLInputValue>>;
  const bookings = db.prepare(`
    SELECT b.*, cu.full_name as customer_name, pu.full_name as provider_name,
           p.id as payment_id, p.status as payment_status, p.method as payment_method, p.payment_channel,
           p.gateway_order_id, p.gateway_payment_id, p.transaction_id, p.refund_status, p.refund_id, p.receipt_number, p.upi_reference_id
    FROM bookings b
    JOIN users cu ON cu.id = b.customer_id
    JOIN users pu ON pu.id = b.provider_user_id
    LEFT JOIN payments p ON p.id = (
      SELECT p2.id FROM payments p2
      WHERE p2.booking_id = b.id
      ORDER BY CASE WHEN p2.status = 'verified_paid' THEN 0 WHEN p2.status = 'refunded' THEN 1 ELSE 2 END, p2.created_at DESC
      LIMIT 1
    )
    ORDER BY b.created_at DESC LIMIT 150
  `).all();

  res.json({
    analytics: {
      usersCount,
      workersCount,
      sellersCount,
      machinesCount,
      bookingsCount,
      productsCount,
      shopOrdersCount,
      ridesCount,
      grossRevenue: revenueRow.gross,
      commissionEarned: revenueRow.commission,
    },
    users,
    sellers,
    documents,
    machines,
    roleRequests,
    complaints,
    advertisements,
    categories,
    services,
    shopProducts,
    shopOrders: shopOrdersRaw.map(formatShopOrderRow),
    bookings,
  });
});

app.patch('/api/admin/users/:id/status', requireRole('admin'), (req: AuthedRequest, res) => {
  const actor = req.user!;
  const { status } = req.body as { status?: 'active' | 'suspended' };
  if (status !== 'active' && status !== 'suspended') {
    res.status(400).json({ error: 'Status must be active or suspended.' });
    return;
  }
  const target = db.prepare('SELECT id, full_name, role, is_super_admin FROM users WHERE id = ?').get(req.params.id) as
    | { id: string; full_name: string; role: string; is_super_admin: number }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.is_super_admin === 1) {
    res.status(403).json({ error: 'Super Admin owner account cannot be suspended.' });
    return;
  }
  if (target.role === 'admin' && actor.is_super_admin !== 1) {
    res.status(403).json({ error: 'Only the Super Admin owner can modify administrator account status.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(status, now, req.params.id);
  db.prepare('UPDATE staff_profiles SET is_active = ?, updated_at = ? WHERE user_id = ?').run(status === 'active' ? 1 : 0, now, req.params.id);
  if (status === 'suspended') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.params.id);
  }
  recordAuditLog({
    actorUserId: actor.id,
    actorRole: actor.role,
    actorLabel: actor.email || actor.full_name,
    action: status === 'suspended' ? 'admin_user_suspended' : 'admin_user_activated',
    targetType: 'user',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { targetName: target.full_name, targetRole: target.role },
  });
  res.json({ ok: true });
});

app.patch('/api/admin/users/:id/role', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const actor = req.user!;
  const { role } = (req.body || {}) as { role?: UserRole };
  const validRoles: UserRole[] = [
    'customer',
    'worker',
    'service_provider',
    'technician',
    'delivery_partner',
    'seller',
    'machine_owner',
    'support',
    'manager',
    'employee',
    'admin',
  ];
  if (!role || !validRoles.includes(role)) {
    res.status(400).json({ error: 'Invalid target role.' });
    return;
  }
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (Number(target.is_super_admin) === 1 && role !== 'admin') {
    res.status(403).json({ error: 'Super Admin owner role cannot be downgraded.' });
    return;
  }
  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(role, now, target.id);
    if (isWorkerLikeRole(role)) {
      db.prepare(`
        INSERT OR IGNORE INTO worker_profiles (id, user_id, full_name, bio, worker_category, skills_json, experience_years, service_area, radius_km, state, district, village, pin_code, lat, lng, hourly_rate, daily_rate, languages_json, is_available, verification_status, created_at, updated_at)
        VALUES (?, ?, ?, '', ?, ?, 2, ?, 25, ?, ?, ?, ?, ?, ?, 300, 1200, '["Hindi","English"]', 1, 'verified', ?, ?)
      `).run(
        newId('wp'),
        target.id,
        target.full_name,
        role === 'technician'
          ? 'Mobile & Appliance Technicians'
          : role === 'delivery_partner'
            ? 'Delivery Partners'
            : 'Independent Professionals',
        JSON.stringify(
          role === 'technician'
            ? ['Mobile Repair', 'Appliance Repair']
            : role === 'delivery_partner'
              ? ['Parcel Delivery', 'Ride Partner']
              : ['General Services']
        ),
        `${target.village || target.district || 'Local'} (25 km)`,
        target.state || '',
        target.district || '',
        target.village || '',
        target.pin_code || '',
        target.lat || null,
        target.lng || null,
        now,
        now
      );
    } else if (role === 'seller') {
      db.prepare(`
        INSERT OR IGNORE INTO seller_profiles (id, user_id, shop_name, owner_name, category, description, address, state, district, village, pin_code, lat, lng, verification_status, is_open, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'Kirana & Groceries', '', ?, ?, ?, ?, ?, ?, ?, 'verified', 1, ?, ?)
      `).run(
        newId('sel'),
        target.id,
        `${String(target.full_name).slice(0, 60)} Store`,
        target.full_name,
        target.address || '',
        target.state || '',
        target.district || '',
        target.village || '',
        target.pin_code || '',
        target.lat || null,
        target.lng || null,
        now,
        now
      );
    } else if (role === 'machine_owner') {
      db.prepare(`
        INSERT OR IGNORE INTO machine_owners (id, user_id, business_name, owner_name, state, district, village, pin_code, lat, lng, verification_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?)
      `).run(
        newId('mo'),
        target.id,
        `${String(target.full_name).slice(0, 60)} Machinery`,
        target.full_name,
        target.state || '',
        target.district || '',
        target.village || '',
        target.pin_code || '',
        target.lat || null,
        target.lng || null,
        now,
        now
      );
    } else if (role === 'manager' || role === 'employee' || role === 'support') {
      const existingStaff = db.prepare('SELECT id FROM staff_profiles WHERE user_id = ?').get(target.id);
      if (existingStaff) {
        db.prepare('UPDATE staff_profiles SET staff_role = ?, is_active = 1, updated_at = ? WHERE user_id = ?').run(role, now, target.id);
      } else {
        const prefix = role === 'manager' ? 'MGR' : role === 'support' ? 'SUP' : 'EMP';
        const defaultPerms =
          role === 'manager'
            ? [...MANAGER_OPERATIONAL_PERMISSIONS]
            : role === 'support'
              ? ['manage_support', 'manage_bookings', 'manage_delivery', 'manage_resale']
              : ['manage_bookings', 'view_analytics'];
        db.prepare(`
          INSERT INTO staff_profiles (id, user_id, staff_code, staff_role, manager_user_id, department, designation, bio, permissions_json, is_active, created_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, NULL, ?, ?, '', ?, 1, ?, ?, ?)
        `).run(
          newId('sp'),
          target.id,
          generateUniqueStaffCode(prefix),
          role,
          role === 'support' ? 'Customer Support' : 'Operations',
          role === 'manager' ? 'Operations Manager' : role === 'support' ? 'Support Specialist' : 'Operations Executive',
          JSON.stringify(defaultPerms),
          actor.id,
          now,
          now
        );
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  recordAuditLog({
    actorUserId: actor.id,
    actorRole: actor.role,
    actorLabel: actor.email || actor.full_name,
    action: 'super_admin_role_updated',
    targetType: 'user',
    targetId: String(target.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { fromRole: target.role, toRole: role },
  });
  const n = createNotification(
    String(target.id),
    'role_updated',
    'Account Role Updated',
    `Your BIR account role has been updated to ${role.replace(/_/g, ' ')}.`,
    'account',
    String(target.id)
  );
  emitToUser(String(target.id), 'notification', n);
  res.json({ ok: true, role });
});

app.get('/api/admin/monitoring', requireRole('admin', 'super_admin'), (_req, res) => {
  const mem = process.memoryUsage();
  const auditHealth = verifyAuditLogChain();
  const latestBackup = db
    .prepare('SELECT id, filename, size_bytes, trigger_type, status, created_at FROM security_backups ORDER BY created_at DESC LIMIT 1')
    .get();
  let dbSizeMb = 0;
  try {
    const stat = fs.statSync(getEnvPaths(getCurrentAppMode()).dbPath);
    dbSizeMb = Number((stat.size / (1024 * 1024)).toFixed(2));
  } catch {
    dbSizeMb = 0;
  }
  const tables = {
    users: (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_catalog_provider = 0').get() as { c: number }).c,
    bookings: (db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c,
    shop_orders: (db.prepare('SELECT COUNT(*) as c FROM shop_orders').get() as { c: number }).c,
    rides: (db.prepare('SELECT COUNT(*) as c FROM rides').get() as { c: number }).c,
    deliveries: (db.prepare('SELECT COUNT(*) as c FROM deliveries').get() as { c: number }).c,
    resale_listings: (db.prepare('SELECT COUNT(*) as c FROM resale_listings').get() as { c: number }).c,
    open_requests: (db.prepare('SELECT COUNT(*) as c FROM open_requests').get() as { c: number }).c,
    open_complaints: (db.prepare("SELECT COUNT(*) as c FROM complaints WHERE status IN ('open','investigating')").get() as { c: number }).c,
    pending_kyc: (db.prepare("SELECT COUNT(*) as c FROM documents WHERE status = 'pending'").get() as { c: number }).c,
  };
  const activeSessions = (db.prepare('SELECT COUNT(*) as c FROM sessions WHERE expires_at > ?').get(new Date().toISOString()) as { c: number }).c;
  const rzpState = getRazorpayState();
  const encInfo = getFieldEncryptionKeyInfo();
  res.json({
    status: 'healthy',
    startedAt: SERVER_STARTED_AT,
    uptimeSeconds: Math.round(process.uptime()),
    memoryMb: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
      heapTotal: Math.round(mem.heapTotal / (1024 * 1024)),
    },
    database: {
      sizeMb: dbSizeMb,
      tables,
      activeSessions,
    },
    auditIntegrity: auditHealth,
    lastBackup: latestBackup || null,
    integrations: {
      razorpayConfigured: Boolean(rzpState.config),
      razorpayLiveMode: rzpState.mode === 'live',
      mapsConfigured: Boolean(getConfiguredMapsKey()),
      smsOtpConfigured: Boolean(getConfiguredSmsOtpKey()),
      encryptionPersistent: encInfo.persistent,
      adminPasscodeConfigured: Boolean(getConfiguredAdminPasscode()),
    },
  });
});

app.patch('/api/admin/documents/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  const { status, adminNotes } = req.body as { status?: 'verified' | 'rejected'; adminNotes?: string };
  if (status !== 'verified' && status !== 'rejected') {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  const docRow = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
  if (!docRow) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE documents SET status = ?, admin_notes = ?, reviewed_by = ?, updated_at = ? WHERE id = ?').run(
    status,
    adminNotes || '',
    req.user!.id,
    now,
    req.params.id
  );
  if (status === 'verified') {
    db.prepare("UPDATE worker_profiles SET verification_status = 'verified', updated_at = ? WHERE user_id = ?").run(now, docRow.user_id);
    db.prepare("UPDATE seller_profiles SET verification_status = 'verified', updated_at = ? WHERE user_id = ?").run(now, docRow.user_id);
    db.prepare("UPDATE machine_owners SET verification_status = 'verified', updated_at = ? WHERE user_id = ?").run(now, docRow.user_id);
  }
  const n = createNotification(
    docRow.user_id,
    'doc_review',
    `Document ${status === 'verified' ? 'Verified' : 'Rejected'}`,
    adminNotes || `Your identity document review is ${status}.`,
    'account',
    req.params.id
  );
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: `admin_kyc_${status}`,
    targetType: 'document',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  emitToUser(docRow.user_id, 'notification', n);
  res.json({ ok: true });
});

app.patch('/api/admin/machines/:id/approval', requireRole('admin'), (req: AuthedRequest, res) => {
  const { approvalStatus } = req.body as { approvalStatus?: 'approved' | 'rejected' };
  if (approvalStatus !== 'approved' && approvalStatus !== 'rejected') {
    res.status(400).json({ error: 'Invalid approval status.' });
    return;
  }
  const mach = db.prepare('SELECT * FROM machine_listings WHERE id = ?').get(req.params.id) as { owner_user_id: string; machine_name: string } | undefined;
  if (!mach) {
    res.status(404).json({ error: 'Machine listing not found.' });
    return;
  }
  db.prepare('UPDATE machine_listings SET approval_status = ?, updated_at = ? WHERE id = ?').run(approvalStatus, new Date().toISOString(), req.params.id);
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: `admin_machine_${approvalStatus}`,
    targetType: 'machine',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { machineName: mach.machine_name },
  });
  const n = createNotification(
    mach.owner_user_id,
    'machine_approval',
    `Machine Listing ${approvalStatus}`,
    `${mach.machine_name} has been ${approvalStatus} by Admin.`,
    'owner_dashboard',
    req.params.id
  );
  emitToUser(mach.owner_user_id, 'notification', n);
  res.json({ ok: true });
});

app.patch('/api/admin/role-requests/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  const { status, adminNotes } = req.body as { status?: 'approved' | 'rejected'; adminNotes?: string };
  if (status !== 'approved' && status !== 'rejected') {
    res.status(400).json({ error: 'Status must be approved or rejected.' });
    return;
  }
  const rr = db.prepare('SELECT * FROM role_switch_requests WHERE id = ?').get(req.params.id) as
    | { id: string; user_id: string; requested_role: UserRole; details_json: string }
    | undefined;
  if (!rr) {
    res.status(404).json({ error: 'Role request not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE role_switch_requests SET status = ?, admin_notes = ?, updated_at = ? WHERE id = ?').run(
    status,
    adminNotes || '',
    now,
    rr.id
  );
  if (status === 'approved') {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(rr.user_id) as Record<string, SQLInputValue>;
    db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(rr.requested_role, now, rr.user_id);
    const details = safeJsonParse<Record<string, unknown>>(rr.details_json, {});
    if (isWorkerLikeRole(rr.requested_role)) {
      db.prepare(`
        INSERT OR IGNORE INTO worker_profiles (id, user_id, full_name, bio, worker_category, skills_json, experience_years, service_area, radius_km, state, district, village, pin_code, lat, lng, hourly_rate, daily_rate, languages_json, is_available, verification_status, vehicle_type, vehicle_number, payout_upi, emergency_ready, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 25, ?, ?, ?, ?, ?, ?, 300, 1200, '["Hindi","English"]', 1, 'verified', ?, ?, ?, ?, ?, ?)
      `).run(
        newId('wp'),
        rr.user_id,
        u.full_name,
        typeof details.bio === 'string' ? details.bio : '',
        typeof details.workerCategory === 'string' && details.workerCategory
          ? details.workerCategory
          : rr.requested_role === 'technician'
            ? 'Mobile & Appliance Technicians'
            : rr.requested_role === 'delivery_partner'
              ? 'Delivery Partners'
              : 'Independent Professionals',
        JSON.stringify(Array.isArray(details.skills) ? details.skills : ['General Services']),
        Number(details.experienceYears) || 2,
        `${u.village || u.district || 'Local'} (25 km)`,
        u.state || '',
        u.district || '',
        u.village || '',
        u.pin_code || '',
        u.lat || null,
        u.lng || null,
        typeof details.vehicleType === 'string' ? details.vehicleType.trim().slice(0, 40) : '',
        typeof details.vehicleNumber === 'string' ? details.vehicleNumber.trim().toUpperCase().slice(0, 24) : '',
        typeof details.payoutUpi === 'string' ? details.payoutUpi.trim().slice(0, 80) : '',
        details.emergencyReady ? 1 : 0,
        now,
        now
      );
    } else if (rr.requested_role === 'seller') {
      db.prepare(`
        INSERT OR IGNORE INTO seller_profiles (id, user_id, shop_name, owner_name, category, description, address, state, district, village, pin_code, lat, lng, verification_status, is_open, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', 1, ?, ?)
      `).run(
        newId('slr'),
        rr.user_id,
        typeof details.shopName === 'string' && details.shopName ? details.shopName : `${u.full_name} Store`,
        u.full_name,
        typeof details.category === 'string' && details.category ? details.category : 'Kirana & Groceries',
        typeof details.description === 'string' ? details.description : '',
        u.address || '',
        u.state || '',
        u.district || '',
        u.village || '',
        u.pin_code || '',
        u.lat || null,
        u.lng || null,
        now,
        now
      );
    } else {
      db.prepare(`
        INSERT OR IGNORE INTO machine_owners (id, user_id, business_name, owner_name, state, district, village, pin_code, lat, lng, verification_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?)
      `).run(
        newId('mo'),
        rr.user_id,
        typeof details.businessName === 'string' && details.businessName ? details.businessName : `${u.full_name} Machinery`,
        u.full_name,
        u.state || '',
        u.district || '',
        u.village || '',
        u.pin_code || '',
        u.lat || null,
        u.lng || null,
        now,
        now
      );
    }
  }
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: `admin_role_request_${status}`,
    targetType: 'role_switch_request',
    targetId: rr.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { targetUserId: rr.user_id, requestedRole: rr.requested_role },
  });
  const n = createNotification(
    rr.user_id,
    'role_request',
    `Role Switch Request ${status === 'approved' ? 'Approved' : 'Rejected'}`,
    status === 'approved' ? `Your account has been upgraded to ${rr.requested_role.replace('_', ' ')}.` : adminNotes || 'Your request was declined.',
    'account',
    rr.id
  );
  emitToUser(rr.user_id, 'notification', n);
  res.json({ ok: true });
});

app.post('/api/admin/categories', requireRole('admin'), (req: AuthedRequest, res) => {
  const { groupName, name, description, iconName, minPrice, maxPrice, unitLabel } = req.body as Record<string, unknown>;
  if (typeof groupName !== 'string' || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Group and category name are required.' });
    return;
  }
  const id = newId('cat');
  const slug = `${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.slice(-4)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO categories (id, group_name, name, slug, description, icon_name, sort_order, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 99, 1, ?)
  `).run(id, groupName.trim(), name.trim(), slug, typeof description === 'string' ? description.trim() : '', typeof iconName === 'string' ? iconName : 'Wrench', now);

  db.prepare(`
    INSERT INTO services (id, category_id, name, description, unit_label, base_price_min, base_price_max, is_popular, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?)
  `).run(newId('svc'), id, name.trim(), typeof description === 'string' ? description.trim() : '', typeof unitLabel === 'string' ? unitLabel : 'per visit', Number(minPrice) || 350, Number(maxPrice) || 1200, now);

  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_category_created',
    targetType: 'category',
    targetId: id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { name: name.trim(), groupName: groupName.trim() },
  });
  res.status(201).json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(id) });
});

app.put('/api/admin/categories/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  const { name, groupName, description, isActive } = req.body as Record<string, unknown>;
  db.prepare(`
    UPDATE categories
    SET name = COALESCE(?, name),
        group_name = COALESCE(?, group_name),
        description = COALESCE(?, description),
        is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(
    typeof name === 'string' && name.trim() ? name.trim() : null,
    typeof groupName === 'string' && groupName.trim() ? groupName.trim() : null,
    typeof description === 'string' ? description.trim() : null,
    typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
    req.params.id
  );
  res.json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id) });
});

app.delete('/api/admin/categories/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_category_deleted',
    targetType: 'category',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.post('/api/admin/services', requireRole('admin'), (req: AuthedRequest, res) => {
  const { categoryId, name, description, unitLabel, basePriceMin, basePriceMax, estimatedDuration, isPopular } =
    (req.body || {}) as Record<string, unknown>;
  if (typeof categoryId !== 'string' || !categoryId.trim() || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Category ID and service name are required.' });
    return;
  }
  const cat = db.prepare('SELECT id, image_url FROM categories WHERE id = ?').get(categoryId.trim()) as
    | { id: string; image_url: string }
    | undefined;
  if (!cat) {
    res.status(404).json({ error: 'Selected category not found.' });
    return;
  }
  const id = newId('svc');
  const now = new Date().toISOString();
  const minP = Math.max(50, Number(basePriceMin) || 299);
  const maxP = Math.max(minP, Number(basePriceMax) || minP * 3);
  db.prepare(`
    INSERT INTO services (id, category_id, name, description, unit_label, base_price_min, base_price_max, estimated_duration, image_url, is_popular, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    cat.id,
    name.trim().slice(0, 100),
    typeof description === 'string' ? description.trim().slice(0, 400) : '',
    typeof unitLabel === 'string' && unitLabel.trim() ? unitLabel.trim().slice(0, 40) : 'per visit',
    minP,
    maxP,
    typeof estimatedDuration === 'string' && estimatedDuration.trim() ? estimatedDuration.trim().slice(0, 40) : '1–3 hours',
    cat.image_url || '',
    isPopular ? 1 : 0,
    now
  );
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_service_created',
    targetType: 'service',
    targetId: id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { name: name.trim(), categoryId: cat.id },
  });
  res.status(201).json({ service: db.prepare('SELECT * FROM services WHERE id = ?').get(id) });
});

app.put('/api/admin/services/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  const { name, description, unitLabel, basePriceMin, basePriceMax, isActive, isPopular } =
    (req.body || {}) as Record<string, unknown>;
  db.prepare(`
    UPDATE services
    SET name = COALESCE(?, name),
        description = COALESCE(?, description),
        unit_label = COALESCE(?, unit_label),
        base_price_min = COALESCE(?, base_price_min),
        base_price_max = COALESCE(?, base_price_max),
        is_active = COALESCE(?, is_active),
        is_popular = COALESCE(?, is_popular)
    WHERE id = ?
  `).run(
    typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : null,
    typeof description === 'string' ? description.trim().slice(0, 400) : null,
    typeof unitLabel === 'string' && unitLabel.trim() ? unitLabel.trim().slice(0, 40) : null,
    typeof basePriceMin === 'number' && Number.isFinite(basePriceMin) ? Math.max(50, basePriceMin) : null,
    typeof basePriceMax === 'number' && Number.isFinite(basePriceMax) ? Math.max(50, basePriceMax) : null,
    typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
    typeof isPopular === 'boolean' ? (isPopular ? 1 : 0) : null,
    req.params.id
  );
  res.json({ service: db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id) });
});

app.delete('/api/admin/services/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM services WHERE id = ?').run(req.params.id);
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_service_deleted',
    targetType: 'service',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.patch('/api/admin/sellers/:id/verification', requireRole('admin'), (req: AuthedRequest, res) => {
  const { verificationStatus } = (req.body || {}) as { verificationStatus?: 'verified' | 'rejected' | 'pending' };
  if (verificationStatus !== 'verified' && verificationStatus !== 'rejected' && verificationStatus !== 'pending') {
    res.status(400).json({ error: 'Invalid verification status.' });
    return;
  }
  const seller = db.prepare('SELECT * FROM seller_profiles WHERE id = ?').get(req.params.id) as
    | { id: string; user_id: string; shop_name: string }
    | undefined;
  if (!seller) {
    res.status(404).json({ error: 'Seller shop not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE seller_profiles SET verification_status = ?, updated_at = ? WHERE id = ?').run(
    verificationStatus,
    now,
    seller.id
  );
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: `admin_seller_${verificationStatus}`,
    targetType: 'seller_profile',
    targetId: seller.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { shopName: seller.shop_name },
  });
  const n = createNotification(
    seller.user_id,
    'seller_verification',
    `Shop Verification ${verificationStatus === 'verified' ? 'Approved' : verificationStatus}`,
    `${seller.shop_name} KYC verification status is now ${verificationStatus}.`,
    'seller_dashboard',
    seller.id
  );
  emitToUser(seller.user_id, 'notification', n);
  res.json({ seller: db.prepare('SELECT * FROM seller_profiles WHERE id = ?').get(seller.id) });
});

app.patch('/api/admin/complaints/:id', requireRole('admin'), async (req: AuthedRequest, res) => {
  const actor = req.user!;
  const { status, adminResolution, refundApproved } = req.body as {
    status?: string;
    adminResolution?: string;
    refundApproved?: boolean;
  };
  const cmp = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!cmp) {
    res.status(404).json({ error: 'Complaint not found.' });
    return;
  }

  let refundOutcomeStatus: RefundTargetStatus | null = null;
  if (refundApproved) {
    if (!cmp.booking_id) {
      res.status(400).json({ error: 'Cannot approve a refund because this complaint is not linked to a booking.' });
      return;
    }
    const paidRow = db
      .prepare("SELECT * FROM payments WHERE booking_id = ? AND status = 'verified_paid' ORDER BY created_at DESC LIMIT 1")
      .get(cmp.booking_id as string) as Record<string, SQLInputValue> | undefined;
    if (!paidRow) {
      res.status(400).json({ error: 'No verified paid transaction exists for this complaint booking.' });
      return;
    }
    if (paidRow.refund_status === 'refunded' || paidRow.refund_status === 'refund_processing') {
      res.status(400).json({ error: `Refund is already in "${String(paidRow.refund_status)}" state.` });
      return;
    }

    const reason =
      typeof adminResolution === 'string' && adminResolution.trim()
        ? adminResolution.trim().slice(0, 300)
        : 'Approved via dispute resolution';
    const refundRes = await dispatchPaymentRefund({
      payment: paidRow,
      refundStatus: 'refunded',
      requestedAmt: Number(paidRow.amount),
      notes: reason,
      actor,
      req,
      processViaRazorpay: Boolean(paidRow.gateway_payment_id),
    });
    if (!refundRes.ok) {
      res.status(refundRes.statusCode).json({ error: refundRes.error });
      return;
    }
    refundOutcomeStatus = refundRes.finalRefundStatus;
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE complaints
    SET status = COALESCE(?, status),
        admin_resolution = COALESCE(?, admin_resolution),
        refund_approved = COALESCE(?, refund_approved),
        updated_at = ?
    WHERE id = ?
  `).run(status || null, adminResolution || null, typeof refundApproved === 'boolean' ? (refundApproved ? 1 : 0) : null, now, cmp.id);

  recordAuditLog({
    actorUserId: actor.id,
    actorRole: actor.role,
    actorLabel: actor.email || actor.full_name,
    action: refundApproved ? 'admin_refund_approved' : 'admin_complaint_updated',
    targetType: 'complaint',
    targetId: String(cmp.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { status, refundApproved: Boolean(refundApproved), refundOutcomeStatus },
  });
  const n = createNotification(
    cmp.user_id as string,
    'complaint_update',
    `Complaint Update: ${cmp.subject}`,
    adminResolution || `Status updated to ${status || 'resolved'}.`,
    'support',
    cmp.id as string
  );
  emitToUser(cmp.user_id as string, 'notification', n);
  res.json({ ok: true, refundStatus: refundOutcomeStatus });
});

app.post('/api/admin/advertisements', requireRole('admin'), (req: AuthedRequest, res) => {
  const { title, subtitle, offerCode, discountText, targetGroup } = req.body as Record<string, string>;
  if (!title?.trim() || !offerCode?.trim()) {
    res.status(400).json({ error: 'Offer title and code are required.' });
    return;
  }
  const id = newId('ad');
  db.prepare(`
    INSERT INTO advertisements (id, title, subtitle, offer_code, discount_text, target_group, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(id, title.trim(), subtitle?.trim() || '', offerCode.trim().toUpperCase(), discountText?.trim() || 'Special Offer', targetGroup || 'all', new Date().toISOString());
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_offer_created',
    targetType: 'advertisement',
    targetId: id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.status(201).json({ advertisement: db.prepare('SELECT * FROM advertisements WHERE id = ?').get(id) });
});

app.delete('/api/admin/advertisements/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM advertisements WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.put('/api/admin/settings', requireRole('admin'), (req: AuthedRequest, res) => {
  const { commissionRatePct, upiMerchantVpa, supportPhone, supportEmail, referralDiscountAmount } = req.body as Record<string, unknown>;
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  if (commissionRatePct !== undefined) upsert.run('commission_rate_pct', String(Math.max(0, Math.min(35, Number(commissionRatePct) || 10))), now);
  if (referralDiscountAmount !== undefined) upsert.run('referral_discount_amount', String(Math.max(10, Math.min(2000, Math.round(Number(referralDiscountAmount) || 100)))), now);
  if (typeof upiMerchantVpa === 'string' && upiMerchantVpa.trim()) upsert.run('upi_merchant_vpa', upiMerchantVpa.trim(), now);
  if (typeof supportPhone === 'string' && supportPhone.trim()) upsert.run('support_phone', supportPhone.trim(), now);
  if (typeof supportEmail === 'string' && supportEmail.trim()) upsert.run('support_email', supportEmail.trim(), now);
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_settings_updated',
    targetType: 'platform_settings',
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.post('/api/admin/broadcast', requireRole('admin'), (req: AuthedRequest, res) => {
  const { title, body } = req.body as { title?: string; body?: string };
  if (!title?.trim() || !body?.trim()) {
    res.status(400).json({ error: 'Title and message body are required.' });
    return;
  }
  const allUsers = db.prepare('SELECT id FROM users WHERE is_catalog_provider = 0').all() as Array<{ id: string }>;
  for (const u of allUsers) {
    createNotification(u.id, 'announcement', title.trim(), body.trim(), 'home', '');
  }
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_broadcast_sent',
    targetType: 'broadcast',
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { recipients: allUsers.length, title: title.trim() },
  });
  broadcastEvent('announcement', { title: title.trim(), body: body.trim() });
  res.json({ sentCount: allUsers.length });
});

// ==================== EMPLOYEE & MANAGER MANAGEMENT (RBAC) ====================
interface RawStaffRow {
  sp_id: string;
  user_id: string;
  staff_code: string;
  staff_role: 'manager' | 'employee' | 'support';
  manager_user_id: string | null;
  department: string;
  designation: string;
  bio: string;
  permissions_json: string;
  is_active: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  full_name: string;
  email: string | null;
  mobile: string | null;
  status: 'active' | 'suspended';
  state: string;
  district: string;
  address: string;
  avatar_url: string;
  manager_name?: string | null;
  manager_code?: string | null;
  assigned_count?: number;
}

function sanitizePermissionsInput(raw: unknown, actorRole = 'admin'): StaffPermissionKey[] {
  if (!Array.isArray(raw)) return [];
  const allowedPool =
    actorRole === 'manager'
      ? MANAGER_OPERATIONAL_PERMISSIONS
      : STAFF_PERMISSION_KEYS.filter((k) => k !== 'manage_security');
  const validSet = new Set<string>(allowedPool);
  return Array.from(new Set(raw.filter((x): x is StaffPermissionKey => typeof x === 'string' && validSet.has(x))));
}

function formatStaffRow(row: RawStaffRow) {
  return {
    id: row.sp_id,
    userId: row.user_id,
    staffCode: row.staff_code,
    staffRole: row.staff_role,
    managerUserId: row.manager_user_id,
    managerName: row.manager_name || null,
    managerCode: row.manager_code || null,
    assignedCount: Number(row.assigned_count || 0),
    department: row.department,
    designation: row.designation,
    bio: row.bio,
    permissions: safeJsonParse<string[]>(row.permissions_json, []).filter((p): p is StaffPermissionKey =>
      (STAFF_PERMISSION_KEYS as readonly string[]).includes(p)
    ),
    isActive: row.is_active === 1 && row.status === 'active',
    status: row.is_active === 1 && row.status === 'active' ? ('active' as const) : ('inactive' as const),
    fullName: row.full_name,
    email: row.email || '',
    phone: row.mobile || '',
    state: row.state || '',
    district: row.district || '',
    address: row.address || '',
    avatarUrl: row.avatar_url || '',
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const STAFF_SELECT_SQL = `
  SELECT
    sp.id as sp_id, sp.user_id, sp.staff_code, sp.staff_role, sp.manager_user_id,
    sp.department, sp.designation, sp.bio, sp.permissions_json, sp.is_active,
    sp.created_by, sp.created_at, sp.updated_at,
    u.full_name, u.email, u.mobile, u.status, u.state, u.district, u.address, u.avatar_url,
    mu.full_name as manager_name, msp.staff_code as manager_code,
    (SELECT COUNT(*) FROM staff_profiles esp WHERE esp.manager_user_id = sp.user_id AND esp.staff_role = 'employee') as assigned_count
  FROM staff_profiles sp
  JOIN users u ON u.id = sp.user_id
  LEFT JOIN users mu ON mu.id = sp.manager_user_id
  LEFT JOIN staff_profiles msp ON msp.user_id = sp.manager_user_id
`;

app.get('/api/staff/next-code', requireRole('admin'), (req, res) => {
  const roleParam = req.query.role === 'manager' ? 'MGR' : req.query.role === 'support' ? 'SUP' : 'EMP';
  res.json({ code: generateUniqueStaffCode(roleParam) });
});

app.get('/api/staff/me', requireRole('admin', 'manager', 'employee', 'support'), (req: AuthedRequest, res) => {
  const user = req.user!;
  if (isAdminUser(user)) {
    res.json({
      role: user.role,
      staff: null,
      manager: null,
      assignedEmployees: [],
      permissions: isSuperAdminUser(user)
        ? [...STAFF_PERMISSION_KEYS]
        : STAFF_PERMISSION_KEYS.filter((k) => k !== 'manage_security'),
    });
    return;
  }

  const selfRow = db.prepare(`${STAFF_SELECT_SQL} WHERE sp.user_id = ?`).get(user.id) as unknown as RawStaffRow | undefined;
  if (!selfRow) {
    res.status(404).json({ error: 'Staff profile not found.' });
    return;
  }

  const formattedSelf = formatStaffRow(selfRow);
  let managerInfo: ReturnType<typeof formatStaffRow> | null = null;
  if (formattedSelf.managerUserId) {
    const mgrRow = db.prepare(`${STAFF_SELECT_SQL} WHERE sp.user_id = ?`).get(formattedSelf.managerUserId) as unknown as RawStaffRow | undefined;
    if (mgrRow) managerInfo = formatStaffRow(mgrRow);
  }

  const assignedRows =
    formattedSelf.staffRole === 'manager'
      ? (db.prepare(`${STAFF_SELECT_SQL} WHERE sp.manager_user_id = ? AND sp.staff_role = 'employee' ORDER BY sp.created_at DESC`).all(user.id) as unknown as RawStaffRow[])
      : [];

  res.json({
    role: user.role,
    staff: formattedSelf,
    manager: managerInfo,
    assignedEmployees: assignedRows.map(formatStaffRow),
    permissions: formattedSelf.permissions,
  });
});

app.get('/api/staff/summary', requireRole('admin', 'manager', 'employee', 'support'), (req: AuthedRequest, res) => {
  const user = req.user!;
  if (isAdminUser(user)) {
    const totalEmployees = (db.prepare("SELECT COUNT(*) as c FROM staff_profiles WHERE staff_role = 'employee'").get() as { c: number }).c;
    const totalManagers = (db.prepare("SELECT COUNT(*) as c FROM staff_profiles WHERE staff_role = 'manager'").get() as { c: number }).c;
    const activeMembers = (
      db
        .prepare("SELECT COUNT(*) as c FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.is_active = 1 AND u.status = 'active'")
        .get() as { c: number }
    ).c;
    const inactiveMembers = (
      db
        .prepare("SELECT COUNT(*) as c FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.is_active = 0 OR u.status != 'active'")
        .get() as { c: number }
    ).c;
    const unassignedEmployees = (
      db.prepare("SELECT COUNT(*) as c FROM staff_profiles WHERE staff_role = 'employee' AND (manager_user_id IS NULL OR manager_user_id = '')").get() as { c: number }
    ).c;
    res.json({
      totalEmployees,
      totalManagers,
      activeMembers,
      inactiveMembers,
      unassignedEmployees,
      totalMembers: totalEmployees + totalManagers,
    });
    return;
  }

  if (user.role === 'manager') {
    const totalEmployees = (
      db.prepare("SELECT COUNT(*) as c FROM staff_profiles WHERE staff_role = 'employee' AND manager_user_id = ?").get(user.id) as { c: number }
    ).c;
    const activeMembers = (
      db
        .prepare("SELECT COUNT(*) as c FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.staff_role = 'employee' AND sp.manager_user_id = ? AND sp.is_active = 1 AND u.status = 'active'")
        .get(user.id) as { c: number }
    ).c;
    res.json({
      totalEmployees,
      totalManagers: 1,
      activeMembers,
      inactiveMembers: Math.max(0, totalEmployees - activeMembers),
      unassignedEmployees: 0,
      totalMembers: totalEmployees,
    });
    return;
  }

  res.json({
    totalEmployees: 1,
    totalManagers: 0,
    activeMembers: 1,
    inactiveMembers: 0,
    unassignedEmployees: 0,
    totalMembers: 1,
  });
});

app.get('/api/staff/members', requireRole('admin', 'manager'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const staffRoleFilter = typeof req.query.staffRole === 'string' ? req.query.staffRole : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const managerFilter = typeof req.query.managerId === 'string' ? req.query.managerId.trim() : '';

  const whereClauses: string[] = [];
  const params: SQLInputValue[] = [];

  if (user.role === 'manager') {
    whereClauses.push("sp.staff_role = 'employee'");
    whereClauses.push('sp.manager_user_id = ?');
    params.push(user.id);
  } else {
    if (staffRoleFilter === 'manager' || staffRoleFilter === 'employee' || staffRoleFilter === 'support') {
      whereClauses.push('sp.staff_role = ?');
      params.push(staffRoleFilter);
    }
    if (managerFilter === 'unassigned') {
      whereClauses.push("sp.staff_role = 'employee' AND (sp.manager_user_id IS NULL OR sp.manager_user_id = '')");
    } else if (managerFilter) {
      whereClauses.push('sp.manager_user_id = ?');
      params.push(managerFilter);
    }
  }

  if (statusFilter === 'active') {
    whereClauses.push("sp.is_active = 1 AND u.status = 'active'");
  } else if (statusFilter === 'inactive') {
    whereClauses.push("(sp.is_active = 0 OR u.status != 'active')");
  }

  if (q) {
    whereClauses.push(
      '(lower(u.full_name) LIKE ? OR lower(COALESCE(u.email, "")) LIKE ? OR COALESCE(u.mobile, "") LIKE ? OR lower(sp.staff_code) LIKE ? OR lower(sp.department) LIKE ? OR lower(sp.designation) LIKE ?)'
    );
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const rows = db.prepare(`${STAFF_SELECT_SQL} ${whereSql} ORDER BY sp.staff_role DESC, sp.created_at DESC`).all(...params) as unknown as RawStaffRow[];
  res.json({ members: rows.map(formatStaffRow) });
});

app.get('/api/staff/members/:id', requireRole('admin', 'manager', 'employee', 'support'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const targetId = req.params.id;
  const row = db
    .prepare(`${STAFF_SELECT_SQL} WHERE sp.id = ? OR sp.user_id = ?`)
    .get(targetId, targetId) as unknown as RawStaffRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Staff member not found.' });
    return;
  }

  if (user.role === 'manager' && row.user_id !== user.id && row.manager_user_id !== user.id) {
    res.status(403).json({ error: 'Managers can only view details of their assigned employees.' });
    return;
  }
  if ((user.role === 'employee' || user.role === 'support') && row.user_id !== user.id) {
    res.status(403).json({ error: 'Staff can only view their own profile.' });
    return;
  }

  const assignedEmployees =
    row.staff_role === 'manager'
      ? (
          db
            .prepare(`${STAFF_SELECT_SQL} WHERE sp.manager_user_id = ? AND sp.staff_role = 'employee' ORDER BY u.full_name ASC`)
            .all(row.user_id) as unknown as RawStaffRow[]
        ).map(formatStaffRow)
      : [];

  res.json({ member: formatStaffRow(row), assignedEmployees });
});

app.post('/api/staff/members', requireRole('admin'), (req: AuthedRequest, res) => {
  const adminUser = req.user!;
  const {
    staffRole,
    staffCode,
    fullName,
    email,
    phone,
    password,
    department,
    designation,
    bio,
    managerUserId,
    permissions,
    state,
    district,
    address,
    isActive,
  } = req.body as Record<string, unknown>;

  const targetStaffRole =
    staffRole === 'manager' ? 'manager' : staffRole === 'support' ? 'support' : staffRole === 'employee' ? 'employee' : null;
  if (!targetStaffRole) {
    res.status(400).json({ error: 'Staff role must be "employee", "support", or "manager".' });
    return;
  }

  if (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 100) {
    res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
    return;
  }

  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'A valid email address is required.' });
    return;
  }

  const cleanPhoneRaw = typeof phone === 'string' ? phone.trim().replace(/[\s()-]+/g, '') : '';
  const cleanPhone = normalizeIndianMobile(cleanPhoneRaw) || (/^\+?\d{10,15}$/.test(cleanPhoneRaw) ? cleanPhoneRaw : '');
  if (!cleanPhone) {
    res.status(400).json({ error: 'A valid 10-digit Indian mobile number is required for Mobile OTP sign-in.' });
    return;
  }

  if (password !== undefined && password !== '' && (typeof password !== 'string' || !STRONG_PASSWORD_REGEX.test(password))) {
    res.status(400).json({ error: 'Optional password must be 8–128 characters and include both letters and numbers.' });
    return;
  }

  const prefix = targetStaffRole === 'manager' ? 'MGR' : targetStaffRole === 'support' ? 'SUP' : 'EMP';
  const rawCode = typeof staffCode === 'string' && staffCode.trim() ? staffCode.trim().toUpperCase() : generateUniqueStaffCode(prefix);
  if (!/^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(rawCode)) {
    res.status(400).json({ error: `${prefix} ID must be 3–24 characters using letters, numbers, hyphens, or underscores.` });
    return;
  }

  let cleanManagerUserId: string | null = null;
  if ((targetStaffRole === 'employee' || targetStaffRole === 'support') && typeof managerUserId === 'string' && managerUserId.trim()) {
    const mgr = db
      .prepare("SELECT sp.user_id FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE sp.user_id = ? AND sp.staff_role = 'manager'")
      .get(managerUserId.trim()) as { user_id: string } | undefined;
    if (!mgr) {
      res.status(400).json({ error: 'Selected manager does not exist.' });
      return;
    }
    cleanManagerUserId = mgr.user_id;
  }

  const duplicateEmail = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(cleanEmail);
  if (duplicateEmail) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }
  const duplicatePhone = db.prepare('SELECT id FROM users WHERE mobile IN (?, ?)').get(cleanPhone, `+91${cleanPhone}`);
  if (duplicatePhone) {
    res.status(409).json({ error: 'An account with this phone number already exists.' });
    return;
  }
  const duplicateCode = db.prepare('SELECT id FROM staff_profiles WHERE UPPER(staff_code) = ?').get(rawCode);
  if (duplicateCode) {
    res.status(409).json({ error: `Staff ID "${rawCode}" is already assigned. Please choose another ID.` });
    return;
  }

  const cleanPerms =
    targetStaffRole === 'manager'
      ? [...MANAGER_OPERATIONAL_PERMISSIONS]
      : targetStaffRole === 'support' && (!Array.isArray(permissions) || permissions.length === 0)
        ? (['manage_support', 'manage_bookings', 'manage_delivery', 'manage_resale'] as StaffPermissionKey[])
        : sanitizePermissionsInput(permissions, adminUser.role);
  const activeFlag = isActive === false ? 0 : 1;
  const userStatus = activeFlag === 1 ? 'active' : 'suspended';
  const userId = newId(targetStaffRole === 'manager' ? 'mgr' : targetStaffRole === 'support' ? 'sup' : 'emp');
  const staffId = newId('sp');
  const now = new Date().toISOString();
  const pwdHash = typeof password === 'string' && password ? hashPassword(password) : null;
  const referralCode = generateUniqueReferralCode();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      INSERT INTO users (
        id, full_name, email, mobile, password_hash, role, status, avatar_url, preferred_language,
        state, district, village, pin_code, address, email_verified, mobile_verified, is_catalog_provider,
        referral_code, password_updated_at, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, '', 'en', ?, ?, '', '', ?, 1, 1, 0, ?, ?, ?, ?)
    `).run(
      userId,
      fullName.trim(),
      cleanEmail,
      cleanPhone,
      pwdHash,
      targetStaffRole,
      userStatus,
      typeof state === 'string' ? state.trim().slice(0, 60) : '',
      typeof district === 'string' ? district.trim().slice(0, 60) : '',
      typeof address === 'string' ? address.trim().slice(0, 240) : '',
      referralCode,
      now,
      now,
      now
    );

    db.prepare(`
      INSERT INTO staff_profiles (
        id, user_id, staff_code, staff_role, manager_user_id, department, designation, bio,
        permissions_json, is_active, created_by, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      staffId,
      userId,
      rawCode,
      targetStaffRole,
      cleanManagerUserId,
      typeof department === 'string' && department.trim() ? department.trim().slice(0, 80) : 'Operations',
      typeof designation === 'string' ? designation.trim().slice(0, 80) : targetStaffRole === 'manager' ? 'Operations Manager' : 'Operations Executive',
      typeof bio === 'string' ? bio.trim().slice(0, 600) : '',
      JSON.stringify(cleanPerms),
      activeFlag,
      adminUser.id,
      now,
      now
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = db.prepare(`${STAFF_SELECT_SQL} WHERE sp.id = ?`).get(staffId) as unknown as RawStaffRow;
  recordAuditLog({
    actorUserId: adminUser.id,
    actorRole: adminUser.role,
    actorLabel: adminUser.email || adminUser.full_name,
    action: 'staff_member_created',
    targetType: 'staff',
    targetId: userId,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { staffRole: targetStaffRole, staffCode: rawCode },
  });
  res.status(201).json({ member: formatStaffRow(created) });
});

app.patch('/api/staff/members/:id', requireRole('admin', 'manager'), (req: AuthedRequest, res) => {
  const actor = req.user!;
  const targetId = req.params.id;
  const existing = db.prepare(`${STAFF_SELECT_SQL} WHERE sp.id = ? OR sp.user_id = ?`).get(targetId, targetId) as unknown as RawStaffRow | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Staff member not found.' });
    return;
  }

  if (actor.role === 'manager') {
    if (existing.staff_role !== 'employee' || existing.manager_user_id !== actor.id) {
      res.status(403).json({ error: 'Managers can only edit and manage employees assigned to them.' });
      return;
    }
  }

  const {
    fullName,
    email,
    phone,
    staffCode,
    department,
    designation,
    bio,
    managerUserId,
    permissions,
    state,
    district,
    address,
    isActive,
    password,
  } = req.body as Record<string, unknown>;

  let nextName = existing.full_name;
  if (fullName !== undefined) {
    if (typeof fullName !== 'string' || fullName.trim().length < 2 || fullName.trim().length > 100) {
      res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      return;
    }
    nextName = fullName.trim();
  }

  let nextEmail = existing.email || '';
  if (email !== undefined) {
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    const dupEmail = db.prepare('SELECT id FROM users WHERE lower(email) = ? AND id != ?').get(cleanEmail, existing.user_id);
    if (dupEmail) {
      res.status(409).json({ error: 'Another account already uses this email address.' });
      return;
    }
    nextEmail = cleanEmail;
  }

  let nextPhone = existing.mobile || '';
  if (phone !== undefined) {
    const cleanPhoneRaw = typeof phone === 'string' ? phone.trim().replace(/[\s()-]+/g, '') : '';
    const cleanPhone = normalizeIndianMobile(cleanPhoneRaw) || (/^\+?\d{10,15}$/.test(cleanPhoneRaw) ? cleanPhoneRaw : '');
    if (!cleanPhone) {
      res.status(400).json({ error: 'A valid 10-digit Indian mobile number is required.' });
      return;
    }
    const dupPhone = db.prepare('SELECT id FROM users WHERE mobile IN (?, ?) AND id != ?').get(cleanPhone, `+91${cleanPhone}`, existing.user_id);
    if (dupPhone) {
      res.status(409).json({ error: 'Another account already uses this phone number.' });
      return;
    }
    nextPhone = cleanPhone;
  }

  let nextCode = existing.staff_code;
  if (staffCode !== undefined) {
    if (!isAdminUser(actor)) {
      res.status(403).json({ error: 'Only Super Admin can change Staff IDs.' });
      return;
    }
    const cleanCode = typeof staffCode === 'string' ? staffCode.trim().toUpperCase() : '';
    if (!/^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(cleanCode)) {
      res.status(400).json({ error: 'Staff ID must be 3–24 characters using letters, numbers, hyphens, or underscores.' });
      return;
    }
    const dupCode = db.prepare('SELECT id FROM staff_profiles WHERE UPPER(staff_code) = ? AND id != ?').get(cleanCode, existing.sp_id);
    if (dupCode) {
      res.status(409).json({ error: `Staff ID "${cleanCode}" is already assigned.` });
      return;
    }
    nextCode = cleanCode;
  }

  let nextManagerUserId = existing.manager_user_id;
  if (managerUserId !== undefined) {
    if (!isAdminUser(actor)) {
      res.status(403).json({ error: 'Only Super Admin can reassign employees to another manager.' });
      return;
    }
    if (existing.staff_role === 'employee') {
      if (typeof managerUserId === 'string' && managerUserId.trim()) {
        const mgr = db
          .prepare("SELECT user_id FROM staff_profiles WHERE user_id = ? AND staff_role = 'manager'")
          .get(managerUserId.trim()) as { user_id: string } | undefined;
        if (!mgr) {
          res.status(400).json({ error: 'Selected manager does not exist.' });
          return;
        }
        nextManagerUserId = mgr.user_id;
      } else {
        nextManagerUserId = null;
      }
    }
  }

  let nextPasswordHash: string | null = null;
  if (password !== undefined && password !== '') {
    if (!isAdminUser(actor)) {
      res.status(403).json({ error: 'Only Super Admin can reset staff passwords.' });
      return;
    }
    if (typeof password !== 'string' || !STRONG_PASSWORD_REGEX.test(password)) {
      res.status(400).json({ error: 'New password must be 8–128 characters and include both letters and numbers.' });
      return;
    }
    nextPasswordHash = hashPassword(password);
  }

  const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : existing.is_active;
  const nextUserStatus = nextActive === 1 ? 'active' : 'suspended';
  const nextDept = typeof department === 'string' && department.trim() ? department.trim().slice(0, 80) : existing.department;
  const nextDesig = typeof designation === 'string' ? designation.trim().slice(0, 80) : existing.designation;
  const nextBio = typeof bio === 'string' ? bio.trim().slice(0, 600) : existing.bio;
  const nextState = typeof state === 'string' ? state.trim().slice(0, 60) : existing.state;
  const nextDistrict = typeof district === 'string' ? district.trim().slice(0, 60) : existing.district;
  const nextAddress = typeof address === 'string' ? address.trim().slice(0, 240) : existing.address;
  const nextPermsJson =
    permissions !== undefined && existing.staff_role !== 'manager'
      ? JSON.stringify(sanitizePermissionsInput(permissions, actor.role))
      : existing.permissions_json;

  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE users
      SET full_name = ?, email = ?, mobile = ?, status = ?, state = ?, district = ?, address = ?,
          password_hash = COALESCE(?, password_hash),
          password_updated_at = CASE WHEN ? IS NOT NULL THEN ? ELSE password_updated_at END,
          updated_at = ?
      WHERE id = ?
    `).run(
      nextName,
      nextEmail,
      nextPhone,
      nextUserStatus,
      nextState,
      nextDistrict,
      nextAddress,
      nextPasswordHash,
      nextPasswordHash,
      now,
      now,
      existing.user_id
    );

    db.prepare(`
      UPDATE staff_profiles
      SET staff_code = ?, manager_user_id = ?, department = ?, designation = ?, bio = ?,
          permissions_json = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(nextCode, nextManagerUserId, nextDept, nextDesig, nextBio, nextPermsJson, nextActive, now, existing.sp_id);

    if (nextActive === 0 || nextPasswordHash) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.user_id);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = db.prepare(`${STAFF_SELECT_SQL} WHERE sp.id = ?`).get(existing.sp_id) as unknown as RawStaffRow;
  recordAuditLog({
    actorUserId: actor.id,
    actorRole: actor.role,
    actorLabel: actor.email || actor.full_name,
    action: 'staff_member_updated',
    targetType: 'staff',
    targetId: existing.user_id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { staffCode: nextCode, active: nextActive },
  });
  res.json({ member: formatStaffRow(updated) });
});

app.post('/api/staff/assign', requireRole('admin'), (req: AuthedRequest, res) => {
  const { managerUserId, employeeUserIds } = req.body as { managerUserId?: string | null; employeeUserIds?: string[] };
  if (!Array.isArray(employeeUserIds) || employeeUserIds.length === 0) {
    res.status(400).json({ error: 'Select at least one employee to assign.' });
    return;
  }

  let cleanManagerId: string | null = null;
  if (typeof managerUserId === 'string' && managerUserId.trim()) {
    const mgr = db
      .prepare("SELECT user_id FROM staff_profiles WHERE user_id = ? AND staff_role = 'manager'")
      .get(managerUserId.trim()) as { user_id: string } | undefined;
    if (!mgr) {
      res.status(400).json({ error: 'Selected manager was not found.' });
      return;
    }
    cleanManagerId = mgr.user_id;
  }

  const cleanIds = Array.from(new Set(employeeUserIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)));
  const now = new Date().toISOString();
  const stmt = db.prepare("UPDATE staff_profiles SET manager_user_id = ?, updated_at = ? WHERE user_id = ? AND staff_role = 'employee'");
  let updatedCount = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const empUserId of cleanIds) {
      const r = stmt.run(cleanManagerId, now, empUserId);
      updatedCount += Number(r.changes || 0);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'staff_assigned_to_manager',
    targetType: 'staff',
    targetId: cleanManagerId || 'unassigned',
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { updatedCount },
  });
  res.json({ ok: true, updatedCount });
});

// ==================== GRANULAR EMPLOYEE FEATURE WORKSPACE ====================
app.get('/api/staff/workspace/analytics', requireStaffPermission('view_analytics'), (_req, res) => {
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_catalog_provider = 0').get() as { c: number }).c;
  const workersCount = (db.prepare('SELECT COUNT(*) as c FROM worker_profiles').get() as { c: number }).c;
  const machinesCount = (db.prepare('SELECT COUNT(*) as c FROM machine_listings').get() as { c: number }).c;
  const bookingsCount = (db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c;
  const completedBookings = (db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status = 'Completed'").get() as { c: number }).c;
  const openComplaints = (db.prepare("SELECT COUNT(*) as c FROM complaints WHERE status IN ('open','investigating')").get() as { c: number }).c;
  const pendingKyc = (db.prepare("SELECT COUNT(*) as c FROM documents WHERE status = 'pending'").get() as { c: number }).c;
  res.json({ usersCount, workersCount, machinesCount, bookingsCount, completedBookings, openComplaints, pendingKyc });
});

app.get('/api/staff/workspace/bookings', requireStaffPermission('manage_bookings'), (_req, res) => {
  const bookings = db.prepare(`
    SELECT b.*, cu.full_name as customer_name, pu.full_name as provider_name,
           p.id as payment_id, p.status as payment_status, p.method as payment_method, p.payment_channel,
           p.transaction_id, p.refund_status, p.upi_reference_id, p.receipt_number
    FROM bookings b
    JOIN users cu ON cu.id = b.customer_id
    JOIN users pu ON pu.id = b.provider_user_id
    LEFT JOIN payments p ON p.id = (
      SELECT p2.id FROM payments p2
      WHERE p2.booking_id = b.id
      ORDER BY CASE WHEN p2.status = 'verified_paid' THEN 0 WHEN p2.status = 'refunded' THEN 1 ELSE 2 END, p2.created_at DESC
      LIMIT 1
    )
    ORDER BY b.created_at DESC LIMIT 100
  `).all();
  res.json({ bookings });
});

app.patch('/api/staff/workspace/bookings/:id/status', requireStaffPermission('manage_bookings'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { status, reason } = req.body as { status?: string; reason?: string };
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }

  const cur = booking.status as string;
  const next = typeof status === 'string' ? status.trim() : '';
  const allowedStaffMap: Record<string, string[]> = {
    Pending: ['Accepted', 'Cancelled'],
    Accepted: ['Confirmed', 'In Progress', 'Cancelled'],
    Confirmed: ['In Progress', 'Cancelled'],
    'In Progress': ['Completed', 'Disputed'],
    Completed: ['Disputed'],
  };

  if (!allowedStaffMap[cur]?.includes(next)) {
    res.status(400).json({ error: `Operations staff cannot change booking status from "${cur}" to "${next}".` });
    return;
  }

  const result = applyBookingStatusTransition({
    booking,
    actor: user,
    next,
    reason,
    isStaffOps: true,
    req,
  });
  res.json(result);
});

app.post('/api/staff/workspace/payments/:id/confirm', requireStaffPermission('manage_bookings'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!payment) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.email || user.mobile || user.full_name,
    action: 'staff_manual_payment_confirm_blocked',
    targetType: 'payment',
    targetId: String(payment.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'denied',
  });
  res.status(403).json({
    error: 'Staff and administrators cannot manually mark payments as paid. Online/UPI payments require verified Razorpay signature or webhook, and cash payments require provider confirmation.',
  });
});

app.get('/api/staff/workspace/kyc', requireStaffPermission('verify_kyc'), (req: AuthedRequest, res) => {
  const actor = req.user!;
  const documents = db.prepare(`
    SELECT d.*, u.full_name, u.role
    FROM documents d JOIN users u ON u.id = d.user_id
    ORDER BY d.created_at DESC
  `).all();
  recordAuditLog({
    actorUserId: actor.id,
    actorRole: actor.role,
    actorLabel: actor.email || actor.mobile || actor.full_name,
    action: 'staff_kyc_queue_viewed',
    targetType: 'document',
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { documentCount: documents.length },
  });
  res.json({ documents });
});

app.patch('/api/staff/workspace/kyc/:id', requireStaffPermission('verify_kyc'), (req: AuthedRequest, res) => {
  const { status, adminNotes } = req.body as { status?: 'verified' | 'rejected'; adminNotes?: string };
  if (status !== 'verified' && status !== 'rejected') {
    res.status(400).json({ error: 'Status must be verified or rejected.' });
    return;
  }
  const docRow = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id) as { user_id: string } | undefined;
  if (!docRow) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE documents SET status = ?, admin_notes = ?, reviewed_by = ?, updated_at = ? WHERE id = ?').run(
    status,
    adminNotes || '',
    req.user!.id,
    now,
    req.params.id
  );
  if (status === 'verified') {
    db.prepare("UPDATE worker_profiles SET verification_status = 'verified', updated_at = ? WHERE user_id = ?").run(now, docRow.user_id);
    db.prepare("UPDATE machine_owners SET verification_status = 'verified', updated_at = ? WHERE user_id = ?").run(now, docRow.user_id);
  }
  const n = createNotification(
    docRow.user_id,
    'doc_review',
    `Document ${status === 'verified' ? 'Verified' : 'Rejected'}`,
    adminNotes || `Your identity document review is ${status}.`,
    'account',
    req.params.id
  );
  emitToUser(docRow.user_id, 'notification', n);
  res.json({ ok: true });
});

app.get('/api/staff/workspace/support', requireStaffPermission('manage_support'), (_req, res) => {
  const messages = db.prepare('SELECT * FROM support_messages ORDER BY created_at DESC LIMIT 150').all();
  const complaints = db.prepare(`
    SELECT c.*, u.full_name as reporter_name
    FROM complaints c JOIN users u ON u.id = c.user_id
    ORDER BY c.created_at DESC LIMIT 100
  `).all();
  res.json({ messages, complaints });
});

app.post('/api/staff/workspace/support/reply', requireStaffPermission('manage_support'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { message, targetUserId } = req.body as { message?: string; targetUserId?: string };
  if (typeof message !== 'string' || message.trim().length < 2 || typeof targetUserId !== 'string' || !targetUserId.trim()) {
    res.status(400).json({ error: 'Target user and reply message are required.' });
    return;
  }
  const id = newId('sup');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO support_messages (id, user_id, ticket_id, sender_role, sender_name, message, created_at)
    VALUES (?, ?, ?, 'support', ?, ?, ?)
  `).run(id, targetUserId.trim(), `TKT-${targetUserId.trim().slice(-6)}`, `${user.full_name} (Support)`, message.trim().slice(0, 1000), now);
  const row = db.prepare('SELECT * FROM support_messages WHERE id = ?').get(id);
  emitToUser(targetUserId.trim(), 'support_message', row);
  res.status(201).json({ message: row });
});

app.patch('/api/staff/workspace/complaints/:id', requireStaffPermission('manage_support'), (req: AuthedRequest, res) => {
  const { status, adminResolution } = req.body as { status?: string; adminResolution?: string };
  if (!['open', 'investigating', 'resolved', 'closed'].includes(String(status))) {
    res.status(400).json({ error: 'Invalid complaint status.' });
    return;
  }
  const cmp = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!cmp) {
    res.status(404).json({ error: 'Complaint not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE complaints SET status = ?, admin_resolution = COALESCE(?, admin_resolution), updated_at = ? WHERE id = ?').run(
    String(status),
    adminResolution || null,
    now,
    cmp.id
  );
  const n = createNotification(
    cmp.user_id as string,
    'complaint_update',
    `Complaint Update: ${cmp.subject}`,
    adminResolution || `Status updated to ${status}.`,
    'support',
    cmp.id as string
  );
  emitToUser(cmp.user_id as string, 'notification', n);
  res.json({ ok: true });
});

app.get('/api/staff/workspace/catalog', requireStaffPermission('manage_catalog'), (_req, res) => {
  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all();
  const machines = db.prepare(`
    SELECT m.*, o.business_name, o.owner_name
    FROM machine_listings m JOIN machine_owners o ON o.id = m.owner_id
    ORDER BY m.created_at DESC
  `).all();
  res.json({ categories, machines });
});

app.patch('/api/staff/workspace/machines/:id/approval', requireStaffPermission('manage_catalog'), (req, res) => {
  const { approvalStatus } = req.body as { approvalStatus?: 'approved' | 'rejected' };
  if (approvalStatus !== 'approved' && approvalStatus !== 'rejected') {
    res.status(400).json({ error: 'Invalid approval status.' });
    return;
  }
  const mach = db.prepare('SELECT * FROM machine_listings WHERE id = ?').get(req.params.id) as { owner_user_id: string; machine_name: string } | undefined;
  if (!mach) {
    res.status(404).json({ error: 'Machine listing not found.' });
    return;
  }
  db.prepare('UPDATE machine_listings SET approval_status = ?, updated_at = ? WHERE id = ?').run(approvalStatus, new Date().toISOString(), req.params.id);
  const n = createNotification(
    mach.owner_user_id,
    'machine_approval',
    `Machine Listing ${approvalStatus}`,
    `${mach.machine_name} has been ${approvalStatus}.`,
    'owner_dashboard',
    req.params.id
  );
  emitToUser(mach.owner_user_id, 'notification', n);
  res.json({ ok: true });
});

app.get('/api/staff/workspace/team', requireStaffPermission('view_team'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const mgrId = user.staff_profile?.manager_user_id || null;
  if (!mgrId) {
    res.json({ teammates: [] });
    return;
  }
  const rows = db.prepare(`${STAFF_SELECT_SQL} WHERE sp.manager_user_id = ? AND sp.is_active = 1 ORDER BY u.full_name ASC`).all(mgrId) as unknown as RawStaffRow[];
  res.json({
    teammates: rows.map((r) => ({
      id: r.sp_id,
      staffCode: r.staff_code,
      fullName: r.full_name,
      department: r.department,
      designation: r.designation,
      email: r.email || '',
    })),
  });
});

// ==================== SUPER ADMIN ENTERPRISE SECURITY DASHBOARD ====================
app.get('/api/security/overview', requireSuperAdminAudited, (_req: AuthedRequest, res) => {
  const nowIso = new Date().toISOString();
  const totalLoginAttempts = (db.prepare('SELECT COUNT(*) as c FROM security_login_events').get() as { c: number }).c;
  const failedLoginAttempts = (db.prepare('SELECT COUNT(*) as c FROM security_login_events WHERE success = 0').get() as { c: number }).c;
  const suspiciousLoginCount = (db.prepare('SELECT COUNT(*) as c FROM security_login_events WHERE is_suspicious = 1').get() as { c: number }).c;
  const activeSessionsCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM sessions WHERE expires_at > ? AND (idle_expires_at IS NULL OR idle_expires_at > ?)')
      .get(nowIso, nowIso) as { c: number }
  ).c;
  const openAlertsCount = (db.prepare("SELECT COUNT(*) as c FROM security_alerts WHERE status = 'open'").get() as { c: number }).c;
  const criticalAlertsCount = (
    db.prepare("SELECT COUNT(*) as c FROM security_alerts WHERE status = 'open' AND severity IN ('high', 'critical')").get() as { c: number }
  ).c;
  const lockedAccountsCount = (
    db.prepare('SELECT COUNT(*) as c FROM users WHERE locked_until IS NOT NULL AND locked_until > ?').get(nowIso) as { c: number }
  ).c;
  const mfaAdminCount = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role IN ('admin', 'super_admin') AND mfa_enabled = 1").get() as { c: number }
  ).c;
  const totalAdminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role IN ('admin', 'super_admin') AND status = 'active'").get() as { c: number }).c;

  reconcileBackupRecords();
  const auditIntegrity = verifyAuditLogChain();
  const latestBackup = db.prepare('SELECT * FROM security_backups ORDER BY created_at DESC LIMIT 1').get() || null;
  const adminsList = db
    .prepare(
      "SELECT id, full_name, email, mobile, status, is_super_admin, mfa_enabled, failed_login_count, locked_until, last_login_at, last_login_ip, created_at FROM users WHERE role IN ('admin', 'super_admin') ORDER BY is_super_admin DESC, created_at ASC"
    )
    .all();
  const flaggedAccounts = db
    .prepare(
      "SELECT id, full_name, email, mobile, role, status, failed_login_count, locked_until, suspicious_flag, last_login_ip, last_login_at FROM users WHERE is_catalog_provider = 0 AND (suspicious_flag = 1 OR failed_login_count >= 3 OR (locked_until IS NOT NULL AND locked_until > ?)) ORDER BY failed_login_count DESC LIMIT 50"
    )
    .all(nowIso);

  const encInfo = getFieldEncryptionKeyInfo();
  const configStatus = {
    adminPasscodeConfigured: Boolean(getConfiguredAdminPasscode()),
    bcryptPasswordHashing: true,
    csrfProtection: true,
    securityHeadersAndCsp: true,
    rateLimitingActive: true,
    magicByteUploadValidation: true,
    fieldEncryptionSource: encInfo.source,
    fieldEncryptionPersistent: encInfo.persistent,
    razorpayWebhookSecretConfigured: Boolean(getRazorpayWebhookSecretForMode(getCurrentAppMode())),
    smsOtpConfigured: Boolean(getConfiguredSmsOtpKey()),
    autoBackupIntervalHours: 12,
    sqliteAppScopedRls: true,
  };

  res.json({
    metrics: {
      totalLoginAttempts,
      failedLoginAttempts,
      suspiciousLoginCount,
      activeSessionsCount,
      openAlertsCount,
      criticalAlertsCount,
      lockedAccountsCount,
      mfaAdminCount,
      totalAdminCount,
    },
    auditIntegrity,
    latestBackup,
    adminsList,
    flaggedAccounts,
    configStatus,
  });
});

app.get('/api/security/audit-logs', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const rows =
    statusFilter === 'all'
      ? db.prepare('SELECT * FROM security_audit_logs ORDER BY rowid DESC LIMIT 150').all()
      : db.prepare('SELECT * FROM security_audit_logs WHERE status = ? ORDER BY rowid DESC LIMIT 150').all(statusFilter);
  res.json({ logs: rows });
});

app.get('/api/security/audit-logs/verify', requireSuperAdminAudited, (_req: AuthedRequest, res) => {
  res.json(verifyAuditLogChain());
});

app.get('/api/security/login-events', requireSuperAdminAudited, (_req: AuthedRequest, res) => {
  const events = db.prepare('SELECT * FROM security_login_events ORDER BY created_at DESC LIMIT 150').all();
  res.json({ events });
});

app.get('/api/security/alerts', requireSuperAdminAudited, (_req: AuthedRequest, res) => {
  const alerts = db.prepare('SELECT * FROM security_alerts ORDER BY CASE WHEN status = \'open\' THEN 0 ELSE 1 END, created_at DESC LIMIT 150').all();
  res.json({ alerts });
});

app.patch('/api/security/alerts/:id', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const { status } = req.body as { status?: unknown };
  const nextStatus =
    status === 'acknowledged' || status === 'resolved' || status === 'open' ? status : null;
  if (!nextStatus) {
    res.status(400).json({ error: 'Invalid alert status.' });
    return;
  }
  const alertId = String(req.params.id || '');
  const now = new Date().toISOString();
  const resolvedBy = nextStatus === 'open' ? '' : req.user!.id;
  const resolvedAt = nextStatus === 'open' ? null : now;
  const upd = db
    .prepare('UPDATE security_alerts SET status = ?, resolved_by = ?, resolved_at = ? WHERE id = ?')
    .run(nextStatus, resolvedBy, resolvedAt, alertId);
  if (Number(upd.changes || 0) === 0) {
    res.status(404).json({ error: 'Alert not found.' });
    return;
  }
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: 'admin',
    actorLabel: req.user!.email || req.user!.full_name,
    action: `security_alert_${nextStatus}`,
    targetType: 'security_alert',
    targetId: alertId,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.get('/api/security/sessions', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const nowIso = new Date().toISOString();
  const currentToken = extractToken(req);
  const currentHash = currentToken ? hashToken(currentToken) : '';
  const sessions = db
    .prepare(`
      SELECT s.id, s.user_id, s.ip_address, s.user_agent, s.last_seen_at, s.idle_expires_at, s.expires_at, s.mfa_verified, s.created_at,
             CASE WHEN s.token_hash = ? THEN 1 ELSE 0 END as is_current,
             u.full_name, u.email, u.mobile, u.role, u.is_super_admin
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.expires_at > ? AND (s.idle_expires_at IS NULL OR s.idle_expires_at > ?)
      ORDER BY COALESCE(s.last_seen_at, s.created_at) DESC
      LIMIT 150
    `)
    .all(currentHash, nowIso, nowIso);
  res.json({ sessions });
});

app.delete('/api/security/sessions/:id', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const r = db.prepare('DELETE FROM sessions WHERE id = ?').run(req.params.id);
  if (Number(r.changes || 0) === 0) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: 'admin',
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'super_admin_revoked_session',
    targetType: 'session',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.post('/api/security/users/:id/logout-all', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const count = revokeAllUserSessions(req.params.id);
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: 'admin',
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'super_admin_forced_logout_all',
    targetType: 'user',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { revokedSessions: count },
  });
  res.json({ ok: true, revokedCount: count });
});

app.post('/api/security/users/:id/unlock', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL, suspicious_flag = 0, updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    req.params.id
  );
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: 'admin',
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'super_admin_unlocked_account',
    targetType: 'user',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.patch('/api/security/users/:id/flag', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const { suspiciousFlag } = req.body as { suspiciousFlag?: boolean };
  db.prepare('UPDATE users SET suspicious_flag = ?, updated_at = ? WHERE id = ?').run(
    suspiciousFlag ? 1 : 0,
    new Date().toISOString(),
    req.params.id
  );
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: 'admin',
    actorLabel: req.user!.email || req.user!.full_name,
    action: suspiciousFlag ? 'account_flagged_suspicious' : 'account_flag_cleared',
    targetType: 'user',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
  });
  res.json({ ok: true });
});

app.post('/api/security/admins', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const actor = req.user!;
  const { fullName, email, password, mobile } = req.body as {
    fullName?: string;
    email?: string;
    password?: string;
    mobile?: string;
  };
  if (typeof fullName !== 'string' || fullName.trim().length < 2) {
    res.status(400).json({ error: 'Valid full name is required.' });
    return;
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  const cleanMobile = normalizeIndianMobile(mobile);
  if (!cleanMobile) {
    res.status(400).json({ error: 'A valid 10-digit Indian mobile number is required so this admin can sign in via Mobile OTP.' });
    return;
  }
  if (password !== undefined && password !== '' && (typeof password !== 'string' || !STRONG_PASSWORD_REGEX.test(password))) {
    res.status(400).json({ error: 'Optional password must be 8–128 characters and include both letters and numbers.' });
    return;
  }
  const cleanEmail = email.trim().toLowerCase();
  const dup = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(cleanEmail);
  if (dup) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const dupMob = db.prepare('SELECT id FROM users WHERE mobile IN (?, ?)').get(cleanMobile, `+91${cleanMobile}`);
  if (dupMob) {
    res.status(409).json({ error: 'An account with this mobile number already exists.' });
    return;
  }
  const id = newId('adm');
  const now = new Date().toISOString();
  const pwdHash = typeof password === 'string' && password ? hashPassword(password) : null;
  db.prepare(`
    INSERT INTO users (id, full_name, email, mobile, password_hash, role, status, preferred_language, email_verified, mobile_verified, is_catalog_provider, is_super_admin, referral_code, password_updated_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'admin', 'active', 'en', 1, 1, 0, 0, ?, ?, ?, ?)
  `).run(
    id,
    fullName.trim(),
    cleanEmail,
    cleanMobile,
    pwdHash,
    generateUniqueReferralCode(),
    now,
    now,
    now
  );

  recordAuditLog({
    actorUserId: actor.id,
    actorRole: 'admin',
    actorLabel: actor.email || actor.full_name,
    action: 'super_admin_created_admin',
    targetType: 'user',
    targetId: id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { adminEmail: cleanEmail, hasMobile: true },
  });
  res.status(201).json({ ok: true, adminId: id });
});

app.post('/api/security/admins/:id/recover', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const actor = req.user!;
  const { resetMfa, newPassword } = req.body as { resetMfa?: boolean; newPassword?: string };
  const target = db.prepare("SELECT id, full_name, email FROM users WHERE id = ? AND role IN ('admin', 'super_admin')").get(req.params.id) as
    | { id: string; full_name: string; email: string | null }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Administrator account not found.' });
    return;
  }
  if (newPassword !== undefined && newPassword !== '' && !STRONG_PASSWORD_REGEX.test(newPassword)) {
    res.status(400).json({ error: 'Recovery password must be 8–128 characters and include letters and numbers.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL, status = \'active\', updated_at = ? WHERE id = ?').run(now, target.id);
  if (resetMfa) {
    db.prepare('UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL WHERE id = ?').run(target.id);
    db.prepare('DELETE FROM security_recovery_codes WHERE user_id = ?').run(target.id);
  }
  if (typeof newPassword === 'string' && newPassword) {
    db.prepare('UPDATE users SET password_hash = ?, password_updated_at = ? WHERE id = ?').run(hashPassword(newPassword), now, target.id);
  }
  const emergencyRecoveryCodes = generateRecoveryCodesForUser(target.id, 8);
  revokeAllUserSessions(target.id);
  recordAuditLog({
    actorUserId: actor.id,
    actorRole: 'admin',
    actorLabel: actor.email || actor.full_name,
    action: 'super_admin_recovered_admin_account',
    targetType: 'user',
    targetId: target.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { resetMfa: Boolean(resetMfa), passwordReset: Boolean(newPassword) },
  });
  res.json({ ok: true, recoveryCodes: emergencyRecoveryCodes });
});

app.get('/api/security/backups', requireSuperAdminAudited, (_req: AuthedRequest, res) => {
  const backups = listBackupsWithStatus(40);
  res.json({ backups });
});

app.post('/api/security/backups/create', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const backup = createDatabaseBackup('manual', req.user!.id);
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: 'admin',
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'database_backup_created',
    targetType: 'backup',
    targetId: backup.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { filename: backup.filename, sizeBytes: backup.sizeBytes, checksum: backup.sha256Checksum },
  });
  res.status(201).json({ backup });
});

app.post('/api/security/backups/:id/verify', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const result = verifyBackupIntegrity(req.params.id);
  const stagingRestoreTest = result.valid ? testBackupRestoreToStaging(req.params.id) : null;
  const payload = { ...result, stagingRestoreTest };
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: 'admin',
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'database_backup_verified',
    targetType: 'backup',
    targetId: req.params.id,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: result.valid && (!stagingRestoreTest || stagingRestoreTest.ok) ? 'success' : 'alert',
    metadata: payload,
  });
  res.json(payload);
});

app.post('/api/security/backups/:id/restore', requireSuperAdminAudited, (req: AuthedRequest, res) => {
  const { confirmText } = req.body as { confirmText?: string };
  if (confirmText !== 'RESTORE') {
    res.status(400).json({ error: 'Type RESTORE to confirm database recovery.' });
    return;
  }
  try {
    const result = restoreDatabaseBackup(req.params.id, req.user!.id);
    recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      actorLabel: req.user!.email || req.user!.full_name,
      action: 'database_backup_restored',
      targetType: 'backup',
      targetId: req.params.id,
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: result,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Database restore failed.' });
  }
});

// ==================== SHOPPING & "ORDER ANYTHING" MARKETPLACE ====================
function formatShopOrderRow(row: Record<string, SQLInputValue>) {
  return {
    ...row,
    items: safeJsonParse<Array<{ productId: string; name: string; unit: string; price: number; quantity: number }>>(
      typeof row.items_json === 'string' ? row.items_json : '[]',
      []
    ),
  };
}

function finalizeVerifiedShopOrderPayment(params: {
  orderId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
  paymentChannel: string;
}): { ok: true; order: Record<string, SQLInputValue>; alreadyVerified: boolean } | { ok: false; status: number; error: string } {
  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    const order = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(params.orderId) as Record<string, SQLInputValue> | undefined;
    if (!order) {
      db.exec('ROLLBACK');
      return { ok: false, status: 404, error: 'Shop order not found.' };
    }
    if (order.payment_status === 'verified_paid') {
      db.exec('COMMIT');
      return { ok: true, order, alreadyVerified: true };
    }
    const dupPid = db
      .prepare('SELECT id FROM shop_orders WHERE gateway_payment_id = ? AND id != ?')
      .get(params.gatewayPaymentId, order.id);
    if (dupPid) {
      db.exec('ROLLBACK');
      return { ok: false, status: 409, error: 'This Razorpay payment ID is already applied to another shop order.' };
    }
    const receiptNo =
      typeof order.receipt_number === 'string' && order.receipt_number.trim()
        ? order.receipt_number
        : `SHP-${String(crypto.randomInt(100000, 999999))}`;
    const channel = (params.paymentChannel || String(order.payment_channel || 'razorpay')).toLowerCase().slice(0, 32);
    const effectiveMethod = channel === 'upi' ? 'upi' : 'razorpay';

    db.prepare(`
      UPDATE shop_orders
      SET payment_status = 'verified_paid',
          payment_method = ?,
          payment_channel = ?,
          gateway_payment_id = ?,
          transaction_id = ?,
          gateway_signature = ?,
          receipt_number = ?,
          failure_reason = '',
          order_status = CASE WHEN order_status = 'Placed' THEN 'Confirmed' ELSE order_status END,
          updated_at = ?
      WHERE id = ?
    `).run(effectiveMethod, channel, params.gatewayPaymentId, params.gatewayPaymentId, params.gatewaySignature, receiptNo, now, order.id);

    db.exec('COMMIT');
    const updated = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(order.id) as Record<string, SQLInputValue>;
    const notif = createNotification(
      order.customer_id as string,
      'shop_payment_verified',
      `Shop Payment Verified — ${order.order_code}`,
      `Payment of ₹${order.total_amount} confirmed (${channel.toUpperCase()}). Receipt ${receiptNo}.`,
      'shop',
      String(order.id)
    );
    emitToUser(order.customer_id as string, 'notification', notif);
    emitToUser(order.customer_id as string, 'shop_order_updated', { orderId: order.id, paymentStatus: 'verified_paid' });
    emitToAdmins('shop_order_updated', { orderId: order.id, paymentStatus: 'verified_paid' });
    return { ok: true, order: updated, alreadyVerified: false };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

app.get('/api/shop/sellers', (_req, res) => {
  const sellers = db
    .prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM shop_products p WHERE p.seller_id = s.id AND p.is_active = 1) as active_products
      FROM seller_profiles s
      JOIN users u ON u.id = s.user_id
      WHERE u.status = 'active' AND s.is_open = 1
      ORDER BY CASE WHEN s.verification_status = 'verified' THEN 0 ELSE 1 END, s.created_at DESC
    `)
    .all();
  res.json({ sellers });
});

app.get('/api/local-market', (req, res) => {
  const state = typeof req.query.state === 'string' ? req.query.state.trim().toLowerCase() : '';
  const district = typeof req.query.district === 'string' ? req.query.district.trim().toLowerCase() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const uLat = req.query.lat ? Number(req.query.lat) : null;
  const uLng = req.query.lng ? Number(req.query.lng) : null;

  const rawShops = db
    .prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM shop_products p WHERE p.seller_id = s.id AND p.is_active = 1) as active_products
      FROM seller_profiles s
      JOIN users u ON u.id = s.user_id
      WHERE u.status = 'active'
      ORDER BY CASE WHEN s.verification_status = 'verified' THEN 0 ELSE 1 END, s.is_open DESC, s.rating_avg DESC, s.created_at DESC
    `)
    .all() as Array<Record<string, SQLInputValue>>;

  const fallbackShopImg = '/src/assets/images/bir_kirana_groceries_1796296787299.jpg';
  const enriched = rawShops
    .filter((s) => {
      if (state && String(s.state || '').toLowerCase() !== state) return false;
      if (district && String(s.district || '').toLowerCase() !== district) return false;
      if (category && category !== 'all' && String(s.category || '').toLowerCase() !== category) return false;
      if (q) {
        const hay = `${s.shop_name || ''} ${s.owner_name || ''} ${s.category || ''} ${s.description || ''} ${s.district || ''} ${s.village || ''} ${s.pin_code || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((s) => {
      const sampleProducts = db
        .prepare('SELECT id, name, name_hi, price, mrp, unit, image_url, category FROM shop_products WHERE seller_id = ? AND is_active = 1 ORDER BY sort_order ASC, created_at DESC LIMIT 3')
        .all(String(s.id));
      const shopImage = typeof s.shop_image_url === 'string' && s.shop_image_url.trim() ? s.shop_image_url.trim() : fallbackShopImg;
      return {
        ...s,
        shop_image_url: shopImage,
        distanceKm: haversineKm(uLat, uLng, (s.lat as number | null) ?? null, (s.lng as number | null) ?? null),
        sample_products: sampleProducts,
      };
    });

  if (uLat !== null && uLng !== null) {
    enriched.sort((a, b) => {
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      if (a.distanceKm !== null) return -1;
      if (b.distanceKm !== null) return 1;
      return 0;
    });
  }

  res.json({ shops: enriched });
});

app.get('/api/local-market/:sellerId', (req, res) => {
  const seller = db
    .prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM shop_products p WHERE p.seller_id = s.id AND p.is_active = 1) as active_products
      FROM seller_profiles s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND u.status = 'active'
    `)
    .get(req.params.sellerId) as Record<string, SQLInputValue> | undefined;

  if (!seller) {
    res.status(404).json({ error: 'Local shop not found.' });
    return;
  }

  const products = db
    .prepare('SELECT * FROM shop_products WHERE seller_id = ? AND is_active = 1 ORDER BY sort_order ASC, created_at DESC')
    .all(String(seller.id));

  res.json({
    shop: {
      ...seller,
      shop_image_url:
        typeof seller.shop_image_url === 'string' && seller.shop_image_url.trim()
          ? seller.shop_image_url.trim()
          : '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
      distanceKm: null,
    },
    products,
  });
});

app.get('/api/shop/products', (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const sellerId = typeof req.query.sellerId === 'string' ? req.query.sellerId.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const clauses = ['is_active = 1'];
  const params: SQLInputValue[] = [];
  if (category && category !== 'All') {
    clauses.push('category = ?');
    params.push(category);
  }
  if (sellerId) {
    clauses.push('seller_id = ?');
    params.push(sellerId);
  }
  if (q) {
    clauses.push('(lower(name) LIKE ? OR name_hi LIKE ? OR lower(description) LIKE ? OR lower(category) LIKE ? OR lower(seller_name) LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const products = db
    .prepare(`SELECT * FROM shop_products WHERE ${clauses.join(' AND ')} ORDER BY sort_order ASC, created_at DESC`)
    .all(...params);
  const categories = db
    .prepare('SELECT DISTINCT category FROM shop_products WHERE is_active = 1 ORDER BY category ASC')
    .all() as Array<{ category: string }>;
  res.json({ products, categories: categories.map((c) => c.category) });
});

// ==================== SELLER MARKETPLACE PORTAL ====================
function ensureSellerProfile(user: NonNullable<AuthedRequest['user']>): Record<string, SQLInputValue> {
  let profile = db.prepare('SELECT * FROM seller_profiles WHERE user_id = ?').get(user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!profile) {
    const id = newId('slr');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO seller_profiles (id, user_id, shop_name, owner_name, category, description, address, state, district, village, pin_code, lat, lng, verification_status, is_open, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'Kirana & Groceries', '', ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?)
    `).run(
      id,
      user.id,
      `${user.full_name} Store`,
      user.full_name,
      user.address || '',
      user.state || '',
      user.district || '',
      user.village || '',
      user.pin_code || '',
      user.lat ?? null,
      user.lng ?? null,
      now,
      now
    );
    profile = db.prepare('SELECT * FROM seller_profiles WHERE id = ?').get(id) as Record<string, SQLInputValue>;
  }
  return profile;
}

app.get('/api/seller/dashboard', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = ensureSellerProfile(user);
  const sellerId = String(profile.id);
  const products = db
    .prepare('SELECT * FROM shop_products WHERE seller_id = ? ORDER BY created_at DESC')
    .all(sellerId) as Array<Record<string, SQLInputValue>>;
  const sellerProductIds = new Set(products.map((p) => String(p.id)));
  const allOrders = db
    .prepare(`
      SELECT o.*, u.full_name as customer_name, u.mobile as customer_mobile
      FROM shop_orders o JOIN users u ON u.id = o.customer_id
      ORDER BY o.created_at DESC LIMIT 200
    `)
    .all() as Array<Record<string, SQLInputValue>>;
  const matchingRawOrders = allOrders.filter((o) => {
    if (o.seller_id === sellerId) return true;
    const items = safeJsonParse<Array<{ productId?: string }>>(typeof o.items_json === 'string' ? o.items_json : '[]', []);
    return items.some((it) => it.productId && sellerProductIds.has(it.productId));
  });
  const totalEarned = matchingRawOrders
    .filter((o) => o.order_status === 'Delivered' && o.payment_status === 'verified_paid')
    .reduce((acc, o) => acc + Number(o.total_amount || 0), 0);
  const sellerOrders = matchingRawOrders.map(formatShopOrderRow);

  res.json({ profile, products, orders: sellerOrders, totalEarned });
});

app.put('/api/seller/profile', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = ensureSellerProfile(user);
  const {
    shopName,
    ownerName,
    category,
    description,
    address,
    state,
    district,
    village,
    pinCode,
    lat,
    lng,
    isOpen,
    shopImageUrl,
    payoutUpi,
  } = (req.body || {}) as Record<string, unknown>;
  const safeShopImage =
    typeof shopImageUrl === 'string' &&
    shopImageUrl.trim() &&
    (/^\/api\/files\/[a-zA-Z0-9._-]+$/.test(shopImageUrl.trim()) || /^\/src\/assets\/images\/[a-zA-Z0-9._-]+$/.test(shopImageUrl.trim()))
      ? shopImageUrl.trim()
      : null;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE seller_profiles
    SET shop_name = COALESCE(?, shop_name),
        owner_name = COALESCE(?, owner_name),
        category = COALESCE(?, category),
        description = COALESCE(?, description),
        address = COALESCE(?, address),
        state = COALESCE(?, state),
        district = COALESCE(?, district),
        village = COALESCE(?, village),
        pin_code = COALESCE(?, pin_code),
        lat = COALESCE(?, lat),
        lng = COALESCE(?, lng),
        is_open = COALESCE(?, is_open),
        shop_image_url = COALESCE(?, shop_image_url),
        payout_upi = COALESCE(?, payout_upi),
        updated_at = ?
    WHERE id = ?
  `).run(
    typeof shopName === 'string' && shopName.trim() ? shopName.trim().slice(0, 120) : null,
    typeof ownerName === 'string' && ownerName.trim() ? ownerName.trim().slice(0, 100) : null,
    typeof category === 'string' && category.trim() ? category.trim().slice(0, 60) : null,
    typeof description === 'string' ? description.trim().slice(0, 500) : null,
    typeof address === 'string' ? address.trim().slice(0, 260) : null,
    typeof state === 'string' ? state.trim().slice(0, 60) : null,
    typeof district === 'string' ? district.trim().slice(0, 60) : null,
    typeof village === 'string' ? village.trim().slice(0, 80) : null,
    typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : null,
    typeof lat === 'number' && Number.isFinite(lat) ? lat : null,
    typeof lng === 'number' && Number.isFinite(lng) ? lng : null,
    typeof isOpen === 'boolean' ? (isOpen ? 1 : 0) : null,
    safeShopImage,
    typeof payoutUpi === 'string' ? payoutUpi.trim().slice(0, 80) : null,
    now,
    profile.id
  );
  const updated = db.prepare('SELECT * FROM seller_profiles WHERE id = ?').get(profile.id) as { shop_name: string };
  db.prepare('UPDATE shop_products SET seller_name = ? WHERE seller_id = ?').run(updated.shop_name, profile.id);
  res.json({ profile: updated });
});

app.post('/api/seller/products', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = ensureSellerProfile(user);
  const { name, nameHi, category, description, price, mrp, unit, stockQty, imageUrl } = (req.body || {}) as Record<string, unknown>;
  if (typeof name !== 'string' || name.trim().length < 2 || typeof category !== 'string' || !category.trim()) {
    res.status(400).json({ error: 'Product name and category are required.' });
    return;
  }
  const numPrice = Number(price);
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    res.status(400).json({ error: 'Price must be greater than zero.' });
    return;
  }
  const numMrp = Number(mrp) > numPrice ? Number(mrp) : numPrice;
  const numStock = Math.max(0, Math.floor(Number(stockQty) ?? 20));
  const cleanImg =
    typeof imageUrl === 'string' && imageUrl.trim().startsWith('/')
      ? imageUrl.trim().slice(0, 240)
      : '/src/assets/images/brand_hero_marketplace_1795840803226.jpg';
  if (cleanImg.startsWith('/uploads/')) {
    markUploadScope(cleanImg, user.id, 'product', isAdminUser(user));
  }
  const id = newId('prod');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO shop_products (id, seller_id, seller_name, name, name_hi, category, description, price, mrp, unit, image_url, stock_qty, is_active, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 50, ?, ?)
  `).run(
    id,
    String(profile.id),
    String(profile.shop_name),
    name.trim().slice(0, 120),
    typeof nameHi === 'string' ? nameHi.trim().slice(0, 120) : '',
    category.trim().slice(0, 60),
    typeof description === 'string' ? description.trim().slice(0, 400) : '',
    Math.round(numPrice * 100) / 100,
    Math.round(numMrp * 100) / 100,
    typeof unit === 'string' && unit.trim() ? unit.trim().slice(0, 40) : '1 unit',
    cleanImg,
    numStock,
    now,
    now
  );
  res.status(201).json({ product: db.prepare('SELECT * FROM shop_products WHERE id = ?').get(id) });
});

app.put('/api/seller/products/:id', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = ensureSellerProfile(user);
  const existing = db.prepare('SELECT * FROM shop_products WHERE id = ?').get(req.params.id) as
    | { id: string; seller_id: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (existing.seller_id !== String(profile.id) && !isAdminUser(user)) {
    res.status(403).json({ error: 'You can only edit your own shop products.' });
    return;
  }
  const { name, nameHi, category, description, price, mrp, unit, stockQty, imageUrl, isActive } =
    (req.body || {}) as Record<string, unknown>;
  const cleanImg =
    typeof imageUrl === 'string' && imageUrl.trim().startsWith('/') ? imageUrl.trim().slice(0, 240) : null;
  if (cleanImg && cleanImg.startsWith('/uploads/')) {
    markUploadScope(cleanImg, user.id, 'product', isAdminUser(user));
  }
  db.prepare(`
    UPDATE shop_products
    SET name = COALESCE(?, name),
        name_hi = COALESCE(?, name_hi),
        category = COALESCE(?, category),
        description = COALESCE(?, description),
        price = COALESCE(?, price),
        mrp = COALESCE(?, mrp),
        unit = COALESCE(?, unit),
        stock_qty = COALESCE(?, stock_qty),
        image_url = COALESCE(?, image_url),
        is_active = COALESCE(?, is_active),
        updated_at = ?
    WHERE id = ?
  `).run(
    typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : null,
    typeof nameHi === 'string' ? nameHi.trim().slice(0, 120) : null,
    typeof category === 'string' && category.trim() ? category.trim().slice(0, 60) : null,
    typeof description === 'string' ? description.trim().slice(0, 400) : null,
    typeof price === 'number' && Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : null,
    typeof mrp === 'number' && Number.isFinite(mrp) && mrp > 0 ? Math.round(mrp * 100) / 100 : null,
    typeof unit === 'string' && unit.trim() ? unit.trim().slice(0, 40) : null,
    typeof stockQty === 'number' && Number.isFinite(stockQty) ? Math.max(0, Math.floor(stockQty)) : null,
    cleanImg,
    typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
    new Date().toISOString(),
    existing.id
  );
  res.json({ product: db.prepare('SELECT * FROM shop_products WHERE id = ?').get(existing.id) });
});

app.delete('/api/seller/products/:id', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = ensureSellerProfile(user);
  const existing = db.prepare('SELECT id, seller_id FROM shop_products WHERE id = ?').get(req.params.id) as
    | { id: string; seller_id: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (existing.seller_id !== String(profile.id) && user.role !== 'admin') {
    res.status(403).json({ error: 'You can only remove your own shop products.' });
    return;
  }
  db.prepare('DELETE FROM shop_products WHERE id = ?').run(existing.id);
  res.json({ ok: true });
});

app.patch('/api/seller/orders/:id/status', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = ensureSellerProfile(user);
  const { orderStatus } = (req.body || {}) as {
    orderStatus?: 'Placed' | 'Confirmed' | 'Packed' | 'Out for Delivery' | 'Delivered' | 'Cancelled';
  };
  const order = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(req.params.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!order) {
    res.status(404).json({ error: 'Shop order not found.' });
    return;
  }
  if (user.role !== 'admin') {
    const sellerProds = db
      .prepare('SELECT id FROM shop_products WHERE seller_id = ?')
      .all(profile.id) as Array<{ id: string }>;
    const prodSet = new Set(sellerProds.map((p) => p.id));
    const items = safeJsonParse<Array<{ productId?: string }>>(typeof order.items_json === 'string' ? order.items_json : '[]', []);
    const ownsOrder = order.seller_id === profile.id || items.some((it) => it.productId && prodSet.has(it.productId));
    if (!ownsOrder) {
      res.status(403).json({ error: 'This order does not belong to your shop.' });
      return;
    }
    if (profile.verification_status !== 'verified' && orderStatus !== 'Cancelled') {
      res.status(403).json({
        error: 'Complete shop KYC verification before confirming or delivering orders.',
        requiresKyc: true,
      });
      return;
    }
  }
  const allowedStatuses = ['Placed', 'Confirmed', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled'];
  if (!orderStatus || !allowedStatuses.includes(orderStatus)) {
    res.status(400).json({ error: 'Invalid order status.' });
    return;
  }
  const now = new Date().toISOString();
  let nextPayStatus = String(order.payment_status);
  let nextReceipt = String(order.receipt_number || '');
  if (orderStatus === 'Delivered' && order.payment_method === 'cod' && order.payment_status === 'cod_pending') {
    nextPayStatus = 'verified_paid';
    if (!nextReceipt) nextReceipt = `SHP-COD-${String(crypto.randomInt(100000, 999999))}`;
  }
  db.prepare(`
    UPDATE shop_orders
    SET order_status = ?,
        payment_status = ?,
        receipt_number = ?,
        updated_at = ?
    WHERE id = ?
  `).run(orderStatus, nextPayStatus, nextReceipt, now, order.id);

  const notif = createNotification(
    order.customer_id as string,
    'shop_order_updated',
    `Shop Order ${order.order_code} — ${orderStatus}`,
    `Seller updated your order status to "${orderStatus}".`,
    'shop',
    String(order.id)
  );
  emitToUser(order.customer_id as string, 'notification', notif);
  emitToUser(order.customer_id as string, 'shop_order_updated', { orderId: order.id, orderStatus });
  emitToAdmins('shop_order_updated', { orderId: order.id, orderStatus });

  const updated = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(order.id) as Record<string, SQLInputValue>;
  res.json({ order: formatShopOrderRow(updated) });
});

// ==================== RIDE BOOKING (BIKE, AUTO, CAB, TEMPO) ====================
const RIDE_RATE_CONFIG = {
  bike: { label: 'Bike Ride', baseFare: 20, perKm: 8, minFare: 25, avgSpeedKmh: 28 },
  auto: { label: 'Auto Rickshaw', baseFare: 30, perKm: 14, minFare: 40, avgSpeedKmh: 24 },
  cab: { label: 'Cab / Car', baseFare: 50, perKm: 18, minFare: 80, avgSpeedKmh: 30 },
  pickup_tempo: { label: 'Pickup / Tempo', baseFare: 120, perKm: 28, minFare: 180, avgSpeedKmh: 22 },
} as const;

type RideVehicleKey = keyof typeof RIDE_RATE_CONFIG;

function computeRidePricing(opts: {
  vehicleType: RideVehicleKey;
  distanceKm?: number;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropLat?: number | null;
  dropLng?: number | null;
  couponCode?: string;
}) {
  const cfg = RIDE_RATE_CONFIG[opts.vehicleType];
  const geoDist = haversineKm(
    opts.pickupLat ?? null,
    opts.pickupLng ?? null,
    opts.dropLat ?? null,
    opts.dropLng ?? null
  );
  const rawDist = geoDist !== null && geoDist > 0.2 ? geoDist * 1.25 : Number(opts.distanceKm) || 5;
  const distanceKm = Math.round(Math.min(250, Math.max(1, rawDist)) * 10) / 10;
  const calculated = Math.round(cfg.baseFare + distanceKm * cfg.perKm);
  const estimatedFare = Math.max(cfg.minFare, calculated);
  const couponRes = opts.couponCode ? resolveCouponDiscount(opts.couponCode, estimatedFare) : { valid: false, discount: 0, code: '' };
  const couponDiscount = couponRes.valid ? Math.min(estimatedFare - 10, couponRes.discount) : 0;
  const finalFare = Math.max(10, Math.round(estimatedFare - Math.max(0, couponDiscount)));
  const etaMinutes = Math.max(3, Math.round((distanceKm / cfg.avgSpeedKmh) * 60) + 4);
  return {
    vehicleType: opts.vehicleType,
    label: cfg.label,
    distanceKm,
    baseFare: cfg.baseFare,
    perKmRate: cfg.perKm,
    estimatedFare,
    couponCode: couponRes.valid ? couponRes.code : '',
    couponDiscount: Math.max(0, couponDiscount),
    finalFare,
    etaMinutes,
  };
}

app.post('/api/rides/estimate', (req, res) => {
  const { vehicleType, distanceKm, pickupLat, pickupLng, dropLat, dropLng, couponCode } = (req.body || {}) as {
    vehicleType?: string;
    distanceKm?: number;
    pickupLat?: number | null;
    pickupLng?: number | null;
    dropLat?: number | null;
    dropLng?: number | null;
    couponCode?: string;
  };
  const key = (vehicleType && vehicleType in RIDE_RATE_CONFIG ? vehicleType : 'auto') as RideVehicleKey;
  const estimate = computeRidePricing({
    vehicleType: key,
    distanceKm,
    pickupLat: typeof pickupLat === 'number' ? pickupLat : null,
    pickupLng: typeof pickupLng === 'number' ? pickupLng : null,
    dropLat: typeof dropLat === 'number' ? dropLat : null,
    dropLng: typeof dropLng === 'number' ? dropLng : null,
    couponCode,
  });
  const allVehicleEstimates = (Object.keys(RIDE_RATE_CONFIG) as RideVehicleKey[]).map((vKey) =>
    computeRidePricing({
      vehicleType: vKey,
      distanceKm: estimate.distanceKm,
      couponCode,
    })
  );
  res.json({ estimate, vehicles: allVehicleEstimates });
});

app.get('/api/rides', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows =
    isAdminUser(user)
      ? (db
          .prepare(`
            SELECT r.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
                   du.full_name as driver_name, du.mobile as driver_mobile
            FROM rides r
            JOIN users cu ON cu.id = r.customer_id
            LEFT JOIN users du ON du.id = r.driver_user_id
            ORDER BY r.created_at DESC LIMIT 150
          `)
          .all() as Array<Record<string, SQLInputValue>>)
      : isWorkerLikeRole(user.role)
        ? (db
            .prepare(`
              SELECT r.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
                     du.full_name as driver_name, du.mobile as driver_mobile
              FROM rides r
              JOIN users cu ON cu.id = r.customer_id
              LEFT JOIN users du ON du.id = r.driver_user_id
              WHERE r.customer_id = ? OR r.driver_user_id = ? OR r.status = 'Requested'
              ORDER BY r.created_at DESC LIMIT 120
            `)
            .all(user.id, user.id) as Array<Record<string, SQLInputValue>>)
        : (db
            .prepare(`
              SELECT r.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
                     du.full_name as driver_name, du.mobile as driver_mobile
              FROM rides r
              JOIN users cu ON cu.id = r.customer_id
              LEFT JOIN users du ON du.id = r.driver_user_id
              WHERE r.customer_id = ?
              ORDER BY r.created_at DESC LIMIT 100
            `)
            .all(user.id) as Array<Record<string, SQLInputValue>>);

  const sanitized = rows.map((r) => {
    const isCustomer = r.customer_id === user.id;
    const isAssignedDriver = r.driver_user_id === user.id;
    const isAdmin = isAdminUser(user);
    return {
      ...r,
      ride_otp: isCustomer || isAdmin ? r.ride_otp : '****',
      customer_mobile:
        isCustomer || isAssignedDriver || isAdmin ? r.customer_mobile : maskPhone(String(r.customer_mobile || '')),
      driver_mobile: r.driver_mobile
        ? isCustomer || isAssignedDriver || isAdmin
          ? r.driver_mobile
          : maskPhone(String(r.driver_mobile))
        : null,
    };
  });
  res.json({ rides: sanitized });
});

app.post('/api/rides', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const {
    vehicleType,
    tripType,
    pickupAddress,
    dropAddress,
    pickupLat,
    pickupLng,
    dropLat,
    dropLng,
    distanceKm,
    paymentMethod,
    couponCode,
    contactMobile,
    scheduledTime,
    notes,
    state,
    district,
    pinCode,
  } = (req.body || {}) as Record<string, unknown>;

  if (typeof vehicleType !== 'string' || !(vehicleType in RIDE_RATE_CONFIG)) {
    res.status(400).json({ error: 'Please select a valid ride vehicle (Bike, Auto, Cab, or Pickup Tempo).' });
    return;
  }
  if (typeof pickupAddress !== 'string' || pickupAddress.trim().length < 4) {
    res.status(400).json({ error: 'Please enter a valid pickup location.' });
    return;
  }
  if (typeof dropAddress !== 'string' || dropAddress.trim().length < 4) {
    res.status(400).json({ error: 'Please enter a valid drop destination.' });
    return;
  }
  const cleanPayMethod =
    paymentMethod === 'upi' || paymentMethod === 'razorpay' || paymentMethod === 'cash' ? paymentMethod : 'cash';
  const cleanTripType = tripType === 'scheduled' ? 'scheduled' : 'now';
  const pricing = computeRidePricing({
    vehicleType: vehicleType as RideVehicleKey,
    distanceKm: Number(distanceKm) || 5,
    pickupLat: typeof pickupLat === 'number' ? pickupLat : null,
    pickupLng: typeof pickupLng === 'number' ? pickupLng : null,
    dropLat: typeof dropLat === 'number' ? dropLat : null,
    dropLng: typeof dropLng === 'number' ? dropLng : null,
    couponCode: typeof couponCode === 'string' ? couponCode : undefined,
  });

  const id = newId('ride');
  const rideCode = `BIR-RIDE-${String(crypto.randomInt(100000, 999999))}`;
  const rideOtp = String(crypto.randomInt(1000, 9999));
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO rides (
      id, ride_code, customer_id, vehicle_type, trip_type,
      pickup_address, drop_address, pickup_lat, pickup_lng, drop_lat, drop_lng,
      distance_km, estimated_fare, coupon_code, coupon_discount, final_fare,
      payment_method, payment_status, state, district, pin_code,
      contact_mobile, notes, scheduled_time, ride_otp, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Requested', ?, ?)
  `).run(
    id,
    rideCode,
    user.id,
    vehicleType,
    cleanTripType,
    pickupAddress.trim().slice(0, 260),
    dropAddress.trim().slice(0, 260),
    typeof pickupLat === 'number' ? pickupLat : null,
    typeof pickupLng === 'number' ? pickupLng : null,
    typeof dropLat === 'number' ? dropLat : null,
    typeof dropLng === 'number' ? dropLng : null,
    pricing.distanceKm,
    pricing.estimatedFare,
    pricing.couponCode,
    pricing.couponDiscount,
    pricing.finalFare,
    cleanPayMethod,
    'pending',
    typeof state === 'string' ? state.trim().slice(0, 80) : user.state || '',
    typeof district === 'string' ? district.trim().slice(0, 80) : user.district || '',
    typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : user.pin_code || '',
    typeof contactMobile === 'string' && contactMobile.trim() ? contactMobile.trim().slice(0, 20) : user.mobile || '',
    typeof notes === 'string' ? notes.trim().slice(0, 240) : '',
    typeof scheduledTime === 'string' ? scheduledTime.trim().slice(0, 60) : '',
    rideOtp,
    now,
    now
  );

  // Notify verified drivers / transport workers & delivery partners
  const driverWorkers = db
    .prepare(`
      SELECT u.id FROM users u
      JOIN worker_profiles wp ON wp.user_id = u.id
      WHERE u.role IN ('worker', 'service_provider', 'technician', 'delivery_partner') AND u.is_catalog_provider = 0 AND wp.verification_status = 'verified' AND wp.is_available = 1
      LIMIT 35
    `)
    .all() as Array<{ id: string }>;
  for (const dw of driverWorkers) {
    const n = createNotification(
      dw.id,
      'ride_requested',
      `New ${pricing.label} Request (${rideCode})`,
      `${pickupAddress.trim().slice(0, 50)} → ${dropAddress.trim().slice(0, 50)} · ₹${pricing.finalFare}`,
      'worker_dashboard',
      id
    );
    emitToUser(dw.id, 'notification', n);
    emitToUser(dw.id, 'ride_updated', { rideId: id, status: 'Requested' });
  }
  emitToAdmins('ride_updated', { rideId: id, rideCode, status: 'Requested' });
  emitToUser(user.id, 'ride_updated', { rideId: id, status: 'Requested' });

  const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(id);
  res.status(201).json({ ride });
});

app.patch('/api/rides/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { status, otp } = (req.body || {}) as {
    status?: 'Accepted' | 'Arriving' | 'In Progress' | 'Completed' | 'Cancelled';
    otp?: string;
  };
  const validStatuses = ['Accepted', 'Arriving', 'In Progress', 'Completed', 'Cancelled'];
  if (!status || !validStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid ride status.' });
    return;
  }
  const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(req.params.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }

  const isCustomer = ride.customer_id === user.id;
  const isAdmin = isAdminUser(user);
  const isWorker = isWorkerLikeRole(user.role);

  if (isCustomer && !isAdmin) {
    if (status !== 'Cancelled' || !['Requested', 'Accepted', 'Arriving'].includes(String(ride.status))) {
      res.status(403).json({ error: 'Customers can only cancel a ride before the trip starts.' });
      return;
    }
  } else if (isWorker && !isAdmin) {
    const wp = db
      .prepare('SELECT verification_status FROM worker_profiles WHERE user_id = ?')
      .get(user.id) as { verification_status: string } | undefined;
    if (!wp || wp.verification_status !== 'verified') {
      res.status(403).json({ error: 'Complete KYC verification before accepting or updating rides.', requiresKyc: true });
      return;
    }
    if (status === 'Accepted') {
      if (ride.status !== 'Requested') {
        res.status(409).json({ error: 'This ride has already been accepted by another driver.' });
        return;
      }
    } else if (ride.driver_user_id !== user.id) {
      res.status(403).json({ error: 'Only the assigned driver can update this ride.' });
      return;
    }
    if (status === 'In Progress') {
      if (!otp || String(otp).trim() !== String(ride.ride_otp)) {
        res.status(400).json({ error: 'Please ask the passenger for the 4-digit Start Ride OTP.' });
        return;
      }
    }
  } else if (!isAdmin) {
    res.status(403).json({ error: 'Not authorized to update this ride.' });
    return;
  }

  const now = new Date().toISOString();
  const nextDriverId = status === 'Accepted' && !ride.driver_user_id ? user.id : ride.driver_user_id;
  const nextPayStatus =
    status === 'Completed' && ride.payment_method === 'cash' ? 'verified_paid' : String(ride.payment_status);

  if (status === 'Accepted') {
    const upd = db
      .prepare(`
        UPDATE rides SET status = 'Accepted', driver_user_id = ?, updated_at = ?
        WHERE id = ? AND status = 'Requested'
      `)
      .run(nextDriverId, now, ride.id);
    if (upd.changes === 0) {
      res.status(409).json({ error: 'Ride was already taken by another driver.' });
      return;
    }
  } else {
    db.prepare(`
      UPDATE rides SET status = ?, payment_status = ?, updated_at = ? WHERE id = ?
    `).run(status, nextPayStatus, now, ride.id);
  }

  const notif = createNotification(
    String(ride.customer_id),
    'ride_updated',
    `Ride ${ride.ride_code} — ${status}`,
    status === 'Accepted'
      ? `${user.full_name} accepted your ride and is heading to pickup. Share OTP ${ride.ride_otp} when boarding.`
      : `Your ride status is now ${status}.`,
    'ride',
    String(ride.id)
  );
  emitToUser(String(ride.customer_id), 'notification', notif);
  emitToUser(String(ride.customer_id), 'ride_updated', { rideId: ride.id, status });
  if (nextDriverId) {
    emitToUser(String(nextDriverId), 'ride_updated', { rideId: ride.id, status });
  }
  emitToAdmins('ride_updated', { rideId: ride.id, status });

  const updated = db
    .prepare(`
      SELECT r.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
             du.full_name as driver_name, du.mobile as driver_mobile
      FROM rides r
      JOIN users cu ON cu.id = r.customer_id
      LEFT JOIN users du ON du.id = r.driver_user_id
      WHERE r.id = ?
    `)
    .get(ride.id);
  res.json({ ride: updated });
});

function finalizeVerifiedRidePayment(params: {
  rideId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
  paymentChannel: string;
}): { ok: true; ride: Record<string, SQLInputValue>; alreadyVerified: boolean } | { ok: false; status: number; error: string } {
  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(params.rideId) as Record<string, SQLInputValue> | undefined;
    if (!ride) {
      db.exec('ROLLBACK');
      return { ok: false, status: 404, error: 'Ride not found.' };
    }
    if (ride.payment_status === 'verified_paid') {
      db.exec('COMMIT');
      return { ok: true, ride, alreadyVerified: true };
    }
    const dupPid = db
      .prepare('SELECT id FROM rides WHERE gateway_payment_id = ? AND id != ?')
      .get(params.gatewayPaymentId, ride.id);
    if (dupPid) {
      db.exec('ROLLBACK');
      return { ok: false, status: 409, error: 'This Razorpay payment ID is already applied to another ride.' };
    }
    const receiptNo =
      typeof ride.receipt_number === 'string' && ride.receipt_number.trim()
        ? ride.receipt_number
        : `RID-${String(crypto.randomInt(100000, 999999))}`;
    const channel = (params.paymentChannel || String(ride.payment_channel || 'razorpay')).toLowerCase().slice(0, 32);
    const effectiveMethod = channel === 'upi' ? 'upi' : 'razorpay';

    db.prepare(`
      UPDATE rides
      SET payment_status = 'verified_paid',
          payment_method = ?,
          payment_channel = ?,
          gateway_payment_id = ?,
          transaction_id = ?,
          gateway_signature = ?,
          receipt_number = ?,
          failure_reason = '',
          updated_at = ?
      WHERE id = ?
    `).run(effectiveMethod, channel, params.gatewayPaymentId, params.gatewayPaymentId, params.gatewaySignature, receiptNo, now, ride.id);

    db.exec('COMMIT');
    const updated = db.prepare('SELECT * FROM rides WHERE id = ?').get(ride.id) as Record<string, SQLInputValue>;
    const notif = createNotification(
      String(ride.customer_id),
      'ride_payment_verified',
      `Ride Payment Verified — ${ride.ride_code}`,
      `Payment of ₹${ride.final_fare} confirmed (${channel.toUpperCase()}). Receipt ${receiptNo}.`,
      'ride',
      String(ride.id)
    );
    emitToUser(String(ride.customer_id), 'notification', notif);
    emitToUser(String(ride.customer_id), 'ride_updated', { rideId: ride.id, paymentStatus: 'verified_paid' });
    emitToAdmins('ride_updated', { rideId: ride.id, paymentStatus: 'verified_paid' });
    return { ok: true, ride: updated, alreadyVerified: false };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

app.post('/api/rides/:id/razorpay/order', paymentLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const rzpState = getRazorpayState();
  if (rzpState.mode === 'live_locked') {
    res.status(403).json({
      error: 'Live Razorpay payments are locked until verified merchant credentials are approved (RAZORPAY_LIVE_APPROVED=true).',
      requiresConfig: 'RAZORPAY_LIVE_APPROVED',
    });
    return;
  }
  const rzp = rzpState.config;
  if (!rzp) {
    res.status(503).json({
      error: 'Razorpay Checkout requires RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server environment variables.',
      requiresConfig: 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET',
    });
    return;
  }
  const user = req.user!;
  const ride = db.prepare('SELECT * FROM rides WHERE id = ? AND customer_id = ?').get(req.params.id, user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }
  if (ride.status === 'Cancelled') {
    res.status(400).json({ error: 'Cancelled ride cannot be paid.' });
    return;
  }
  if (ride.payment_status === 'verified_paid') {
    res.status(409).json({ error: `Duplicate payment prevented: ride ${ride.ride_code} is already paid.` });
    return;
  }
  const totalPaise = Math.round(Number(ride.final_fare) * 100);
  if (!Number.isFinite(totalPaise) || totalPaise <= 0) {
    res.status(400).json({ error: 'Invalid ride fare amount.' });
    return;
  }
  const { preferredMethod } = (req.body || {}) as { preferredMethod?: 'upi' | 'razorpay' };
  const channel: 'upi' | 'razorpay' = preferredMethod === 'upi' ? 'upi' : 'razorpay';
  const { keyId, keySecret, mode } = rzp;

  if (ride.gateway_order_id && ride.payment_status === 'awaiting_payment' && ride.gateway_mode === mode) {
    db.prepare('UPDATE rides SET payment_method = ?, payment_channel = ?, updated_at = ? WHERE id = ?').run(
      channel,
      channel,
      new Date().toISOString(),
      ride.id
    );
    res.json({
      orderId: ride.gateway_order_id,
      amount: totalPaise,
      currency: 'INR',
      keyId,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
      reusedOrder: true,
    });
    return;
  }

  try {
    let rzpOrder: { id: string; amount: number; currency: string };
    if (rzp.isSandboxSimulated) {
      rzpOrder = {
        id: `order_test_${crypto.randomBytes(7).toString('hex')}`,
        amount: totalPaise,
        currency: 'INR',
      };
    } else {
      const authB64 = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: `Basic ${authB64}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: totalPaise,
          currency: 'INR',
          receipt: String(ride.ride_code).slice(0, 40),
          payment_capture: 1,
          notes: {
            kind: 'ride',
            ride_id: String(ride.id),
            ride_code: String(ride.ride_code),
            customer_id: user.id,
            preferred_method: channel,
            mode,
          },
        }),
      });
      if (!rzpRes.ok) {
        res.status(502).json({ error: 'Could not create Razorpay payment order for this ride.' });
        return;
      }
      rzpOrder = (await rzpRes.json()) as { id: string; amount: number; currency: string };
    }
    db.prepare(`
      UPDATE rides
      SET payment_method = ?, payment_channel = ?, gateway_mode = ?, payment_status = 'awaiting_payment', gateway_order_id = ?, updated_at = ?
      WHERE id = ?
    `).run(channel, channel, mode, rzpOrder.id, new Date().toISOString(), ride.id);

    res.json({
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
    });
  } catch {
    res.status(502).json({ error: 'Failed to reach Razorpay API.' });
  }
});

app.post('/api/rides/:id/razorpay/verify', paymentLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const rzp = getConfiguredRazorpay();
  if (!rzp) {
    res.status(503).json({ error: 'Razorpay credentials are not configured or live mode is not approved.' });
    return;
  }
  const user = req.user!;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, preferredMethod } = (req.body || {}) as Record<string, string>;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    res.status(400).json({ error: 'Missing Razorpay verification fields.' });
    return;
  }
  const ride = db
    .prepare('SELECT * FROM rides WHERE id = ? AND gateway_order_id = ?')
    .get(req.params.id, razorpay_order_id) as Record<string, SQLInputValue> | undefined;
  if (!ride || (ride.customer_id !== user.id && user.role !== 'admin')) {
    res.status(404).json({ error: 'Ride payment order not found.' });
    return;
  }
  if (!verifyRazorpayHmacSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, rzp.keySecret)) {
    db.prepare(
      "UPDATE rides SET payment_status = CASE WHEN payment_status = 'verified_paid' THEN 'verified_paid' ELSE 'failed' END, failure_reason = 'Invalid gateway HMAC signature rejected by server', updated_at = ? WHERE id = ?"
    ).run(new Date().toISOString(), ride.id);
    res.status(400).json({ error: 'Invalid payment gateway signature.' });
    return;
  }
  let channel = preferredMethod === 'upi' ? 'upi' : String(ride.payment_channel || 'razorpay');
  if (!rzp.isSandboxSimulated) try {
    const authB64 = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
    const rpRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
      method: 'GET',
      headers: { Authorization: `Basic ${authB64}` },
    });
    if (rpRes.ok) {
      const rpPay = (await rpRes.json()) as { amount?: number; currency?: string; status?: string; method?: string; order_id?: string };
      if (rpPay.order_id && rpPay.order_id !== razorpay_order_id) {
        res.status(400).json({ error: 'Razorpay payment order mismatch.' });
        return;
      }
      if (rpPay.currency && rpPay.currency.toUpperCase() !== 'INR') {
        res.status(400).json({ error: 'Only INR currency payments are accepted.' });
        return;
      }
      if (typeof rpPay.amount === 'number' && rpPay.amount < Math.round(Number(ride.final_fare) * 100)) {
        res.status(400).json({ error: 'Paid amount is less than ride fare.' });
        return;
      }
      if (rpPay.status === 'failed' || rpPay.status === 'refunded') {
        res.status(400).json({ error: `Gateway reported payment ${rpPay.status}.` });
        return;
      }
      if (rpPay.method) channel = rpPay.method.toLowerCase();
    }
  } catch {
    // HMAC verified
  }
  const finalized = finalizeVerifiedRidePayment({
    rideId: String(ride.id),
    gatewayPaymentId: razorpay_payment_id,
    gatewaySignature: razorpay_signature,
    paymentChannel: channel,
  });
  if (!finalized.ok) {
    res.status(finalized.status).json({ error: finalized.error });
    return;
  }
  res.json({ ride: finalized.ride, alreadyVerified: finalized.alreadyVerified });
});

app.post('/api/rides/:id/razorpay/failed', paymentLimiter, requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { orderId, paymentId, reason } = (req.body || {}) as { orderId?: string; paymentId?: string; reason?: string };
  const ride = db
    .prepare('SELECT * FROM rides WHERE id = ? AND customer_id = ?')
    .get(req.params.id, user.id) as Record<string, SQLInputValue> | undefined;
  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }
  if (ride.payment_status === 'verified_paid') {
    res.json({ ride });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE rides
    SET payment_status = 'failed',
        gateway_order_id = COALESCE(NULLIF(?, ''), gateway_order_id),
        gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
        transaction_id = COALESCE(NULLIF(?, ''), transaction_id),
        failure_reason = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    typeof orderId === 'string' ? orderId.trim() : '',
    typeof paymentId === 'string' ? paymentId.trim() : '',
    typeof paymentId === 'string' ? paymentId.trim() : '',
    typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 260) : 'Checkout cancelled or failed.',
    now,
    ride.id
  );
  res.json({ ride: db.prepare('SELECT * FROM rides WHERE id = ?').get(ride.id) });
});

app.get('/api/shop/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows =
    isAdminUser(user)
      ? (db
          .prepare(
            `SELECT o.*, u.full_name as customer_name, u.mobile as customer_mobile
             FROM shop_orders o JOIN users u ON u.id = o.customer_id
             ORDER BY o.created_at DESC`
          )
          .all() as Array<Record<string, SQLInputValue>>)
      : (db
          .prepare('SELECT * FROM shop_orders WHERE customer_id = ? ORDER BY created_at DESC')
          .all(user.id) as Array<Record<string, SQLInputValue>>);
  res.json({ orders: rows.map(formatShopOrderRow) });
});

app.post('/api/shop/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const {
    orderType,
    items,
    customItemTitle,
    customItemDetails,
    estimatedBudget,
    deliveryAddress,
    state,
    district,
    pinCode,
    lat,
    lng,
    contactMobile,
    paymentMethod,
    couponCode,
  } = (req.body || {}) as {
    orderType?: 'catalog' | 'custom';
    items?: Array<{ productId: string; quantity: number }>;
    customItemTitle?: string;
    customItemDetails?: string;
    estimatedBudget?: number;
    deliveryAddress?: string;
    state?: string;
    district?: string;
    pinCode?: string;
    lat?: number | null;
    lng?: number | null;
    contactMobile?: string;
    paymentMethod?: 'cod' | 'upi' | 'razorpay';
    couponCode?: string;
  };

  const cleanAddress = typeof deliveryAddress === 'string' ? deliveryAddress.trim().slice(0, 260) : '';
  if (cleanAddress.length < 5) {
    res.status(400).json({ error: 'Please provide a complete delivery address (at least 5 characters).' });
    return;
  }

  const kind: 'catalog' | 'custom' = orderType === 'custom' ? 'custom' : 'catalog';
  const method: 'cod' | 'upi' | 'razorpay' = paymentMethod === 'upi' || paymentMethod === 'razorpay' ? paymentMethod : 'cod';

  let orderItems: Array<{ productId: string; name: string; unit: string; price: number; quantity: number; sellerId?: string | null }> = [];
  let subtotalAmount = 0;
  let deliveryFee = 30;
  let totalAmount = 0;
  let cleanCustomTitle = '';
  let cleanCustomDetails = '';
  let primarySellerId: string | null = null;
  const sellerIdsSet = new Set<string>();

  if (kind === 'catalog') {
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty. Add at least one item to place an order.' });
      return;
    }
    const productStmt = db.prepare('SELECT id, seller_id, name, unit, price, stock_qty, is_active FROM shop_products WHERE id = ? AND is_active = 1');
    for (const rawItem of items.slice(0, 30)) {
      const qty = Math.floor(Number(rawItem?.quantity));
      if (!rawItem?.productId || !Number.isFinite(qty) || qty < 1 || qty > 50) {
        res.status(400).json({ error: 'Invalid item quantity (allowed 1–50 per item).' });
        return;
      }
      const prod = productStmt.get(String(rawItem.productId)) as
        | { id: string; seller_id: string | null; name: string; unit: string; price: number; stock_qty: number; is_active: number }
        | undefined;
      if (!prod) {
        res.status(404).json({ error: `Product not available: ${rawItem.productId}` });
        return;
      }
      if (prod.stock_qty < qty) {
        res.status(400).json({ error: `Only ${prod.stock_qty} unit(s) left in stock for ${prod.name}.` });
        return;
      }
      if (prod.seller_id) {
        sellerIdsSet.add(prod.seller_id);
        if (!primarySellerId) primarySellerId = prod.seller_id;
      }
      const linePrice = Math.round(Number(prod.price) * 100) / 100;
      subtotalAmount += linePrice * qty;
      orderItems.push({
        productId: prod.id,
        name: prod.name,
        unit: prod.unit,
        price: linePrice,
        quantity: qty,
        sellerId: prod.seller_id || null,
      });
    }
    deliveryFee = subtotalAmount >= 499 ? 0 : 30;
  } else {
    cleanCustomTitle = typeof customItemTitle === 'string' ? customItemTitle.trim().slice(0, 140) : '';
    cleanCustomDetails = typeof customItemDetails === 'string' ? customItemDetails.trim().slice(0, 500) : '';
    if (cleanCustomTitle.length < 2) {
      res.status(400).json({ error: 'Please write what item(s) you want delivered.' });
      return;
    }
    const budgetNum = typeof estimatedBudget === 'number' && Number.isFinite(estimatedBudget) && estimatedBudget > 0 ? Math.min(250000, Math.round(estimatedBudget)) : 0;
    subtotalAmount = budgetNum;
    deliveryFee = budgetNum >= 499 ? 0 : 30;
    if ((method === 'upi' || method === 'razorpay') && budgetNum + deliveryFee <= 0) {
      res.status(400).json({
        error: 'Enter an estimated item budget to pay online right away, or choose Cash on Delivery and pay after store confirmation.',
      });
      return;
    }
  }

  let appliedCouponCode = '';
  let couponDiscount = 0;
  if (typeof couponCode === 'string' && couponCode.trim()) {
    if (subtotalAmount <= 0) {
      res.status(400).json({ error: 'Add an item price/budget before applying a coupon code.' });
      return;
    }
    const couponCheck = resolveCouponDiscount(couponCode, subtotalAmount);
    if (!couponCheck.valid) {
      res.status(400).json({ error: couponCheck.reason || 'Coupon code is not valid for this order.' });
      return;
    }
    appliedCouponCode = couponCheck.code;
    couponDiscount = couponCheck.discount;
  }

  totalAmount =
    kind === 'catalog' || subtotalAmount > 0
      ? Math.max(0, Math.round((subtotalAmount - couponDiscount + deliveryFee) * 100) / 100)
      : 0;

  // Prevent rapid duplicate shop submissions within 15 seconds
  const fifteenSecAgo = new Date(Date.now() - 15000).toISOString();
  const recentDup = db
    .prepare(
      "SELECT order_code FROM shop_orders WHERE customer_id = ? AND order_type = ? AND total_amount = ? AND delivery_address = ? AND created_at > ? AND order_status != 'Cancelled' LIMIT 1"
    )
    .get(user.id, kind, totalAmount, cleanAddress, fifteenSecAgo) as { order_code: string } | undefined;
  if (recentDup) {
    res.status(409).json({
      error: `Duplicate order prevented: order ${recentDup.order_code} was just placed for this address.`,
    });
    return;
  }

  const now = new Date().toISOString();
  const id = newId('shp');
  const orderCode = `SHP-${String(crypto.randomInt(100000, 999999))}`;
  const initialPaymentStatus = method === 'cod' ? 'cod_pending' : 'awaiting_payment';

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      INSERT INTO shop_orders (
        id, order_code, customer_id, seller_id, order_type, items_json, custom_item_title, custom_item_details,
        delivery_address, state, district, pin_code, lat, lng, contact_mobile,
        delivery_fee, subtotal_amount, coupon_code, coupon_discount, total_amount, payment_method, payment_channel, gateway_mode,
        payment_status, order_status, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Placed', ?, ?)
    `).run(
      id,
      orderCode,
      user.id,
      primarySellerId,
      kind,
      JSON.stringify(orderItems),
      cleanCustomTitle,
      cleanCustomDetails,
      cleanAddress,
      typeof state === 'string' ? state.trim().slice(0, 60) : user.state || '',
      typeof district === 'string' ? district.trim().slice(0, 60) : user.district || '',
      typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : user.pin_code || '',
      typeof lat === 'number' && Number.isFinite(lat) ? lat : null,
      typeof lng === 'number' && Number.isFinite(lng) ? lng : null,
      typeof contactMobile === 'string' && contactMobile.trim() ? contactMobile.trim().slice(0, 20) : user.mobile || '',
      deliveryFee,
      subtotalAmount,
      appliedCouponCode,
      couponDiscount,
      totalAmount,
      method,
      method === 'cod' ? 'cod' : method,
      getCurrentAppMode(),
      initialPaymentStatus,
      now,
      now
    );

    if (kind === 'catalog') {
      const decStock = db.prepare('UPDATE shop_products SET stock_qty = MAX(0, stock_qty - ?), updated_at = ? WHERE id = ?');
      for (const item of orderItems) {
        decStock.run(item.quantity, now, item.productId);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(id) as Record<string, SQLInputValue>;
  const adminUsers = db.prepare("SELECT id FROM users WHERE role = 'admin'").all() as Array<{ id: string }>;
  for (const adm of adminUsers) {
    const n = createNotification(
      adm.id,
      'shop_order_placed',
      `New Shop Order ${orderCode}`,
      kind === 'custom'
        ? `Custom request "${cleanCustomTitle}" from ${user.full_name} at ${cleanAddress}.`
        : `${orderItems.length} item(s) totaling ₹${totalAmount} (${method.toUpperCase()}).`,
      'admin',
      id
    );
    emitToUser(adm.id, 'notification', n);
  }
  for (const sId of sellerIdsSet) {
    const sellerUser = db.prepare('SELECT user_id FROM seller_profiles WHERE id = ?').get(sId) as { user_id: string } | undefined;
    if (sellerUser) {
      const sn = createNotification(
        sellerUser.user_id,
        'shop_order_placed',
        `New Shop Order ${orderCode}`,
        `${user.full_name} placed an order totaling ₹${totalAmount} (${method.toUpperCase()}).`,
        'seller_dashboard',
        id
      );
      emitToUser(sellerUser.user_id, 'notification', sn);
      emitToUser(sellerUser.user_id, 'shop_order_updated', { orderId: id, orderStatus: 'Placed' });
    }
  }
  emitToUser(user.id, 'shop_order_updated', { orderId: id, orderStatus: 'Placed' });
  emitToAdmins('shop_order_updated', { orderId: id, orderStatus: 'Placed' });

  res.status(201).json({ order: formatShopOrderRow(created) });
});

app.post('/api/shop/orders/:id/razorpay/order', paymentLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const rzpState = getRazorpayState();
  if (rzpState.mode === 'live_locked') {
    res.status(403).json({
      error: 'Live Razorpay payments are locked until verified merchant credentials are approved (RAZORPAY_LIVE_APPROVED=true).',
      requiresConfig: 'RAZORPAY_LIVE_APPROVED',
    });
    return;
  }
  const rzp = rzpState.config;
  if (!rzp) {
    res.status(503).json({
      error: 'Razorpay Checkout requires RAZORPAY_KEY_ID (rzp_test_*) and RAZORPAY_KEY_SECRET in server environment variables.',
      requiresConfig: 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET',
    });
    return;
  }

  const user = req.user!;
  const order = db.prepare('SELECT * FROM shop_orders WHERE id = ? AND customer_id = ?').get(req.params.id, user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!order) {
    res.status(404).json({ error: 'Shop order not found.' });
    return;
  }
  if (order.order_status === 'Cancelled') {
    res.status(400).json({ error: 'Cancelled order cannot be paid.' });
    return;
  }
  if (order.payment_status === 'verified_paid') {
    res.status(409).json({ error: `Duplicate payment prevented: order ${order.order_code} is already paid.` });
    return;
  }

  const totalPaise = Math.round(Number(order.total_amount) * 100);
  if (!Number.isFinite(totalPaise) || totalPaise <= 0) {
    res.status(400).json({ error: 'Final bill amount has not been set for this custom order yet.' });
    return;
  }

  const { preferredMethod } = (req.body || {}) as { preferredMethod?: 'upi' | 'razorpay' };
  const channel: 'upi' | 'razorpay' = preferredMethod === 'upi' ? 'upi' : 'razorpay';
  const { keyId, keySecret, mode } = rzp;

  if (order.gateway_order_id && order.payment_status === 'awaiting_payment' && order.gateway_mode === mode) {
    db.prepare('UPDATE shop_orders SET payment_method = ?, payment_channel = ?, updated_at = ? WHERE id = ?').run(
      channel,
      channel,
      new Date().toISOString(),
      order.id
    );
    res.json({
      orderId: order.gateway_order_id,
      amount: totalPaise,
      currency: 'INR',
      keyId,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
      reusedOrder: true,
    });
    return;
  }

  try {
    let rzpOrder: { id: string; amount: number; currency: string };
    if (rzp.isSandboxSimulated) {
      rzpOrder = {
        id: `order_test_${crypto.randomBytes(7).toString('hex')}`,
        amount: totalPaise,
        currency: 'INR',
      };
    } else {
      const authB64 = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: `Basic ${authB64}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: totalPaise,
          currency: 'INR',
          receipt: String(order.order_code).slice(0, 40),
          payment_capture: 1,
          notes: {
            kind: 'shop_order',
            shop_order_id: String(order.id),
            order_code: String(order.order_code),
            customer_id: user.id,
            preferred_method: channel,
            mode,
          },
        }),
      });
      if (!rzpRes.ok) {
        res.status(502).json({ error: 'Could not create Razorpay payment order for this shop order.' });
        return;
      }
      rzpOrder = (await rzpRes.json()) as { id: string; amount: number; currency: string };
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE shop_orders
      SET payment_method = ?, payment_channel = ?, gateway_mode = ?, payment_status = 'awaiting_payment', gateway_order_id = ?, updated_at = ?
      WHERE id = ?
    `).run(channel, channel, mode, rzpOrder.id, now, order.id);

    res.json({
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
    });
  } catch {
    res.status(502).json({ error: 'Failed to reach Razorpay API.' });
  }
});

app.post('/api/shop/orders/:id/razorpay/verify', paymentLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const rzp = getConfiguredRazorpay();
  if (!rzp) {
    res.status(503).json({ error: 'Razorpay credentials are not configured or live mode is not approved.' });
    return;
  }
  const user = req.user!;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, preferredMethod } = (req.body || {}) as Record<string, string>;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    res.status(400).json({ error: 'Missing Razorpay verification fields.' });
    return;
  }

  const order = db
    .prepare('SELECT * FROM shop_orders WHERE id = ? AND gateway_order_id = ?')
    .get(req.params.id, razorpay_order_id) as Record<string, SQLInputValue> | undefined;
  if (!order || (order.customer_id !== user.id && user.role !== 'admin')) {
    res.status(404).json({ error: 'Shop payment order not found.' });
    return;
  }

  if (!verifyRazorpayHmacSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, rzp.keySecret)) {
    db.prepare(
      "UPDATE shop_orders SET payment_status = CASE WHEN payment_status = 'verified_paid' THEN 'verified_paid' ELSE 'failed' END, failure_reason = 'Invalid gateway HMAC signature rejected by server', updated_at = ? WHERE id = ?"
    ).run(new Date().toISOString(), order.id);
    res.status(400).json({ error: 'Invalid payment gateway signature.' });
    return;
  }

  let channel = preferredMethod === 'upi' ? 'upi' : String(order.payment_channel || 'razorpay');
  if (!rzp.isSandboxSimulated) try {
    const authB64 = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
    const rpRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
      method: 'GET',
      headers: { Authorization: `Basic ${authB64}` },
    });
    if (rpRes.ok) {
      const rpPay = (await rpRes.json()) as { amount?: number; currency?: string; status?: string; method?: string; order_id?: string };
      if (rpPay.order_id && rpPay.order_id !== razorpay_order_id) {
        res.status(400).json({ error: 'Razorpay payment order mismatch.' });
        return;
      }
      if (rpPay.currency && rpPay.currency.toUpperCase() !== 'INR') {
        res.status(400).json({ error: 'Only INR currency payments are accepted.' });
        return;
      }
      if (typeof rpPay.amount === 'number' && rpPay.amount < Math.round(Number(order.total_amount) * 100)) {
        res.status(400).json({ error: 'Paid amount is less than shop order total.' });
        return;
      }
      if (rpPay.status === 'failed' || rpPay.status === 'refunded') {
        res.status(400).json({ error: `Gateway reported payment ${rpPay.status}.` });
        return;
      }
      if (rpPay.method) channel = rpPay.method.toLowerCase();
    }
  } catch {
    // HMAC already cryptographically verified
  }

  const finalized = finalizeVerifiedShopOrderPayment({
    orderId: String(order.id),
    gatewayPaymentId: razorpay_payment_id,
    gatewaySignature: razorpay_signature,
    paymentChannel: channel,
  });
  if (!finalized.ok) {
    res.status(finalized.status).json({ error: finalized.error });
    return;
  }
  res.json({ order: formatShopOrderRow(finalized.order), alreadyVerified: finalized.alreadyVerified });
});

app.post('/api/shop/orders/:id/razorpay/failed', paymentLimiter, requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { orderId, paymentId, reason } = (req.body || {}) as { orderId?: string; paymentId?: string; reason?: string };
  const shopOrder = db
    .prepare('SELECT * FROM shop_orders WHERE id = ? AND customer_id = ?')
    .get(req.params.id, user.id) as Record<string, SQLInputValue> | undefined;
  if (!shopOrder) {
    res.status(404).json({ error: 'Shop order not found.' });
    return;
  }
  if (shopOrder.payment_status === 'verified_paid') {
    res.json({ order: formatShopOrderRow(shopOrder) });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE shop_orders
    SET payment_status = 'failed',
        gateway_order_id = COALESCE(NULLIF(?, ''), gateway_order_id),
        gateway_payment_id = COALESCE(NULLIF(?, ''), gateway_payment_id),
        transaction_id = COALESCE(NULLIF(?, ''), transaction_id),
        failure_reason = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    typeof orderId === 'string' ? orderId.trim() : '',
    typeof paymentId === 'string' ? paymentId.trim() : '',
    typeof paymentId === 'string' ? paymentId.trim() : '',
    typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 260) : 'Checkout cancelled or failed.',
    now,
    shopOrder.id
  );
  res.json({ order: formatShopOrderRow(db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(shopOrder.id) as Record<string, SQLInputValue>) });
});

app.get('/api/admin/shop/orders', requireRole('admin'), (_req, res) => {
  const orders = db
    .prepare(
      `SELECT o.*, u.full_name as customer_name, u.mobile as customer_mobile
       FROM shop_orders o
       JOIN users u ON u.id = o.customer_id
       ORDER BY o.created_at DESC`
    )
    .all() as Array<Record<string, SQLInputValue>>;
  const products = db.prepare('SELECT * FROM shop_products ORDER BY sort_order ASC, created_at DESC').all();
  res.json({
    orders: orders.map(formatShopOrderRow),
    products,
  });
});

app.post('/api/admin/shop/products', requireRole('admin'), (req: AuthedRequest, res) => {
  const { name, nameHi, category, description, price, mrp, unit, stockQty, imageUrl } = (req.body || {}) as Record<string, unknown>;
  if (typeof name !== 'string' || name.trim().length < 2 || typeof category !== 'string' || !category.trim()) {
    res.status(400).json({ error: 'Product name and category are required.' });
    return;
  }
  const numPrice = Number(price);
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    res.status(400).json({ error: 'Price must be greater than zero.' });
    return;
  }
  const numMrp = Number(mrp) > numPrice ? Number(mrp) : numPrice;
  const numStock = Math.max(0, Math.floor(Number(stockQty) || 50));
  const now = new Date().toISOString();
  const id = newId('prod');
  const safeImg =
    typeof imageUrl === 'string' && imageUrl.trim().startsWith('/')
      ? imageUrl.trim().slice(0, 240)
      : '/src/assets/images/brand_hero_marketplace_1795840803226.jpg';

  db.prepare(`
    INSERT INTO shop_products (id, name, name_hi, category, description, price, mrp, unit, image_url, stock_qty, is_active, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 99, ?, ?)
  `).run(
    id,
    name.trim().slice(0, 120),
    typeof nameHi === 'string' ? nameHi.trim().slice(0, 120) : '',
    category.trim().slice(0, 60),
    typeof description === 'string' ? description.trim().slice(0, 400) : '',
    Math.round(numPrice * 100) / 100,
    Math.round(numMrp * 100) / 100,
    typeof unit === 'string' && unit.trim() ? unit.trim().slice(0, 40) : '1 unit',
    safeImg,
    numStock,
    now,
    now
  );
  res.status(201).json({ product: db.prepare('SELECT * FROM shop_products WHERE id = ?').get(id) });
});

app.delete('/api/admin/shop/products/:id', requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM shop_products WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.patch('/api/admin/shop/orders/:id/status', requireRole('admin'), (req: AuthedRequest, res) => {
  const { orderStatus, quotedTotalAmount } = (req.body || {}) as {
    orderStatus?: 'Placed' | 'Confirmed' | 'Packed' | 'Out for Delivery' | 'Delivered' | 'Cancelled';
    quotedTotalAmount?: number;
  };
  const order = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!order) {
    res.status(404).json({ error: 'Shop order not found.' });
    return;
  }

  const allowedStatuses = ['Placed', 'Confirmed', 'Packed', 'Out for Delivery', 'Delivered', 'Cancelled'];
  const nextStatus = orderStatus && allowedStatuses.includes(orderStatus) ? orderStatus : String(order.order_status);
  const now = new Date().toISOString();

  let nextTotal = Number(order.total_amount);
  let nextSub = Number(order.subtotal_amount);
  if (typeof quotedTotalAmount === 'number' && Number.isFinite(quotedTotalAmount) && quotedTotalAmount > 0) {
    if (order.payment_status === 'verified_paid') {
      res.status(400).json({ error: 'Cannot change total amount on an already paid order.' });
      return;
    }
    nextSub = Math.round(quotedTotalAmount);
    const fee = Number(order.delivery_fee || 0);
    nextTotal = nextSub + fee;
  }

  // Zero-fake payment policy: Admin can NEVER manually mark online/UPI orders as verified_paid.
  // Only Cash-on-Delivery (cod) settles on Confirmed Delivery.
  let nextPayStatus = String(order.payment_status);
  let nextReceipt = String(order.receipt_number || '');
  if (nextStatus === 'Delivered' && order.payment_method === 'cod' && order.payment_status === 'cod_pending') {
    nextPayStatus = 'verified_paid';
    if (!nextReceipt) nextReceipt = `SHP-COD-${String(crypto.randomInt(100000, 999999))}`;
  }

  db.prepare(`
    UPDATE shop_orders
    SET order_status = ?,
        subtotal_amount = ?,
        total_amount = ?,
        payment_status = ?,
        receipt_number = ?,
        updated_at = ?
    WHERE id = ?
  `).run(nextStatus, nextSub, nextTotal, nextPayStatus, nextReceipt, now, order.id);

  const notif = createNotification(
    order.customer_id as string,
    'shop_order_updated',
    `Shop Order ${order.order_code} — ${nextStatus}`,
    typeof quotedTotalAmount === 'number' && quotedTotalAmount > 0
      ? `Store confirmed bill ₹${nextTotal} for your custom order. You can track or pay online in Shop Orders.`
      : `Your order status is now "${nextStatus}".`,
    'shop',
    String(order.id)
  );
  emitToUser(order.customer_id as string, 'notification', notif);
  emitToUser(order.customer_id as string, 'shop_order_updated', { orderId: order.id, orderStatus: nextStatus });

  const updated = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(order.id) as Record<string, SQLInputValue>;
  res.json({ order: formatShopOrderRow(updated) });
});

// ==================== PHASE 5: SUPER-APP MODULES (SEARCH, QUOTES, OPEN REQUESTS) ====================

app.get('/api/search/universal', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  if (!q) {
    res.json({ products: [], services: [], workers: [], machines: [], resale: [], shops: [] });
    return;
  }
  const like = `%${q}%`;
  const products = db
    .prepare('SELECT id, name, name_hi, category, price, mrp, unit, image_url FROM shop_products WHERE is_active = 1 AND (lower(name) LIKE ? OR name_hi LIKE ? OR lower(category) LIKE ? OR lower(description) LIKE ?) LIMIT 8')
    .all(like, like, like, like);
  const services = db
    .prepare(`
      SELECT s.id, s.name, s.base_price_min, s.unit_label, s.image_url, c.name as category_name
      FROM services s JOIN categories c ON c.id = s.category_id
      WHERE lower(s.name) LIKE ? OR lower(s.description) LIKE ? OR lower(c.name) LIKE ?
      LIMIT 8
    `)
    .all(like, like, like);
  const workers = db
    .prepare(`
      SELECT wp.id, wp.user_id, u.full_name, wp.worker_category, wp.skills_json, wp.hourly_rate, wp.district, wp.state, wp.verification_status, u.avatar_url
      FROM worker_profiles wp JOIN users u ON u.id = wp.user_id
      WHERE u.status = 'active' AND (lower(u.full_name) LIKE ? OR lower(wp.skills_json) LIKE ? OR lower(wp.worker_category) LIKE ? OR lower(wp.district) LIKE ?)
      LIMIT 8
    `)
    .all(like, like, like, like);
  const machines = db
    .prepare(`
      SELECT id, machine_name, machine_type, hourly_rate, daily_rate, district, state, photos_json
      FROM machine_listings
      WHERE approval_status = 'approved' AND (lower(machine_name) LIKE ? OR lower(machine_type) LIKE ? OR lower(district) LIKE ?)
      LIMIT 6
    `)
    .all(like, like, like);
  const resale = db
    .prepare(`
      SELECT id, title, category, condition, price, district, state, photos_json
      FROM resale_listings
      WHERE status = 'active' AND (lower(title) LIKE ? OR lower(category) LIKE ? OR lower(description) LIKE ?)
      LIMIT 6
    `)
    .all(like, like, like);
  const shops = db
    .prepare(`
      SELECT s.id, s.shop_name, s.category, s.district, s.state, s.shop_image_url, s.verification_status
      FROM seller_profiles s JOIN users u ON u.id = s.user_id
      WHERE u.status = 'active' AND (lower(s.shop_name) LIKE ? OR lower(s.category) LIKE ? OR lower(s.district) LIKE ?)
      LIMIT 6
    `)
    .all(like, like, like);

  res.json({ products, services, workers, machines, resale, shops });
});

app.get('/api/smart-quotes', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM smart_quotes WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(req.user!.id) as Array<Record<string, SQLInputValue>>;
  res.json({
    quotes: rows.map((r) => ({
      id: r.id,
      category: r.category,
      title: r.title,
      items: (() => {
        try {
          return JSON.parse(String(r.items_json || '[]'));
        } catch {
          return [];
        }
      })(),
      labor_cost: Number(r.labor_cost || 0),
      parts_cost: Number(r.parts_cost || 0),
      total_estimate: Number(r.total_estimate || 0),
      ai_summary: String(r.ai_summary || ''),
      source: String(r.source || 'rule'),
      created_at: String(r.created_at),
    })),
  });
});

app.post('/api/smart-quotes', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { category, title, urgency, issueScope, includeParts } = (req.body || {}) as {
    category?: string;
    title?: string;
    urgency?: 'standard' | 'same_day' | 'emergency';
    issueScope?: 'minor' | 'moderate' | 'major';
    includeParts?: boolean;
  };
  if (typeof category !== 'string' || !category.trim() || typeof title !== 'string' || title.trim().length < 3) {
    res.status(400).json({ error: 'Service category and issue description are required.' });
    return;
  }

  const baseRates: Record<string, { visit: number; labor: number; part: number }> = {
    'Mobile Repair': { visit: 149, labor: 350, part: 950 },
    'Laptop & Computer Repair': { visit: 199, labor: 450, part: 1400 },
    'AC & Refrigerator Repair': { visit: 249, labor: 550, part: 1650 },
    'TV & Appliance Repair': { visit: 199, labor: 420, part: 1100 },
    Electrician: { visit: 149, labor: 300, part: 450 },
    Plumbing: { visit: 149, labor: 320, part: 500 },
    'Bike & Car Repair': { visit: 199, labor: 450, part: 1200 },
    Carpenter: { visit: 179, labor: 400, part: 650 },
    Painting: { visit: 199, labor: 750, part: 1100 },
    Cleaning: { visit: 149, labor: 499, part: 150 },
  };
  const cfg = baseRates[category.trim()] || { visit: 149, labor: 399, part: 600 };
  const scopeMult = issueScope === 'major' ? 1.85 : issueScope === 'moderate' ? 1.3 : 1.0;
  const urgencyFee = urgency === 'emergency' ? 200 : urgency === 'same_day' ? 99 : 0;
  const visitFee = cfg.visit;
  const laborWork = Math.round(cfg.labor * scopeMult);
  const partsCost = includeParts === false ? 0 : Math.round(cfg.part * (issueScope === 'major' ? 1.6 : issueScope === 'moderate' ? 1.0 : 0.45));
  const laborCost = visitFee + laborWork + urgencyFee;
  const totalEstimate = laborCost + partsCost;

  const items = [
    { label: 'Doorstep Inspection & Diagnostic Visit', amount: visitFee },
    { label: `${category.trim()} Skilled Labor (${issueScope || 'minor'})`, amount: laborWork },
    ...(urgencyFee > 0 ? [{ label: `Priority Slot (${urgency})`, amount: urgencyFee }] : []),
    ...(partsCost > 0 ? [{ label: 'Estimated Replacement Parts / Consumables', amount: partsCost }] : []),
  ];

  const summary = `${category.trim()} transparent estimate: ₹${laborCost} labor + ₹${partsCost} parts = ₹${totalEstimate} total. Final repair parts require your approval before fitting.`;
  const source = 'rule';

  const id = newId('sq');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO smart_quotes (id, user_id, category, title, items_json, labor_cost, parts_cost, total_estimate, ai_summary, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, user.id, category.trim(), title.trim().slice(0, 180), JSON.stringify(items), laborCost, partsCost, totalEstimate, summary, source, now);

  res.status(201).json({
    quote: {
      id,
      category: category.trim(),
      title: title.trim().slice(0, 180),
      items,
      labor_cost: laborCost,
      parts_cost: partsCost,
      total_estimate: totalEstimate,
      ai_summary: summary,
      source,
      created_at: now,
    },
  });
});

app.get('/api/open-requests', (req, res) => {
  const user = getUserFromRequest(req);
  const mineOnly = req.query.mine === '1';
  const rows = db
    .prepare(`
      SELECT r.*, u.full_name as customer_name,
        (SELECT COUNT(*) FROM open_request_bids b WHERE b.request_id = r.id) as bids_count
      FROM open_requests r
      JOIN users u ON u.id = r.customer_id
      ${mineOnly && user ? 'WHERE r.customer_id = ?' : "WHERE r.status IN ('open','awarded')"}
      ORDER BY r.created_at DESC LIMIT 50
    `)
    .all(...(mineOnly && user ? [user.id] : [])) as Array<Record<string, SQLInputValue>>;

  const formatted = rows.map((r) => {
    const bids = db
      .prepare('SELECT * FROM open_request_bids WHERE request_id = ? ORDER BY amount ASC, created_at DESC')
      .all(String(r.id));
    return {
      ...r,
      photos: (() => {
        try {
          return JSON.parse(String(r.photos_json || '[]'));
        } catch {
          return [];
        }
      })(),
      bids,
    };
  });
  res.json({ requests: formatted });
});

app.post('/api/open-requests', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { category, title, description, budgetMin, budgetMax, preferredDate, address, state, district, pinCode, photos } =
    (req.body || {}) as Record<string, unknown>;
  if (typeof title !== 'string' || title.trim().length < 4 || typeof description !== 'string' || description.trim().length < 5) {
    res.status(400).json({ error: 'Title and clear requirement description are required.' });
    return;
  }
  const cleanAddr = typeof address === 'string' && address.trim() ? address.trim() : user.address || `${user.district || 'India'}`;
  const bMin = Math.max(50, Number(budgetMin) || 300);
  const bMax = Math.max(bMin, Number(budgetMax) || bMin + 500);
  const id = newId('orq');
  const code = `REQ-${crypto.randomInt(100000, 999999)}`;
  const now = new Date().toISOString();
  const cleanPhotos = Array.isArray(photos) ? photos.filter((p): p is string => typeof p === 'string').slice(0, 4) : [];

  db.prepare(`
    INSERT INTO open_requests (
      id, request_code, customer_id, category, title, description, budget_min, budget_max,
      preferred_date, address, state, district, pin_code, photos_json, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
  `).run(
    id,
    code,
    user.id,
    typeof category === 'string' && category.trim() ? category.trim().slice(0, 80) : 'Home Maintenance',
    title.trim().slice(0, 140),
    description.trim().slice(0, 1200),
    bMin,
    bMax,
    typeof preferredDate === 'string' ? preferredDate.trim().slice(0, 30) : '',
    cleanAddr.slice(0, 240),
    typeof state === 'string' ? state.trim() : user.state || '',
    typeof district === 'string' ? district.trim() : user.district || '',
    typeof pinCode === 'string' ? pinCode.trim() : user.pin_code || '',
    JSON.stringify(cleanPhotos),
    now,
    now
  );

  const created = db.prepare('SELECT * FROM open_requests WHERE id = ?').get(id) as Record<string, SQLInputValue>;
  res.status(201).json({ request: { ...created, photos: cleanPhotos, bids: [], bids_count: 0 } });
});

app.post('/api/open-requests/:id/bids', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  if (!isWorkerLikeRole(user.role) && user.role !== 'seller' && user.role !== 'machine_owner' && user.role !== 'admin') {
    res.status(403).json({ error: 'Only registered BIR partners (Workers, Technicians, Sellers, Machine Owners) can submit bids.' });
    return;
  }
  const openReq = db.prepare('SELECT * FROM open_requests WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!openReq || openReq.status !== 'open') {
    res.status(400).json({ error: 'Open request is closed or unavailable.' });
    return;
  }
  if (openReq.customer_id === user.id) {
    res.status(400).json({ error: 'You cannot bid on your own open request.' });
    return;
  }
  const { amount, estimatedTime, message } = (req.body || {}) as { amount?: number; estimatedTime?: string; message?: string };
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    res.status(400).json({ error: 'Enter a valid bid amount in ₹.' });
    return;
  }
  const bidId = newId('bid');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO open_request_bids (id, request_id, bidder_user_id, bidder_role, bidder_name, amount, estimated_time, message, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(
    bidId,
    openReq.id,
    user.id,
    user.role,
    user.full_name,
    Math.round(numAmount),
    typeof estimatedTime === 'string' && estimatedTime.trim() ? estimatedTime.trim().slice(0, 60) : 'Same day',
    typeof message === 'string' ? message.trim().slice(0, 500) : '',
    now
  );

  const n = createNotification(
    String(openReq.customer_id),
    'open_request_bid',
    `New Bid ₹${Math.round(numAmount)} on ${openReq.request_code}`,
    `${user.full_name} offered ₹${Math.round(numAmount)} (${typeof estimatedTime === 'string' && estimatedTime.trim() ? estimatedTime.trim() : 'Same day'}).`,
    'super_hub',
    String(openReq.id)
  );
  emitToUser(String(openReq.customer_id), 'notification', n);
  res.status(201).json({ bid: db.prepare('SELECT * FROM open_request_bids WHERE id = ?').get(bidId) });
});

app.post('/api/open-requests/:id/award', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const openReq = db.prepare('SELECT * FROM open_requests WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!openReq || (openReq.customer_id !== user.id && user.role !== 'admin')) {
    res.status(403).json({ error: 'Not authorized to award this request.' });
    return;
  }
  const { bidId } = (req.body || {}) as { bidId?: string };
  const bid = db.prepare('SELECT * FROM open_request_bids WHERE id = ? AND request_id = ?').get(String(bidId || ''), openReq.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!bid) {
    res.status(404).json({ error: 'Selected bid not found.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE open_request_bids SET status = CASE WHEN id = ? THEN 'accepted' ELSE 'rejected' END WHERE request_id = ?").run(bid.id, openReq.id);
  db.prepare("UPDATE open_requests SET status = 'awarded', awarded_bid_id = ?, updated_at = ? WHERE id = ?").run(bid.id, now, openReq.id);
  const n = createNotification(
    String(bid.bidder_user_id),
    'open_request_awarded',
    `Bid Accepted — ${openReq.request_code}`,
    `Customer accepted your ₹${bid.amount} bid for "${openReq.title}".`,
    'super_hub',
    String(openReq.id)
  );
  emitToUser(String(bid.bidder_user_id), 'notification', n);
  res.json({ ok: true, awardedBidId: bid.id });
});

app.get('/api/trust-score/:userId', (req, res) => {
  const targetUser = db
    .prepare('SELECT id, role, mobile_verified, status FROM users WHERE id = ?')
    .get(req.params.userId) as { id: string; role: string; mobile_verified: number; status: string } | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const verifiedDoc = db.prepare("SELECT COUNT(*) as c FROM documents WHERE user_id = ? AND status = 'verified'").get(targetUser.id) as { c: number };
  const wp = db.prepare('SELECT verification_status, rating_avg, review_count, completed_jobs FROM worker_profiles WHERE user_id = ?').get(targetUser.id) as
    | { verification_status: string; rating_avg: number; review_count: number; completed_jobs: number }
    | undefined;
  const sp = db.prepare('SELECT verification_status, rating_avg, review_count FROM seller_profiles WHERE user_id = ?').get(targetUser.id) as
    | { verification_status: string; rating_avg: number; review_count: number }
    | undefined;
  const mo = db.prepare('SELECT verification_status FROM machine_owners WHERE user_id = ?').get(targetUser.id) as
    | { verification_status: string }
    | undefined;

  const kycVerified =
    verifiedDoc.c > 0 ||
    wp?.verification_status === 'verified' ||
    sp?.verification_status === 'verified' ||
    mo?.verification_status === 'verified';
  const completedBookings = (db.prepare("SELECT COUNT(*) as c FROM bookings WHERE (customer_id = ? OR provider_user_id = ?) AND status = 'Completed'").get(targetUser.id, targetUser.id) as { c: number }).c;
  const completedShop = (db.prepare("SELECT COUNT(*) as c FROM shop_orders WHERE customer_id = ? AND order_status = 'Delivered'").get(targetUser.id) as { c: number }).c;
  const completedOrdersAndJobs = Math.max(completedBookings + completedShop, wp?.completed_jobs || 0);
  const disputes = (db.prepare('SELECT COUNT(*) as c FROM complaints WHERE against_user_id = ?').get(targetUser.id) as { c: number }).c;
  const averageRating = Number(wp?.rating_avg || sp?.rating_avg || 0);

  let score = 45;
  if (targetUser.mobile_verified === 1) score += 10;
  if (kycVerified) score += 20;
  score += Math.min(15, completedOrdersAndJobs * 3);
  if (averageRating >= 4) score += 10;
  else if (averageRating >= 3) score += 5;
  score = Math.max(10, Math.min(100, score - disputes * 12));

  const tier = score >= 85 ? 'BIR Elite' : score >= 70 ? 'Trusted' : score >= 55 ? 'Verified' : 'Starter';
  const badges: string[] = [];
  if (targetUser.mobile_verified === 1) badges.push('Verified Phone');
  if (kycVerified) badges.push('KYC Verified');
  if (completedOrdersAndJobs >= 5) badges.push('Experienced Partner');
  if (averageRating >= 4.5) badges.push('Top Rated');

  res.json({
    trustScore: {
      score,
      tier,
      kycVerified,
      completedOrdersAndJobs,
      averageRating,
      disputeCount: disputes,
      badges,
    },
  });
});

app.get('/api/price-watch', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM price_watches WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Array<Record<string, SQLInputValue>>;
  const now = new Date().toISOString();
  const refreshed = rows.map((row) => {
    let livePrice = Number(row.current_price || 0);
    if (row.target_type === 'shop_product') {
      const p = db.prepare('SELECT price FROM shop_products WHERE id = ?').get(String(row.target_id)) as { price: number } | undefined;
      if (p) livePrice = Number(p.price);
    } else if (row.target_type === 'service') {
      const s = db.prepare('SELECT base_price_min FROM services WHERE id = ?').get(String(row.target_id)) as { base_price_min: number } | undefined;
      if (s) livePrice = Number(s.base_price_min);
    } else if (row.target_type === 'resale') {
      const r = db.prepare('SELECT price FROM resale_listings WHERE id = ?').get(String(row.target_id)) as { price: number } | undefined;
      if (r) livePrice = Number(r.price);
    }
    const targetPrice = Number(row.target_price || 0);
    const nextStatus = livePrice <= targetPrice ? 'triggered' : row.status === 'paused' ? 'paused' : 'watching';
    db.prepare('UPDATE price_watches SET current_price = ?, status = ?, last_checked_at = ? WHERE id = ?').run(livePrice, nextStatus, now, row.id);
    return { ...row, current_price: livePrice, status: nextStatus, last_checked_at: now };
  });
  res.json({ watches: refreshed });
});

app.post('/api/price-watch', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { targetType, targetId, itemTitle, currentPrice, targetPrice } = (req.body || {}) as {
    targetType?: 'shop_product' | 'service' | 'resale';
    targetId?: string;
    itemTitle?: string;
    currentPrice?: number;
    targetPrice?: number;
  };
  if (!['shop_product', 'service', 'resale'].includes(String(targetType)) || !targetId || !itemTitle) {
    res.status(400).json({ error: 'Valid item and target price are required.' });
    return;
  }
  const cur = Math.max(1, Number(currentPrice) || 1);
  const tgt = Math.max(1, Number(targetPrice) || cur);
  const now = new Date().toISOString();
  const id = newId('pw');
  const status = cur <= tgt ? 'triggered' : 'watching';
  db.prepare(`
    INSERT INTO price_watches (id, user_id, target_type, target_id, item_title, current_price, target_price, status, last_checked_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, user.id, String(targetType), String(targetId), String(itemTitle).slice(0, 140), cur, tgt, status, now, now);
  res.status(201).json({ watch: db.prepare('SELECT * FROM price_watches WHERE id = ?').get(id) });
});

app.delete('/api/price-watch/:id', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM price_watches WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

app.get('/api/family', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  let group = db.prepare('SELECT * FROM family_groups WHERE owner_user_id = ?').get(user.id) as Record<string, SQLInputValue> | undefined;
  if (!group) {
    const memberLink = db
      .prepare('SELECT fg.* FROM family_groups fg JOIN family_members fm ON fm.group_id = fg.id WHERE fm.member_mobile = ? LIMIT 1')
      .get(user.mobile || '') as Record<string, SQLInputValue> | undefined;
    group = memberLink;
  }
  if (!group) {
    res.json({ family: null });
    return;
  }
  const members = db.prepare('SELECT * FROM family_members WHERE group_id = ? ORDER BY created_at ASC').all(String(group.id));
  res.json({ family: { ...group, members } });
});

app.post('/api/family', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { familyName, sharedBudget } = (req.body || {}) as { familyName?: string; sharedBudget?: number };
  const cleanName = typeof familyName === 'string' && familyName.trim() ? familyName.trim().slice(0, 80) : `${user.full_name.split(' ')[0]}'s Family`;
  const budget = Math.max(500, Math.min(200000, Number(sharedBudget) || 5000));
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM family_groups WHERE owner_user_id = ?').get(user.id) as Record<string, SQLInputValue> | undefined;
  if (existing) {
    db.prepare('UPDATE family_groups SET family_name = ?, shared_budget = ?, updated_at = ? WHERE id = ?').run(cleanName, budget, now, existing.id);
    const members = db.prepare('SELECT * FROM family_members WHERE group_id = ? ORDER BY created_at ASC').all(String(existing.id));
    res.json({ family: { ...db.prepare('SELECT * FROM family_groups WHERE id = ?').get(existing.id), members } });
    return;
  }
  const id = newId('fam');
  db.prepare(`
    INSERT INTO family_groups (id, owner_user_id, family_name, shared_budget, wallet_balance, created_at, updated_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(id, user.id, cleanName, budget, now, now);
  res.status(201).json({ family: { ...db.prepare('SELECT * FROM family_groups WHERE id = ?').get(id), members: [] } });
});

app.post('/api/family/members', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const group = db.prepare('SELECT * FROM family_groups WHERE owner_user_id = ?').get(user.id) as Record<string, SQLInputValue> | undefined;
  if (!group) {
    res.status(404).json({ error: 'Create your Family Account first.' });
    return;
  }
  const { memberName, memberMobile, relationship, spendingLimit } = (req.body || {}) as {
    memberName?: string;
    memberMobile?: string;
    relationship?: string;
    spendingLimit?: number;
  };
  const digits = String(memberMobile || '').replace(/\D/g, '').slice(-10);
  if (typeof memberName !== 'string' || memberName.trim().length < 2 || digits.length < 10) {
    res.status(400).json({ error: 'Member name and valid 10-digit mobile number are required.' });
    return;
  }
  const linkedUser = db.prepare('SELECT id FROM users WHERE mobile LIKE ? LIMIT 1').get(`%${digits}`) as { id: string } | undefined;
  const id = newId('fmem');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO family_members (id, group_id, member_user_id, member_name, member_mobile, relationship, can_order, spending_limit, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'active', ?)
  `).run(
    id,
    group.id,
    linkedUser?.id || null,
    memberName.trim().slice(0, 80),
    `+91${digits}`,
    typeof relationship === 'string' && relationship.trim() ? relationship.trim().slice(0, 40) : 'Family',
    Math.max(100, Number(spendingLimit) || 1500),
    now
  );
  const members = db.prepare('SELECT * FROM family_members WHERE group_id = ? ORDER BY created_at ASC').all(String(group.id));
  res.status(201).json({ family: { ...group, members } });
});

app.patch('/api/family/members/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const group = db.prepare('SELECT * FROM family_groups WHERE owner_user_id = ?').get(user.id) as Record<string, SQLInputValue> | undefined;
  if (!group) {
    res.status(403).json({ error: 'Only the Family Account owner can update members.' });
    return;
  }
  const { status, spendingLimit } = (req.body || {}) as { status?: 'active' | 'paused'; spendingLimit?: number };
  db.prepare(`
    UPDATE family_members
    SET status = COALESCE(?, status),
        spending_limit = COALESCE(?, spending_limit)
    WHERE id = ? AND group_id = ?
  `).run(status === 'active' || status === 'paused' ? status : null, Number.isFinite(Number(spendingLimit)) ? Number(spendingLimit) : null, req.params.id, group.id);
  const members = db.prepare('SELECT * FROM family_members WHERE group_id = ? ORDER BY created_at ASC').all(String(group.id));
  res.json({ family: { ...group, members } });
});

app.get('/api/rewards', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  // Credit real points for verified completed bookings & shop orders not yet rewarded
  const completedBookings = db
    .prepare("SELECT id, booking_code, total_amount, created_at FROM bookings WHERE customer_id = ? AND status = 'Completed'")
    .all(user.id) as Array<{ id: string; booking_code: string; total_amount: number; created_at: string }>;
  const deliveredOrders = db
    .prepare("SELECT id, order_code, total_amount, created_at FROM shop_orders WHERE customer_id = ? AND order_status = 'Delivered'")
    .all(user.id) as Array<{ id: string; order_code: string; total_amount: number; created_at: string }>;

  const hasRefStmt = db.prepare("SELECT id FROM reward_transactions WHERE user_id = ? AND reference_id = ? AND txn_type = 'earn' LIMIT 1");
  const insStmt = db.prepare(`
    INSERT INTO reward_transactions (id, user_id, points, txn_type, title, reference_id, created_at)
    VALUES (?, ?, ?, 'earn', ?, ?, ?)
  `);
  for (const b of completedBookings) {
    if (!hasRefStmt.get(user.id, b.id)) {
      const pts = Math.max(10, Math.round(Number(b.total_amount || 0) * 0.05));
      insStmt.run(newId('rwt'), user.id, pts, `Completed Booking ${b.booking_code}`, b.id, new Date().toISOString());
    }
  }
  for (const o of deliveredOrders) {
    if (!hasRefStmt.get(user.id, o.id)) {
      const pts = Math.max(10, Math.round(Number(o.total_amount || 0) * 0.05));
      insStmt.run(newId('rwt'), user.id, pts, `Delivered Order ${o.order_code}`, o.id, new Date().toISOString());
    }
  }

  const transactions = db
    .prepare('SELECT * FROM reward_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(user.id) as Array<Record<string, SQLInputValue>>;
  const balance = transactions.reduce((sum, t) => sum + Number(t.points || 0), 0);
  res.json({ balance, rupeeEquivalent: Math.floor(balance / 4), transactions });
});

app.post('/api/rewards/redeem', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows = db.prepare('SELECT points FROM reward_transactions WHERE user_id = ?').all(user.id) as Array<{ points: number }>;
  const balance = rows.reduce((s, r) => s + Number(r.points || 0), 0);
  const { points } = (req.body || {}) as { points?: number };
  const ptsToUse = Math.max(100, Math.floor(Number(points) || 100));
  if (balance < ptsToUse) {
    res.status(400).json({ error: `Need at least ${ptsToUse} BIR Points (current balance: ${balance}).` });
    return;
  }
  const rupeeValue = Math.max(25, Math.round(ptsToUse / 4));
  const code = `BIRRW${crypto.randomInt(1000, 9999)}`;
  const id = newId('rwt');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO reward_transactions (id, user_id, points, txn_type, title, reference_id, created_at)
    VALUES (?, ?, ?, 'redeem', ?, ?, ?)
  `).run(id, user.id, -ptsToUse, `Redeemed ₹${rupeeValue} Voucher (${code})`, code, now);

  res.status(201).json({
    code,
    rupeeValue,
    pointsUsed: ptsToUse,
    remainingBalance: balance - ptsToUse,
  });
});

app.get('/api/tracking/one', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const bookings = db
    .prepare('SELECT id, booking_code, service_title, provider_name, status, total_amount, updated_at, created_at FROM bookings WHERE customer_id = ? OR provider_user_id = ? ORDER BY updated_at DESC LIMIT 30')
    .all(userId, userId) as Array<Record<string, SQLInputValue>>;
  const shopOrders = db
    .prepare('SELECT id, order_code, order_type, custom_item_title, delivery_address, order_status, payment_status, total_amount, updated_at, created_at FROM shop_orders WHERE customer_id = ? ORDER BY updated_at DESC LIMIT 30')
    .all(userId) as Array<Record<string, SQLInputValue>>;
  const rides = db
    .prepare('SELECT id, ride_code, vehicle_type, pickup_address, drop_address, status, payment_status, final_fare, ride_otp, updated_at, created_at FROM rides WHERE customer_id = ? OR driver_user_id = ? ORDER BY updated_at DESC LIMIT 30')
    .all(userId, userId) as Array<Record<string, SQLInputValue>>;
  const deliveries = db
    .prepare('SELECT id, tracking_code, parcel_title, pickup_address, drop_address, status, payment_status, fee, delivery_otp, updated_at, created_at FROM deliveries WHERE customer_id = ? OR partner_user_id = ? ORDER BY updated_at DESC LIMIT 30')
    .all(userId, userId) as Array<Record<string, SQLInputValue>>;
  const resaleOrders = db
    .prepare(`
      SELECT ro.id, ro.order_code, rl.title as listing_title, ro.order_status, ro.payment_status, ro.total_amount, ro.updated_at, ro.created_at
      FROM resale_orders ro JOIN resale_listings rl ON rl.id = ro.listing_id
      WHERE ro.buyer_user_id = ? OR ro.seller_user_id = ?
      ORDER BY ro.updated_at DESC LIMIT 30
    `)
    .all(userId, userId) as Array<Record<string, SQLInputValue>>;

  const items = [
    ...bookings.map((b) => ({
      kind: 'booking',
      id: String(b.id),
      code: String(b.booking_code),
      title: String(b.service_title),
      subtitle: `Partner: ${String(b.provider_name || 'BIR Partner')}`,
      status: String(b.status),
      amount: Number(b.total_amount || 0),
      paymentStatus: 'booking',
      updatedAt: String(b.updated_at),
      createdAt: String(b.created_at),
    })),
    ...shopOrders.map((o) => ({
      kind: 'shop_order',
      id: String(o.id),
      code: String(o.order_code),
      title: o.order_type === 'custom' && o.custom_item_title ? String(o.custom_item_title) : `Shop Order ${String(o.order_code)}`,
      subtitle: String(o.delivery_address || ''),
      status: String(o.order_status),
      amount: Number(o.total_amount || 0),
      paymentStatus: String(o.payment_status || ''),
      updatedAt: String(o.updated_at),
      createdAt: String(o.created_at),
    })),
    ...rides.map((r) => ({
      kind: 'ride',
      id: String(r.id),
      code: String(r.ride_code),
      title: `${String(r.vehicle_type || '').toUpperCase()} Ride`,
      subtitle: `${String(r.pickup_address)} → ${String(r.drop_address)}`,
      status: String(r.status),
      amount: Number(r.final_fare || 0),
      paymentStatus: String(r.payment_status || ''),
      otp: String(r.ride_otp || ''),
      updatedAt: String(r.updated_at),
      createdAt: String(r.created_at),
    })),
    ...deliveries.map((d) => ({
      kind: 'delivery',
      id: String(d.id),
      code: String(d.tracking_code),
      title: `Parcel: ${String(d.parcel_title)}`,
      subtitle: `${String(d.pickup_address)} → ${String(d.drop_address)}`,
      status: String(d.status),
      amount: Number(d.fee || 0),
      paymentStatus: String(d.payment_status || ''),
      otp: String(d.delivery_otp || ''),
      updatedAt: String(d.updated_at),
      createdAt: String(d.created_at),
    })),
    ...resaleOrders.map((ro) => ({
      kind: 'resale_order',
      id: String(ro.id),
      code: String(ro.order_code),
      title: String(ro.listing_title || ro.order_code),
      subtitle: 'BIR Verified Resale Order',
      status: String(ro.order_status),
      amount: Number(ro.total_amount || 0),
      paymentStatus: String(ro.payment_status || ''),
      updatedAt: String(ro.updated_at),
      createdAt: String(ro.created_at),
    })),
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  res.json({ items });
});

// ==================== PARCEL DELIVERY MODULE ====================

function calculateDeliveryFee(distanceKm: number, weightKg: number): number {
  const safeDist = Math.max(1, Math.min(200, Number(distanceKm) || 4));
  const safeWeight = Math.max(0.5, Math.min(200, Number(weightKg) || 1));
  return Math.round(35 + safeDist * 10 + Math.max(0, safeWeight - 2) * 12);
}

app.get('/api/deliveries', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const isPartner = isWorkerLikeRole(user.role);
  let rows: Array<Record<string, SQLInputValue>> = [];
  if (isAdminUser(user)) {
    rows = db
      .prepare(`
        SELECT d.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
               pu.full_name as partner_name, pu.mobile as partner_mobile
        FROM deliveries d
        JOIN users cu ON cu.id = d.customer_id
        LEFT JOIN users pu ON pu.id = d.partner_user_id
        ORDER BY d.created_at DESC LIMIT 100
      `)
      .all() as Array<Record<string, SQLInputValue>>;
  } else if (isPartner) {
    rows = db
      .prepare(`
        SELECT d.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
               pu.full_name as partner_name, pu.mobile as partner_mobile
        FROM deliveries d
        JOIN users cu ON cu.id = d.customer_id
        LEFT JOIN users pu ON pu.id = d.partner_user_id
        WHERE d.customer_id = ? OR d.partner_user_id = ? OR d.status = 'Requested'
        ORDER BY d.created_at DESC LIMIT 100
      `)
      .all(user.id, user.id) as Array<Record<string, SQLInputValue>>;
  } else {
    rows = db
      .prepare(`
        SELECT d.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
               pu.full_name as partner_name, pu.mobile as partner_mobile
        FROM deliveries d
        JOIN users cu ON cu.id = d.customer_id
        LEFT JOIN users pu ON pu.id = d.partner_user_id
        WHERE d.customer_id = ?
        ORDER BY d.created_at DESC LIMIT 100
      `)
      .all(user.id) as Array<Record<string, SQLInputValue>>;
  }

  const sanitized = rows.map((r) => {
    const isCustomer = r.customer_id === user.id;
    const isAssignedPartner = r.partner_user_id === user.id;
    const isAdmin = isAdminUser(user);
    return {
      ...r,
      delivery_otp: isCustomer || isAdmin ? r.delivery_otp : '****',
      customer_mobile:
        isCustomer || isAssignedPartner || isAdmin
          ? r.customer_mobile
          : maskPhone(String(r.customer_mobile || '')),
      partner_mobile:
        r.partner_mobile && (isCustomer || isAssignedPartner || isAdmin)
          ? r.partner_mobile
          : r.partner_mobile
            ? maskPhone(String(r.partner_mobile))
            : null,
    };
  });
  res.json({ deliveries: sanitized });
});

app.post('/api/deliveries', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const {
    parcelTitle,
    parcelCategory,
    weightKg,
    pickupAddress,
    dropAddress,
    pickupLat,
    pickupLng,
    dropLat,
    dropLng,
    distanceKm,
    paymentMethod,
    recipientMobile,
    notes,
  } = (req.body || {}) as Record<string, unknown>;

  if (typeof parcelTitle !== 'string' || parcelTitle.trim().length < 2) {
    res.status(400).json({ error: 'Please enter what parcel you are sending.' });
    return;
  }
  if (typeof pickupAddress !== 'string' || pickupAddress.trim().length < 4 || typeof dropAddress !== 'string' || dropAddress.trim().length < 4) {
    res.status(400).json({ error: 'Valid pickup and drop addresses are required.' });
    return;
  }

  const safeDist = Math.max(1, Math.min(200, Number(distanceKm) || 4));
  const safeWeight = Math.max(0.5, Math.min(200, Number(weightKg) || 1));
  const fee = calculateDeliveryFee(safeDist, safeWeight);
  const etaMinutes = Math.max(12, Math.round(safeDist * 3.5) + 10);
  const method: 'cash' | 'upi' | 'razorpay' =
    paymentMethod === 'upi' || paymentMethod === 'razorpay' ? paymentMethod : 'cash';
  const id = newId('del');
  const trackingCode = `DEL-${crypto.randomInt(100000, 999999)}`;
  const deliveryOtp = String(crypto.randomInt(1000, 9999));
  const cleanRecipientMobile = typeof recipientMobile === 'string' ? recipientMobile.trim().slice(0, 20) : '';
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO deliveries (
      id, tracking_code, customer_id, partner_user_id, shop_order_id,
      parcel_title, parcel_category, weight_kg, pickup_address, drop_address,
      pickup_lat, pickup_lng, drop_lat, drop_lng, distance_km, fee,
      payment_method, payment_status, delivery_otp, status, notes, recipient_mobile, eta_minutes, created_at, updated_at
    ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Requested', ?, ?, ?, ?, ?)
  `).run(
    id,
    trackingCode,
    user.id,
    parcelTitle.trim().slice(0, 120),
    typeof parcelCategory === 'string' && parcelCategory.trim() ? parcelCategory.trim().slice(0, 60) : 'Documents & Packages',
    safeWeight,
    pickupAddress.trim().slice(0, 260),
    dropAddress.trim().slice(0, 260),
    typeof pickupLat === 'number' && Number.isFinite(pickupLat) ? pickupLat : null,
    typeof pickupLng === 'number' && Number.isFinite(pickupLng) ? pickupLng : null,
    typeof dropLat === 'number' && Number.isFinite(dropLat) ? dropLat : null,
    typeof dropLng === 'number' && Number.isFinite(dropLng) ? dropLng : null,
    safeDist,
    fee,
    method,
    method === 'cash' ? 'cash_pending_confirmation' : 'pending',
    deliveryOtp,
    typeof notes === 'string' ? notes.trim().slice(0, 300) : '',
    cleanRecipientMobile,
    etaMinutes,
    now,
    now
  );

  const partners = db
    .prepare(`
      SELECT u.id FROM users u
      JOIN worker_profiles wp ON wp.user_id = u.id
      WHERE u.role IN ('delivery_partner','worker','service_provider') AND u.status = 'active' AND wp.verification_status = 'verified' AND wp.is_available = 1
      LIMIT 25
    `)
    .all() as Array<{ id: string }>;
  for (const p of partners) {
    if (p.id === user.id) continue;
    const notif = createNotification(
      p.id,
      'delivery_requested',
      `New Parcel Job · ₹${fee} (${safeDist} km)`,
      `${parcelTitle.trim().slice(0, 60)}: ${pickupAddress.trim().slice(0, 50)} → ${dropAddress.trim().slice(0, 50)}`,
      'worker_dashboard',
      id
    );
    emitToUser(p.id, 'notification', notif);
  }
  emitToAdmins('delivery_updated', { deliveryId: id, trackingCode, status: 'Requested' });
  const delivery = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(id);
  res.status(201).json({ delivery });
});

app.patch('/api/deliveries/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { status, otp } = (req.body || {}) as {
    status?: 'Assigned' | 'Picked Up' | 'In Transit' | 'Delivered' | 'Cancelled';
    otp?: string;
  };
  const validStatuses = ['Assigned', 'Picked Up', 'In Transit', 'Delivered', 'Cancelled'];
  if (!status || !validStatuses.includes(status)) {
    res.status(400).json({ error: 'Invalid delivery status.' });
    return;
  }
  const delivery = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(req.params.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!delivery) {
    res.status(404).json({ error: 'Delivery job not found.' });
    return;
  }

  const isCustomer = delivery.customer_id === user.id;
  const isAdmin = isAdminUser(user);
  const isPartner = isWorkerLikeRole(user.role);

  if (isCustomer && !isAdmin) {
    if (status !== 'Cancelled' || delivery.status !== 'Requested') {
      res.status(403).json({ error: 'You can cancel a parcel only before a delivery partner picks it up.' });
      return;
    }
  } else if (isPartner && !isAdmin) {
    const wp = db.prepare('SELECT verification_status FROM worker_profiles WHERE user_id = ?').get(user.id) as
      | { verification_status: string }
      | undefined;
    if (!wp || wp.verification_status !== 'verified') {
      res.status(403).json({ error: 'Complete KYC verification before accepting or updating deliveries.', requiresKyc: true });
      return;
    }
    if (status === 'Assigned') {
      if (delivery.status !== 'Requested') {
        res.status(409).json({ error: 'This parcel job has already been assigned.' });
        return;
      }
    } else if (delivery.partner_user_id !== user.id) {
      res.status(403).json({ error: 'Only the assigned delivery partner can update this parcel.' });
      return;
    }
    if (status === 'Delivered') {
      if (!otp || String(otp).trim() !== String(delivery.delivery_otp)) {
        res.status(400).json({ error: 'Ask the recipient for the 4-digit Delivery OTP to complete delivery.' });
        return;
      }
    }
  } else if (!isAdmin) {
    res.status(403).json({ error: 'Not authorized to update this delivery.' });
    return;
  }

  const now = new Date().toISOString();
  const nextPartnerId = status === 'Assigned' && !delivery.partner_user_id ? user.id : delivery.partner_user_id;
  const nextPayStatus =
    status === 'Delivered' && delivery.payment_method === 'cash'
      ? 'verified_paid'
      : String(delivery.payment_status);

  if (status === 'Assigned') {
    const upd = db
      .prepare("UPDATE deliveries SET status = 'Assigned', partner_user_id = ?, updated_at = ? WHERE id = ? AND status = 'Requested'")
      .run(nextPartnerId, now, delivery.id);
    if (upd.changes === 0) {
      res.status(409).json({ error: 'Parcel job was already claimed by another partner.' });
      return;
    }
  } else {
    db.prepare('UPDATE deliveries SET status = ?, payment_status = ?, updated_at = ? WHERE id = ?').run(
      status,
      nextPayStatus,
      now,
      delivery.id
    );
    if (status === 'Delivered') {
      const existingReward = db
        .prepare("SELECT id FROM reward_transactions WHERE user_id = ? AND reference_id = ? AND txn_type = 'earn' LIMIT 1")
        .get(String(delivery.customer_id), String(delivery.id));
      if (!existingReward) {
        const pts = Math.max(10, Math.round(Number(delivery.fee || 0) * 0.05));
        db.prepare(
          "INSERT INTO reward_transactions (id, user_id, points, txn_type, title, reference_id, created_at) VALUES (?, ?, ?, 'earn', ?, ?, ?)"
        ).run(newId('rwt'), String(delivery.customer_id), pts, `Parcel Delivered ${delivery.tracking_code}`, String(delivery.id), now);
      }
    }
  }

  const notif = createNotification(
    String(delivery.customer_id),
    'delivery_updated',
    `Parcel ${delivery.tracking_code} — ${status}`,
    status === 'Assigned'
      ? `${user.full_name} accepted your parcel delivery. Keep OTP ${delivery.delivery_otp} ready for recipient confirmation.`
      : `Your parcel status is now ${status}.`,
    'delivery',
    String(delivery.id)
  );
  emitToUser(String(delivery.customer_id), 'notification', notif);
  emitToUser(String(delivery.customer_id), 'delivery_updated', { deliveryId: delivery.id, status });
  if (nextPartnerId) {
    emitToUser(String(nextPartnerId), 'delivery_updated', { deliveryId: delivery.id, status });
  }
  emitToAdmins('delivery_updated', { deliveryId: delivery.id, status });

  const updated = db
    .prepare(`
      SELECT d.*, cu.full_name as customer_name, cu.mobile as customer_mobile,
             pu.full_name as partner_name, pu.mobile as partner_mobile
      FROM deliveries d
      JOIN users cu ON cu.id = d.customer_id
      LEFT JOIN users pu ON pu.id = d.partner_user_id
      WHERE d.id = ?
    `)
    .get(delivery.id);
  res.json({ delivery: updated });
});

// ==================== RESALE MARKETPLACE MODULE ====================

app.get('/api/resale/listings', (req, res) => {
  const viewer = getUserFromRequest(req);
  const { category, q, condition, state, district } = req.query as Record<string, string | undefined>;

  let sql = `
    SELECT rl.*, u.full_name as seller_name, u.mobile as seller_mobile, u.mobile_verified as seller_mobile_verified,
           (SELECT COUNT(*) FROM documents doc WHERE doc.user_id = rl.seller_user_id AND doc.status = 'verified') as verified_docs_count
    FROM resale_listings rl
    JOIN users u ON u.id = rl.seller_user_id
    WHERE (rl.status = 'active' ${viewer ? "OR rl.seller_user_id = ?" : ''})
      AND rl.status != 'removed'
  `;
  const params: SQLInputValue[] = viewer ? [viewer.id] : [];

  if (category && category.trim() && category !== 'All') {
    sql += ' AND rl.category = ?';
    params.push(category.trim());
  }
  if (condition && condition.trim() && condition !== 'All') {
    sql += ' AND rl.condition = ?';
    params.push(condition.trim());
  }
  if (state && state.trim()) {
    sql += ' AND LOWER(rl.state) = LOWER(?)';
    params.push(state.trim());
  }
  if (district && district.trim()) {
    sql += ' AND LOWER(rl.district) = LOWER(?)';
    params.push(district.trim());
  }
  if (q && q.trim()) {
    const like = `%${q.trim().toLowerCase()}%`;
    sql += ' AND (LOWER(rl.title) LIKE ? OR LOWER(rl.description) LIKE ? OR LOWER(rl.category) LIKE ? OR LOWER(rl.district) LIKE ?)';
    params.push(like, like, like, like);
  }
  sql += ' ORDER BY rl.is_verified DESC, rl.created_at DESC LIMIT 80';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, SQLInputValue>>;
  const listings = rows.map((r) => {
    let photos: string[] = [];
    try {
      const parsed = JSON.parse(String(r.photos_json || '[]'));
      if (Array.isArray(parsed)) photos = parsed.map(String).filter(Boolean);
    } catch {
      photos = [];
    }
    if (photos.length === 0) {
      photos = ['/src/assets/images/bir_resale_electronics_1796296789058.jpg'];
    }
    return {
      ...r,
      photos,
      seller_verified: Number(r.is_verified || 0) === 1 || Number(r.verified_docs_count || 0) > 0,
      seller_mobile: viewer && (viewer.id === r.seller_user_id || isAdminUser(viewer))
        ? r.seller_mobile
        : maskPhone(String(r.seller_mobile || '')),
    };
  });
  res.json({ listings });
});

app.post('/api/resale/listings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { title, category, condition, price, negotiable, description, photos, state, district, village, pinCode } =
    (req.body || {}) as Record<string, unknown>;

  if (typeof title !== 'string' || title.trim().length < 3) {
    res.status(400).json({ error: 'Please enter a valid item title (minimum 3 characters).' });
    return;
  }
  const numPrice = Number(price);
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    res.status(400).json({ error: 'Please enter a valid selling price.' });
    return;
  }
  const safeCond = ['Like New', 'Good', 'Fair', 'For Parts'].includes(String(condition))
    ? String(condition)
    : 'Good';
  const safeCat = typeof category === 'string' && category.trim() ? category.trim().slice(0, 60) : 'Electronics';
  const safePhotos = Array.isArray(photos)
    ? photos.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 5)
    : [];
  if (safePhotos.length === 0) {
    safePhotos.push('/src/assets/images/bir_resale_electronics_1796296789058.jpg');
  }

  const hasVerifiedDoc = db
    .prepare("SELECT 1 FROM documents WHERE user_id = ? AND status = 'verified' LIMIT 1")
    .get(user.id);
  const id = newId('rsl');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO resale_listings (
      id, seller_user_id, title, category, condition, price, negotiable, description,
      photos_json, state, district, village, pin_code, is_verified, status, views_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)
  `).run(
    id,
    user.id,
    title.trim().slice(0, 140),
    safeCat,
    safeCond,
    Math.round(numPrice),
    negotiable === false || negotiable === 0 ? 0 : 1,
    typeof description === 'string' ? description.trim().slice(0, 1000) : '',
    JSON.stringify(safePhotos),
    typeof state === 'string' && state.trim() ? state.trim() : user.state || '',
    typeof district === 'string' && district.trim() ? district.trim() : user.district || '',
    typeof village === 'string' && village.trim() ? village.trim() : user.village || '',
    typeof pinCode === 'string' && pinCode.trim() ? pinCode.trim() : user.pin_code || '',
    hasVerifiedDoc ? 1 : 0,
    now,
    now
  );

  emitToAdmins('resale_updated', { listingId: id, title: title.trim() });
  const listing = db.prepare('SELECT * FROM resale_listings WHERE id = ?').get(id) as Record<string, SQLInputValue>;
  res.status(201).json({ listing: { ...listing, photos: safePhotos } });
});

app.patch('/api/resale/listings/:id', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const listing = db.prepare('SELECT * FROM resale_listings WHERE id = ?').get(req.params.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!listing) {
    res.status(404).json({ error: 'Resale listing not found.' });
    return;
  }
  if (listing.seller_user_id !== user.id && !isAdminUser(user)) {
    res.status(403).json({ error: 'Only the seller or admin can update this listing.' });
    return;
  }
  const { price, status } = (req.body || {}) as { price?: number; status?: 'active' | 'reserved' | 'sold' | 'removed' };
  const nextPrice = typeof price === 'number' && Number.isFinite(price) && price > 0 ? Math.round(price) : Number(listing.price);
  const nextStatus = status && ['active', 'reserved', 'sold', 'removed'].includes(status) ? status : String(listing.status);
  const now = new Date().toISOString();
  db.prepare('UPDATE resale_listings SET price = ?, status = ?, updated_at = ? WHERE id = ?').run(
    nextPrice,
    nextStatus,
    now,
    listing.id
  );
  res.json({ listing: db.prepare('SELECT * FROM resale_listings WHERE id = ?').get(listing.id) });
});

app.get('/api/resale/listings/:id/offers', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const listing = db.prepare('SELECT id, seller_user_id FROM resale_listings WHERE id = ?').get(req.params.id) as
    | { id: string; seller_user_id: string }
    | undefined;
  if (!listing) {
    res.status(404).json({ error: 'Listing not found.' });
    return;
  }
  const isOwnerOrAdmin = listing.seller_user_id === user.id || isAdminUser(user);
  const offers = isOwnerOrAdmin
    ? db
        .prepare(`
          SELECT ro.*, u.full_name as buyer_name
          FROM resale_offers ro JOIN users u ON u.id = ro.buyer_user_id
          WHERE ro.listing_id = ?
          ORDER BY ro.created_at DESC
        `)
        .all(listing.id)
    : db
        .prepare(`
          SELECT ro.*, u.full_name as buyer_name
          FROM resale_offers ro JOIN users u ON u.id = ro.buyer_user_id
          WHERE ro.listing_id = ? AND ro.buyer_user_id = ?
          ORDER BY ro.created_at DESC
        `)
        .all(listing.id, user.id);
  res.json({ offers });
});

app.post('/api/resale/listings/:id/offers', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const listing = db.prepare('SELECT * FROM resale_listings WHERE id = ?').get(req.params.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!listing || listing.status !== 'active') {
    res.status(404).json({ error: 'This resale item is no longer active.' });
    return;
  }
  if (listing.seller_user_id === user.id) {
    res.status(400).json({ error: 'You cannot place an offer on your own listing.' });
    return;
  }
  const { offerPrice, message } = (req.body || {}) as { offerPrice?: number; message?: string };
  const numOffer = Number(offerPrice);
  if (!Number.isFinite(numOffer) || numOffer <= 0) {
    res.status(400).json({ error: 'Enter a valid offer price.' });
    return;
  }
  const id = newId('rso');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO resale_offers (id, listing_id, buyer_user_id, offer_price, message, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(id, listing.id, user.id, Math.round(numOffer), typeof message === 'string' ? message.trim().slice(0, 300) : '', now, now);

  const notif = createNotification(
    String(listing.seller_user_id),
    'resale_offer',
    `New Offer ₹${Math.round(numOffer)} on "${listing.title}"`,
    `${user.full_name} offered ₹${Math.round(numOffer)} (Listed: ₹${listing.price}).`,
    'resale',
    String(listing.id)
  );
  emitToUser(String(listing.seller_user_id), 'notification', notif);
  res.status(201).json({ offer: db.prepare('SELECT * FROM resale_offers WHERE id = ?').get(id) });
});

app.patch('/api/resale/offers/:id/respond', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const offer = db
    .prepare(`
      SELECT ro.*, rl.seller_user_id, rl.title as listing_title
      FROM resale_offers ro JOIN resale_listings rl ON rl.id = ro.listing_id
      WHERE ro.id = ?
    `)
    .get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!offer) {
    res.status(404).json({ error: 'Offer not found.' });
    return;
  }
  if (offer.seller_user_id !== user.id && !isAdminUser(user)) {
    res.status(403).json({ error: 'Only the seller can respond to this offer.' });
    return;
  }
  const { decision } = (req.body || {}) as { decision?: 'accepted' | 'rejected' };
  if (decision !== 'accepted' && decision !== 'rejected') {
    res.status(400).json({ error: 'Decision must be accepted or rejected.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE resale_offers SET status = ?, updated_at = ? WHERE id = ?').run(decision, now, offer.id);
  if (decision === 'accepted') {
    db.prepare("UPDATE resale_offers SET status = 'rejected', updated_at = ? WHERE listing_id = ? AND id != ? AND status = 'pending'").run(
      now,
      offer.listing_id,
      offer.id
    );
  }

  const notif = createNotification(
    String(offer.buyer_user_id),
    'resale_offer_response',
    `Offer ${decision === 'accepted' ? 'Accepted' : 'Declined'} — ${offer.listing_title}`,
    decision === 'accepted'
      ? `Seller accepted your ₹${offer.offer_price} offer! You can now place your Resale Order.`
      : `Seller declined your offer on "${offer.listing_title}".`,
    'resale',
    String(offer.listing_id)
  );
  emitToUser(String(offer.buyer_user_id), 'notification', notif);
  res.json({ offer: db.prepare('SELECT * FROM resale_offers WHERE id = ?').get(offer.id) });
});

app.get('/api/resale/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rows =
    isAdminUser(user)
      ? db
          .prepare(`
            SELECT ro.*, rl.title as listing_title
            FROM resale_orders ro JOIN resale_listings rl ON rl.id = ro.listing_id
            ORDER BY ro.created_at DESC LIMIT 80
          `)
          .all()
      : db
          .prepare(`
            SELECT ro.*, rl.title as listing_title
            FROM resale_orders ro JOIN resale_listings rl ON rl.id = ro.listing_id
            WHERE ro.buyer_user_id = ? OR ro.seller_user_id = ?
            ORDER BY ro.created_at DESC LIMIT 80
          `)
          .all(user.id, user.id);
  res.json({ orders: rows });
});

app.post('/api/resale/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { listingId, deliveryAddress, contactMobile, paymentMethod } = (req.body || {}) as {
    listingId?: string;
    deliveryAddress?: string;
    contactMobile?: string;
    paymentMethod?: 'cod' | 'upi' | 'razorpay';
  };
  if (!listingId || typeof deliveryAddress !== 'string' || deliveryAddress.trim().length < 5) {
    res.status(400).json({ error: 'Listing and valid delivery address are required.' });
    return;
  }
  const listing = db.prepare('SELECT * FROM resale_listings WHERE id = ?').get(listingId) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!listing || listing.status !== 'active') {
    res.status(404).json({ error: 'This used item is no longer available.' });
    return;
  }
  if (listing.seller_user_id === user.id) {
    res.status(400).json({ error: 'You cannot buy your own resale listing.' });
    return;
  }

  const acceptedOffer = db
    .prepare("SELECT offer_price FROM resale_offers WHERE listing_id = ? AND buyer_user_id = ? AND status = 'accepted' ORDER BY updated_at DESC LIMIT 1")
    .get(listing.id, user.id) as { offer_price: number } | undefined;

  const agreedPrice = acceptedOffer ? Number(acceptedOffer.offer_price) : Number(listing.price);
  const deliveryFee = 40;
  const totalAmount = Math.round(agreedPrice + deliveryFee);
  const method: 'cod' | 'upi' | 'razorpay' =
    paymentMethod === 'upi' || paymentMethod === 'razorpay' ? paymentMethod : 'cod';
  const id = newId('rsord');
  const orderCode = `RSL-${crypto.randomInt(100000, 999999)}`;
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const reserve = db.prepare("UPDATE resale_listings SET status = 'reserved', updated_at = ? WHERE id = ? AND status = 'active'").run(now, listing.id);
    if (reserve.changes === 0) {
      db.exec('ROLLBACK');
      res.status(409).json({ error: 'This item was just reserved by another buyer.' });
      return;
    }
    db.prepare(`
      INSERT INTO resale_orders (
        id, order_code, listing_id, buyer_user_id, seller_user_id, agreed_price, delivery_fee,
        total_amount, delivery_address, contact_mobile, payment_method, payment_status, order_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Placed', ?, ?)
    `).run(
      id,
      orderCode,
      listing.id,
      user.id,
      String(listing.seller_user_id),
      agreedPrice,
      deliveryFee,
      totalAmount,
      deliveryAddress.trim().slice(0, 260),
      typeof contactMobile === 'string' && contactMobile.trim() ? contactMobile.trim().slice(0, 20) : user.mobile,
      method,
      method === 'cod' ? 'cod_pending' : 'pending',
      now,
      now
    );
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }

  const notif = createNotification(
    String(listing.seller_user_id),
    'resale_order_placed',
    `New Resale Order ${orderCode}`,
    `${user.full_name} ordered "${listing.title}" for ₹${agreedPrice}. Confirm pickup from Used Resale tab.`,
    'resale',
    id
  );
  emitToUser(String(listing.seller_user_id), 'notification', notif);
  res.status(201).json({ order: db.prepare('SELECT * FROM resale_orders WHERE id = ?').get(id) });
});

app.patch('/api/resale/orders/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const order = db.prepare('SELECT * FROM resale_orders WHERE id = ?').get(req.params.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!order) {
    res.status(404).json({ error: 'Resale order not found.' });
    return;
  }
  const { orderStatus } = (req.body || {}) as { orderStatus?: 'Confirmed' | 'Picked Up' | 'Delivered' | 'Cancelled' };
  const valid = ['Confirmed', 'Picked Up', 'Delivered', 'Cancelled'];
  if (!orderStatus || !valid.includes(orderStatus)) {
    res.status(400).json({ error: 'Invalid resale order status.' });
    return;
  }
  const isBuyer = order.buyer_user_id === user.id;
  const isSeller = order.seller_user_id === user.id;
  const isAdmin = isAdminUser(user);

  if (orderStatus === 'Cancelled') {
    if (!isBuyer && !isSeller && !isAdmin) {
      res.status(403).json({ error: 'Not authorized to cancel this resale order.' });
      return;
    }
    if (order.order_status !== 'Placed' && !isAdmin) {
      res.status(400).json({ error: 'Only unconfirmed Placed orders can be cancelled.' });
      return;
    }
  } else if (!isSeller && !isAdmin) {
    res.status(403).json({ error: 'Only the seller or admin can advance this resale order.' });
    return;
  }

  const now = new Date().toISOString();
  const nextPayStatus =
    orderStatus === 'Delivered' && order.payment_method === 'cod' ? 'verified_paid' : String(order.payment_status);
  db.prepare('UPDATE resale_orders SET order_status = ?, payment_status = ?, updated_at = ? WHERE id = ?').run(
    orderStatus,
    nextPayStatus,
    now,
    order.id
  );

  if (orderStatus === 'Cancelled') {
    db.prepare("UPDATE resale_listings SET status = 'active', updated_at = ? WHERE id = ?").run(now, order.listing_id);
  } else if (orderStatus === 'Delivered') {
    db.prepare("UPDATE resale_listings SET status = 'sold', updated_at = ? WHERE id = ?").run(now, order.listing_id);
  }

  const notif = createNotification(
    String(order.buyer_user_id),
    'resale_order_updated',
    `Resale Order ${order.order_code} — ${orderStatus}`,
    `Your used item order status is now ${orderStatus}.`,
    'resale',
    String(order.id)
  );
  emitToUser(String(order.buyer_user_id), 'notification', notif);
  res.json({ order: db.prepare('SELECT * FROM resale_orders WHERE id = ?').get(order.id) });
});

// ==================== ADMIN DELIVERY & RESALE OVERSIGHT ====================

app.get('/api/admin/logistics', requireRole('admin'), (_req, res) => {
  const deliveries = db
    .prepare(`
      SELECT d.*, cu.full_name as customer_name, pu.full_name as partner_name
      FROM deliveries d
      JOIN users cu ON cu.id = d.customer_id
      LEFT JOIN users pu ON pu.id = d.partner_user_id
      ORDER BY d.created_at DESC LIMIT 60
    `)
    .all();
  const rides = db
    .prepare(`
      SELECT r.*, cu.full_name as customer_name, du.full_name as driver_name
      FROM rides r
      JOIN users cu ON cu.id = r.customer_id
      LEFT JOIN users du ON du.id = r.driver_user_id
      ORDER BY r.created_at DESC LIMIT 60
    `)
    .all();
  const resaleListings = db
    .prepare(`
      SELECT rl.*, u.full_name as seller_name
      FROM resale_listings rl JOIN users u ON u.id = rl.seller_user_id
      ORDER BY rl.created_at DESC LIMIT 60
    `)
    .all();
  const resaleOrders = db
    .prepare(`
      SELECT ro.*, rl.title as listing_title, bu.full_name as buyer_name
      FROM resale_orders ro
      JOIN resale_listings rl ON rl.id = ro.listing_id
      JOIN users bu ON bu.id = ro.buyer_user_id
      ORDER BY ro.created_at DESC LIMIT 60
    `)
    .all();
  res.json({ deliveries, rides, resaleListings, resaleOrders });
});

app.patch('/api/admin/deliveries/:id/status', requireRole('admin'), (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Delivery job not found.' });
    return;
  }
  const { status } = (req.body || {}) as { status?: string };
  const allowed = ['Requested', 'Assigned', 'Picked Up', 'In Transit', 'Delivered', 'Cancelled'];
  if (!status || !allowed.includes(status)) {
    res.status(400).json({ error: 'Invalid delivery status.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE deliveries SET status = ?, updated_at = ? WHERE id = ?').run(status, now, row.id);
  const updated = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(row.id);
  emitToUser(String(row.customer_id), 'delivery_updated', { delivery: updated });
  if (row.partner_user_id) emitToUser(String(row.partner_user_id), 'delivery_updated', { delivery: updated });
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_delivery_status_updated',
    targetType: 'delivery',
    targetId: String(row.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { status },
  });
  res.json({ delivery: updated });
});

app.patch('/api/admin/rides/:id/status', requireRole('admin'), (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT * FROM rides WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Ride booking not found.' });
    return;
  }
  const { status } = (req.body || {}) as { status?: string };
  const allowed = ['Searching', 'Accepted', 'Arriving', 'Ongoing', 'Completed', 'Cancelled'];
  if (!status || !allowed.includes(status)) {
    res.status(400).json({ error: 'Invalid ride status.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE rides SET status = ?, updated_at = ? WHERE id = ?').run(status, now, row.id);
  const updated = db.prepare('SELECT * FROM rides WHERE id = ?').get(row.id);
  emitToUser(String(row.customer_id), 'ride_updated', { ride: updated });
  if (row.driver_user_id) emitToUser(String(row.driver_user_id), 'ride_updated', { ride: updated });
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.email || req.user!.full_name,
    action: 'admin_ride_status_updated',
    targetType: 'ride',
    targetId: String(row.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { status },
  });
  res.json({ ride: updated });
});

app.patch('/api/admin/resale/:id/verify', requireRole('admin'), (req: AuthedRequest, res) => {
  const listing = db.prepare('SELECT * FROM resale_listings WHERE id = ?').get(req.params.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!listing) {
    res.status(404).json({ error: 'Resale listing not found.' });
    return;
  }
  const { isVerified, status } = (req.body || {}) as { isVerified?: boolean; status?: 'active' | 'removed' };
  const nextVerified = typeof isVerified === 'boolean' ? (isVerified ? 1 : 0) : Number(listing.is_verified);
  const nextStatus = status === 'active' || status === 'removed' ? status : String(listing.status);
  db.prepare('UPDATE resale_listings SET is_verified = ?, status = ?, updated_at = ? WHERE id = ?').run(
    nextVerified,
    nextStatus,
    new Date().toISOString(),
    listing.id
  );
  recordAuditLog({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    actorLabel: req.user!.full_name,
    action: 'admin_resale_moderation',
    targetType: 'resale_listing',
    targetId: String(listing.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { nextVerified, nextStatus },
  });
  res.json({ listing: db.prepare('SELECT * FROM resale_listings WHERE id = ?').get(listing.id) });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, status: 'healthy', startedAt: SERVER_STARTED_AT });
});

app.post('/api/health-ping', express.text({ type: 'text/plain', limit: '32kb' }), (req, res) => {
  const authedReq = req as AuthedRequest;
  const bodyObj = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
  res.json({
    ok: true,
    method: 'POST',
    bytes: authedReq.rawBody?.length ?? (typeof req.body === 'string' ? req.body.length : JSON.stringify(req.body || {}).length),
    keys: bodyObj ? Object.keys(bodyObj) : typeof req.body === 'string' ? ['text/plain'] : [],
    startedAt: SERVER_STARTED_AT,
  });
});

// ==================== PHASES 3-8: SHOP RETURNS, EMERGENCY MECHANIC, NEARBY DRIVERS, RATINGS & PARTNER PAYOUTS ====================

function recalcWorkerRating(workerUserId: string) {
  const bookingAgg = db
    .prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(rating), 0) as total FROM reviews WHERE target_user_id = ? AND target_type = 'worker'")
    .get(workerUserId) as { cnt: number; total: number };
  const rideAgg = db
    .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(rating), 0) as total FROM rides WHERE driver_user_id = ? AND rating IS NOT NULL')
    .get(workerUserId) as { cnt: number; total: number };
  const delAgg = db
    .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(rating), 0) as total FROM deliveries WHERE partner_user_id = ? AND rating IS NOT NULL')
    .get(workerUserId) as { cnt: number; total: number };
  const totalCount = Number(bookingAgg.cnt || 0) + Number(rideAgg.cnt || 0) + Number(delAgg.cnt || 0);
  const totalScore = Number(bookingAgg.total || 0) + Number(rideAgg.total || 0) + Number(delAgg.total || 0);
  const avg = totalCount > 0 ? Math.round((totalScore / totalCount) * 10) / 10 : 0;
  db.prepare('UPDATE worker_profiles SET rating_avg = ?, review_count = ?, updated_at = ? WHERE user_id = ?').run(
    avg,
    totalCount,
    new Date().toISOString(),
    workerUserId
  );
}

// Phase 3: Customer Shop Order Cancellation (with atomic stock restoration) & Return Request
app.post('/api/shop/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { reason } = (req.body || {}) as { reason?: string };
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const order = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
    if (!order) {
      db.exec('ROLLBACK');
      res.status(404).json({ error: 'Shop order not found.' });
      return;
    }
    if (order.customer_id !== user.id && !isAdminUser(user)) {
      db.exec('ROLLBACK');
      res.status(403).json({ error: 'You can only cancel your own orders.' });
      return;
    }
    if (!['Placed', 'Confirmed'].includes(String(order.order_status))) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: `Order cannot be cancelled once it is "${order.order_status}".` });
      return;
    }

    const nextPayStatus = order.payment_status === 'verified_paid' ? 'refund_requested' : String(order.payment_status);
    const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 240) : 'Cancelled by customer';
    db.prepare(`
      UPDATE shop_orders
      SET order_status = 'Cancelled',
          payment_status = ?,
          cancelled_at = ?,
          return_reason = CASE WHEN return_reason = '' THEN ? ELSE return_reason END,
          updated_at = ?
      WHERE id = ?
    `).run(nextPayStatus, now, cleanReason, now, order.id);

    if (order.order_type === 'catalog') {
      const items = safeJsonParse<Array<{ productId?: string; quantity?: number }>>(
        typeof order.items_json === 'string' ? order.items_json : '[]',
        []
      );
      const restoreStock = db.prepare('UPDATE shop_products SET stock_qty = stock_qty + ?, updated_at = ? WHERE id = ?');
      for (const it of items) {
        if (it.productId && Number(it.quantity) > 0) {
          restoreStock.run(Math.floor(Number(it.quantity)), now, it.productId);
        }
      }
    }
    db.exec('COMMIT');

    if (order.seller_id) {
      const sel = db.prepare('SELECT user_id FROM seller_profiles WHERE id = ?').get(String(order.seller_id)) as { user_id: string } | undefined;
      if (sel) {
        const sn = createNotification(
          sel.user_id,
          'shop_order_updated',
          `Order ${order.order_code} Cancelled`,
          `Customer cancelled order ${order.order_code}. Stock has been restored.`,
          'seller_dashboard',
          String(order.id)
        );
        emitToUser(sel.user_id, 'notification', sn);
      }
    }
    emitToAdmins('shop_order_updated', { orderId: order.id, orderStatus: 'Cancelled' });
    recordAuditLog({
      actorUserId: user.id,
      actorRole: user.role,
      actorLabel: user.full_name,
      action: 'shop_order_cancelled',
      targetType: 'shop_order',
      targetId: String(order.id),
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      status: 'success',
      metadata: { reason: cleanReason },
    });

    const updated = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(order.id) as Record<string, SQLInputValue>;
    res.json({ order: formatShopOrderRow(updated) });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
});

app.post('/api/shop/orders/:id/return-request', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { reason } = (req.body || {}) as { reason?: string };
  const order = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!order) {
    res.status(404).json({ error: 'Shop order not found.' });
    return;
  }
  if (order.customer_id !== user.id && !isAdminUser(user)) {
    res.status(403).json({ error: 'Not authorized to request a return for this order.' });
    return;
  }
  if (order.order_status !== 'Delivered') {
    res.status(400).json({ error: 'Returns can only be requested after delivery is completed.' });
    return;
  }
  if (!['none', 'rejected', ''].includes(String(order.return_status || 'none'))) {
    res.status(409).json({ error: `Return already "${order.return_status}".` });
    return;
  }
  if (typeof reason !== 'string' || reason.trim().length < 4) {
    res.status(400).json({ error: 'Please explain the reason for return or refund (minimum 4 characters).' });
    return;
  }
  const now = new Date().toISOString();
  const nextPayStatus = order.payment_status === 'verified_paid' ? 'refund_requested' : String(order.payment_status);
  db.prepare(`
    UPDATE shop_orders
    SET return_status = 'requested',
        return_reason = ?,
        payment_status = ?,
        updated_at = ?
    WHERE id = ?
  `).run(reason.trim().slice(0, 260), nextPayStatus, now, order.id);

  if (order.seller_id) {
    const sel = db.prepare('SELECT user_id FROM seller_profiles WHERE id = ?').get(String(order.seller_id)) as { user_id: string } | undefined;
    if (sel) {
      const sn = createNotification(
        sel.user_id,
        'shop_return_requested',
        `Return Request: ${order.order_code}`,
        `${user.full_name} requested a return: ${reason.trim().slice(0, 120)}`,
        'seller_dashboard',
        String(order.id)
      );
      emitToUser(sel.user_id, 'notification', sn);
    }
  }
  emitToAdmins('shop_order_updated', { orderId: order.id, returnStatus: 'requested' });
  const updated = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(order.id) as Record<string, SQLInputValue>;
  res.json({ order: formatShopOrderRow(updated) });
});

app.patch('/api/seller/orders/:id/return', requireRole('seller', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const profile = ensureSellerProfile(user);
  const { action } = (req.body || {}) as { action?: 'approved' | 'refunded' | 'rejected' };
  if (!action || !['approved', 'refunded', 'rejected'].includes(action)) {
    res.status(400).json({ error: 'Action must be approved, refunded, or rejected.' });
    return;
  }
  const order = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!order) {
    res.status(404).json({ error: 'Shop order not found.' });
    return;
  }
  if (user.role !== 'admin') {
    const sellerProds = db.prepare('SELECT id FROM shop_products WHERE seller_id = ?').all(profile.id) as Array<{ id: string }>;
    const prodSet = new Set(sellerProds.map((p) => p.id));
    const items = safeJsonParse<Array<{ productId?: string }>>(typeof order.items_json === 'string' ? order.items_json : '[]', []);
    const ownsOrder = order.seller_id === profile.id || items.some((it) => it.productId && prodSet.has(it.productId));
    if (!ownsOrder) {
      res.status(403).json({ error: 'This order does not belong to your shop.' });
      return;
    }
  }
  const now = new Date().toISOString();
  const nextPayStatus =
    action === 'refunded' && ['verified_paid', 'refund_requested'].includes(String(order.payment_status))
      ? 'refunded'
      : String(order.payment_status);
  db.prepare(`
    UPDATE shop_orders
    SET return_status = ?,
        payment_status = ?,
        updated_at = ?
    WHERE id = ?
  `).run(action, nextPayStatus, now, order.id);

  const cn = createNotification(
    String(order.customer_id),
    'shop_order_updated',
    `Return ${action.toUpperCase()} — ${order.order_code}`,
    `Your return/refund request for ${order.order_code} was marked "${action}".`,
    'shop',
    String(order.id)
  );
  emitToUser(String(order.customer_id), 'notification', cn);
  const updated = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(order.id) as Record<string, SQLInputValue>;
  res.json({ order: formatShopOrderRow(updated) });
});

// Phase 5: Emergency Mechanic SOS Matching & Instant Dispatch
const EMERGENCY_ISSUE_BASE: Record<string, { label: string; fee: number }> = {
  puncture: { label: 'Tyre Puncture / Tube Repair', fee: 149 },
  battery: { label: 'Dead Battery / Jumpstart', fee: 199 },
  engine: { label: 'Engine Breakdown / Won’t Start', fee: 249 },
  fuel: { label: 'Fuel / Emergency Petrol-Diesel Help', fee: 149 },
  key_lock: { label: 'Key Lock / Ignition Issue', fee: 199 },
  towing: { label: 'Roadside Towing / Recovery', fee: 499 },
  other: { label: 'General Roadside Breakdown', fee: 199 },
};

app.get('/api/emergency/nearby-mechanics', (req, res) => {
  const lat = req.query.lat !== undefined ? Number(req.query.lat) : null;
  const lng = req.query.lng !== undefined ? Number(req.query.lng) : null;
  const issueType = typeof req.query.issueType === 'string' && req.query.issueType in EMERGENCY_ISSUE_BASE ? req.query.issueType : 'puncture';
  const baseFee = EMERGENCY_ISSUE_BASE[issueType].fee;

  const rows = db.prepare(`
    SELECT w.*, u.mobile as user_mobile
    FROM worker_profiles w
    JOIN users u ON u.id = w.user_id
    WHERE u.status = 'active'
      AND w.is_available = 1
      AND (
        w.emergency_ready = 1
        OR LOWER(w.worker_category) LIKE '%mechanic%'
        OR LOWER(w.skills_json) LIKE '%mechanic%'
        OR LOWER(w.skills_json) LIKE '%puncture%'
        OR LOWER(w.skills_json) LIKE '%vehicle%'
        OR LOWER(w.skills_json) LIKE '%towing%'
        OR LOWER(w.skills_json) LIKE '%bike%'
        OR LOWER(w.skills_json) LIKE '%car%'
        OR LOWER(w.skills_json) LIKE '%tractor%'
      )
    LIMIT 60
  `).all() as Array<Record<string, unknown>>;

  const mapped = rows
    .map((w) => {
      const distRaw = haversineKm(
        lat !== null && Number.isFinite(lat) ? lat : null,
        lng !== null && Number.isFinite(lng) ? lng : null,
        typeof w.lat === 'number' ? w.lat : null,
        typeof w.lng === 'number' ? w.lng : null
      );
      const distanceKm = distRaw !== null ? Math.round(Math.max(0.8, distRaw) * 10) / 10 : 3.5;
      const etaMinutes = Math.max(8, Math.round(distanceKm * 3.2) + 6);
      const estimatedCalloutFee = Math.round(baseFee + Math.max(0, distanceKm - 2) * 15);
      const isMech =
        Number(w.emergency_ready || 0) === 1 ||
        String(w.worker_category || '').toLowerCase().includes('mechanic') ||
        String(w.skills_json || '').toLowerCase().includes('mechanic');
      return {
        workerProfileId: String(w.id),
        userId: String(w.user_id),
        fullName: String(w.full_name || 'BIR Mechanic'),
        workerCategory: String(w.worker_category || 'Mechanics'),
        skills: safeJsonParse<string[]>(String(w.skills_json || '[]'), []),
        vehicleType: String(w.vehicle_type || 'Service Van / Bike'),
        experienceYears: Number(w.experience_years || 2),
        district: String(w.district || ''),
        state: String(w.state || ''),
        lat: typeof w.lat === 'number' ? w.lat : null,
        lng: typeof w.lng === 'number' ? w.lng : null,
        ratingAvg: Number(w.rating_avg || 0),
        reviewCount: Number(w.review_count || 0),
        completedJobs: Number(w.completed_jobs || 0),
        verificationStatus: String(w.verification_status || 'pending'),
        emergencyReady: isMech,
        distanceKm,
        etaMinutes,
        estimatedCalloutFee,
        avatarUrl: String(w.avatar_url || ''),
        contactMasked: maskPhone(String(w.user_mobile || '')),
        _priority: (w.verification_status === 'verified' ? 4 : 0) + (isMech ? 3 : 0),
      };
    })
    .sort((a, b) => b._priority - a._priority || a.distanceKm - b.distanceKm)
    .slice(0, 12)
    .map(({ _priority: _p, ...rest }) => rest);

  res.json({ mechanics: mapped });
});

app.post('/api/emergency/mechanic', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const {
    vehicleKind,
    issueType,
    pickupAddress,
    notes,
    lat,
    lng,
    state,
    district,
    pinCode,
    providerUserId,
    paymentMethod,
  } = (req.body || {}) as Record<string, unknown>;

  const validVehicles = ['bike', 'car', 'auto', 'tractor'];
  const cleanVehicle = typeof vehicleKind === 'string' && validVehicles.includes(vehicleKind) ? vehicleKind : 'bike';
  const cleanIssue = typeof issueType === 'string' && issueType in EMERGENCY_ISSUE_BASE ? issueType : 'puncture';
  if (typeof pickupAddress !== 'string' || pickupAddress.trim().length < 4) {
    res.status(400).json({ error: 'Please enter your exact roadside pickup location or tap Use GPS.' });
    return;
  }

  let chosenMechanic: Record<string, unknown> | undefined;
  if (typeof providerUserId === 'string' && providerUserId.trim()) {
    chosenMechanic = db
      .prepare('SELECT w.*, u.status as u_status FROM worker_profiles w JOIN users u ON u.id = w.user_id WHERE w.user_id = ? AND u.status = \'active\'')
      .get(providerUserId.trim()) as Record<string, unknown> | undefined;
  }
  if (!chosenMechanic) {
    chosenMechanic = db
      .prepare(`
        SELECT w.*, u.status as u_status
        FROM worker_profiles w JOIN users u ON u.id = w.user_id
        WHERE u.status = 'active' AND w.is_available = 1
        ORDER BY CASE WHEN w.verification_status = 'verified' THEN 0 ELSE 1 END,
                 CASE WHEN w.emergency_ready = 1 OR LOWER(w.worker_category) LIKE '%mechanic%' THEN 0 ELSE 1 END,
                 w.completed_jobs DESC
        LIMIT 1
      `)
      .get() as Record<string, unknown> | undefined;
  }
  if (!chosenMechanic) {
    res.status(404).json({ error: 'No active mechanic partner is available in your area right now. Please contact BIR Support.' });
    return;
  }

  const uLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : user.lat ?? null;
  const uLng = typeof lng === 'number' && Number.isFinite(lng) ? lng : user.lng ?? null;
  const distRaw = haversineKm(uLat, uLng, (chosenMechanic.lat as number | null) ?? null, (chosenMechanic.lng as number | null) ?? null);
  const distanceKm = distRaw !== null ? Math.round(Math.max(0.8, distRaw) * 10) / 10 : 3.5;
  const etaMinutes = Math.max(8, Math.round(distanceKm * 3.2) + 6);
  const issueMeta = EMERGENCY_ISSUE_BASE[cleanIssue];
  const totalAmount = Math.round(issueMeta.fee + Math.max(0, distanceKm - 2) * 15);
  const commRate = Number(getSetting('commission_rate_pct', '10'));
  const platformCommission = Math.round(totalAmount * (commRate / 100));
  const providerEarnings = Math.max(0, totalAmount - platformCommission);

  const now = new Date().toISOString();
  const bookingId = newId('bkg');
  const bookingCode = `BIR-SOS-${String(crypto.randomInt(100000, 999999))}`;
  const paymentId = newId('pay');
  const payMethod = paymentMethod === 'upi' || paymentMethod === 'razorpay' ? paymentMethod : 'cash';
  const payStatus = payMethod === 'cash' ? 'cash_pending_confirmation' : 'awaiting_payment';
  const serviceTitle = `SOS ${cleanVehicle.toUpperCase()} Mechanic — ${issueMeta.label}`;
  const jobDetails = `${notes && typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 260) : 'Urgent roadside breakdown assistance requested.'} (~${distanceKm} km, ETA ${etaMinutes} mins)`;
  const dateStr = now.slice(0, 10);
  const timeStr = 'ASAP (Emergency)';

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      INSERT INTO bookings (
        id, booking_code, customer_id, provider_user_id, provider_type, worker_profile_id,
        service_title, job_details, scheduled_date, scheduled_time, duration_value, duration_unit,
        service_address, state, district, village, pin_code, lat, lng,
        estimated_price, platform_commission, provider_earnings, total_amount,
        status, urgency, emergency_vehicle, emergency_issue, eta_minutes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'worker', ?, ?, ?, ?, ?, 1, 'job', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 'emergency', ?, ?, ?, ?, ?)
    `).run(
      bookingId,
      bookingCode,
      user.id,
      String(chosenMechanic.user_id),
      String(chosenMechanic.id),
      serviceTitle,
      jobDetails,
      dateStr,
      timeStr,
      pickupAddress.trim().slice(0, 260),
      typeof state === 'string' ? state.trim().slice(0, 60) : user.state || '',
      typeof district === 'string' ? district.trim().slice(0, 60) : user.district || '',
      user.village || '',
      typeof pinCode === 'string' ? pinCode.trim().slice(0, 10) : user.pin_code || '',
      uLat,
      uLng,
      totalAmount,
      platformCommission,
      providerEarnings,
      totalAmount,
      cleanVehicle,
      cleanIssue,
      etaMinutes,
      now,
      now
    );

    db.prepare(`
      INSERT INTO payments (
        id, booking_id, customer_id, provider_user_id, method, amount, platform_commission, provider_payout,
        currency, status, payment_channel, gateway_mode, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?)
    `).run(
      paymentId,
      bookingId,
      user.id,
      String(chosenMechanic.user_id),
      payMethod,
      totalAmount,
      platformCommission,
      providerEarnings,
      payStatus,
      payMethod,
      getCurrentAppMode(),
      now,
      now
    );

    db.prepare(`
      INSERT OR IGNORE INTO platform_commissions (id, booking_id, payment_id, gross_amount, commission_rate, commission_amount, provider_payout, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(newId('comm'), bookingId, paymentId, totalAmount, commRate, platformCommission, providerEarnings, now);

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const mechNotif = createNotification(
    String(chosenMechanic.user_id),
    'emergency_booking',
    `URGENT SOS Mechanic (${bookingCode})`,
    `${serviceTitle} at ${pickupAddress.trim().slice(0, 60)} · ₹${providerEarnings} payout (~${etaMinutes}m ETA).`,
    'worker_dashboard',
    bookingId
  );
  emitToUser(String(chosenMechanic.user_id), 'notification', mechNotif);
  emitToUser(String(chosenMechanic.user_id), 'booking_updated', { bookingId, status: 'Pending', urgency: 'emergency' });
  emitToAdmins('booking_updated', { bookingId, bookingCode, urgency: 'emergency' });

  const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  res.status(201).json({
    booking: created,
    etaMinutes,
    distanceKm,
    matchedMechanic: {
      fullName: chosenMechanic.full_name,
      workerProfileId: chosenMechanic.id,
      userId: chosenMechanic.user_id,
      ratingAvg: chosenMechanic.rating_avg,
    },
  });
});

// Phase 6: Nearby Ride Drivers & Ride Ratings
app.get('/api/rides/nearby-drivers', (req, res) => {
  const lat = req.query.lat !== undefined ? Number(req.query.lat) : null;
  const lng = req.query.lng !== undefined ? Number(req.query.lng) : null;
  const rows = db.prepare(`
    SELECT w.*
    FROM worker_profiles w
    JOIN users u ON u.id = w.user_id
    WHERE u.status = 'active'
      AND w.verification_status = 'verified'
      AND w.is_available = 1
    LIMIT 40
  `).all() as Array<Record<string, unknown>>;

  const allVerified = rows
    .map((w) => {
      const dist = haversineKm(
        lat !== null && Number.isFinite(lat) ? lat : null,
        lng !== null && Number.isFinite(lng) ? lng : null,
        typeof w.lat === 'number' ? w.lat : null,
        typeof w.lng === 'number' ? w.lng : null
      );
      const distanceKm = dist !== null ? Math.round(Math.max(0.5, dist) * 10) / 10 : 2.2;
      const etaMinutes = Math.max(3, Math.round(distanceKm * 2.5) + 2);
      const catLower = String(w.worker_category || '').toLowerCase();
      const skillsLower = String(w.skills_json || '').toLowerCase();
      const isRideFocused =
        catLower.includes('driver') ||
        catLower.includes('delivery') ||
        skillsLower.includes('ride') ||
        skillsLower.includes('driver') ||
        Boolean(String(w.vehicle_type || '').trim());
      return {
        workerProfileId: String(w.id),
        userId: String(w.user_id),
        fullName: String(w.full_name || 'BIR Driver'),
        vehicleType: String(w.vehicle_type || 'Auto / Bike Partner'),
        vehicleNumber: String(w.vehicle_number || ''),
        district: String(w.district || ''),
        lat: typeof w.lat === 'number' ? w.lat : null,
        lng: typeof w.lng === 'number' ? w.lng : null,
        ratingAvg: Number(w.rating_avg || 0),
        reviewCount: Number(w.review_count || 0),
        completedJobs: Number(w.completed_jobs || 0),
        distanceKm,
        etaMinutes,
        avatarUrl: String(w.avatar_url || ''),
        _rank: isRideFocused ? 0 : 1,
      };
    });
  const rideFocusedOnly = allVerified.filter((d) => d._rank === 0);
  const drivers = (rideFocusedOnly.length > 0 ? rideFocusedOnly : allVerified)
    .sort((a, b) => a._rank - b._rank || a.distanceKm - b.distanceKm)
    .slice(0, 8)
    .map(({ _rank: _r, ...rest }) => rest);

  res.json({ drivers });
});

app.post('/api/rides/:id/review', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { rating, comment } = (req.body || {}) as { rating?: number; comment?: string };
  const numRating = Math.round(Number(rating));
  if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
    res.status(400).json({ error: 'Please select a star rating between 1 and 5.' });
    return;
  }
  const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }
  if (ride.customer_id !== user.id && !isAdminUser(user)) {
    res.status(403).json({ error: 'Only the passenger who booked this ride can rate it.' });
    return;
  }
  if (ride.status !== 'Completed') {
    res.status(400).json({ error: 'You can rate the driver after the ride is completed.' });
    return;
  }
  const now = new Date().toISOString();
  const cleanComment = typeof comment === 'string' ? comment.trim().slice(0, 300) : '';
  db.prepare('UPDATE rides SET rating = ?, review_comment = ?, updated_at = ? WHERE id = ?').run(numRating, cleanComment, now, ride.id);
  if (ride.driver_user_id) {
    recalcWorkerRating(String(ride.driver_user_id));
  }
  res.json({ ride: db.prepare('SELECT * FROM rides WHERE id = ?').get(ride.id) });
});

// Phase 7: Delivery UPI Reference Submission & Delivery Partner Rating
app.post('/api/deliveries/:id/upi-submit', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { upiReferenceId } = (req.body || {}) as { upiReferenceId?: string };
  const ref = typeof upiReferenceId === 'string' ? upiReferenceId.trim().toUpperCase() : '';
  if (!/^[A-Z0-9._-]{8,32}$/.test(ref)) {
    res.status(400).json({ error: 'Enter a valid 8–32 character UPI Transaction / UTR Reference ID.' });
    return;
  }
  const delivery = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!delivery) {
    res.status(404).json({ error: 'Delivery job not found.' });
    return;
  }
  if (delivery.customer_id !== user.id && !isAdminUser(user)) {
    res.status(403).json({ error: 'Only the parcel sender can submit UPI payment reference.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE deliveries SET payment_status = 'upi_reference_submitted', upi_reference_id = ?, updated_at = ? WHERE id = ?").run(
    ref,
    now,
    delivery.id
  );
  if (delivery.partner_user_id) {
    const pn = createNotification(
      String(delivery.partner_user_id),
      'delivery_updated',
      `UPI Reference Submitted (${delivery.tracking_code})`,
      `Customer submitted UPI Ref ${ref} for parcel ₹${delivery.fee}.`,
      'worker_dashboard',
      String(delivery.id)
    );
    emitToUser(String(delivery.partner_user_id), 'notification', pn);
  }
  emitToAdmins('delivery_updated', { deliveryId: delivery.id, upiReferenceId: ref });
  res.json({ delivery: db.prepare('SELECT * FROM deliveries WHERE id = ?').get(delivery.id) });
});

app.post('/api/deliveries/:id/review', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { rating, comment } = (req.body || {}) as { rating?: number; comment?: string };
  const numRating = Math.round(Number(rating));
  if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
    res.status(400).json({ error: 'Please select a star rating between 1 and 5.' });
    return;
  }
  const delivery = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!delivery) {
    res.status(404).json({ error: 'Delivery job not found.' });
    return;
  }
  if (delivery.customer_id !== user.id && !isAdminUser(user)) {
    res.status(403).json({ error: 'Only the sender can rate this delivery.' });
    return;
  }
  if (delivery.status !== 'Delivered') {
    res.status(400).json({ error: 'You can rate after the parcel is marked Delivered.' });
    return;
  }
  const now = new Date().toISOString();
  const cleanComment = typeof comment === 'string' ? comment.trim().slice(0, 300) : '';
  db.prepare('UPDATE deliveries SET rating = ?, review_comment = ?, updated_at = ? WHERE id = ?').run(numRating, cleanComment, now, delivery.id);
  if (delivery.partner_user_id) {
    recalcWorkerRating(String(delivery.partner_user_id));
  }
  res.json({ delivery: db.prepare('SELECT * FROM deliveries WHERE id = ?').get(delivery.id) });
});

function finalizeVerifiedDeliveryPayment(params: {
  deliveryId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
  paymentChannel: string;
}): { ok: true; delivery: Record<string, SQLInputValue>; alreadyVerified: boolean } | { ok: false; status: number; error: string } {
  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    const delivery = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(params.deliveryId) as Record<string, SQLInputValue> | undefined;
    if (!delivery) {
      db.exec('ROLLBACK');
      return { ok: false, status: 404, error: 'Delivery job not found.' };
    }
    if (delivery.payment_status === 'verified_paid') {
      db.exec('COMMIT');
      return { ok: true, delivery, alreadyVerified: true };
    }
    const receiptNo =
      typeof delivery.receipt_number === 'string' && delivery.receipt_number.trim()
        ? delivery.receipt_number
        : `DEL-${String(crypto.randomInt(100000, 999999))}`;
    const channel = (params.paymentChannel || String(delivery.payment_channel || 'razorpay')).toLowerCase().slice(0, 32);
    const effectiveMethod = channel === 'upi' ? 'upi' : 'razorpay';

    db.prepare(`
      UPDATE deliveries
      SET payment_status = 'verified_paid',
          payment_method = ?,
          payment_channel = ?,
          gateway_payment_id = ?,
          transaction_id = ?,
          gateway_signature = ?,
          receipt_number = ?,
          failure_reason = '',
          updated_at = ?
      WHERE id = ?
    `).run(effectiveMethod, channel, params.gatewayPaymentId, params.gatewayPaymentId, params.gatewaySignature, receiptNo, now, delivery.id);

    db.exec('COMMIT');
    const updated = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(delivery.id) as Record<string, SQLInputValue>;
    const notif = createNotification(
      String(delivery.customer_id),
      'delivery_payment_verified',
      `Parcel Payment Verified — ${delivery.tracking_code}`,
      `Payment of ₹${delivery.fee} confirmed (${channel.toUpperCase()}). Receipt ${receiptNo}.`,
      'delivery',
      String(delivery.id)
    );
    emitToUser(String(delivery.customer_id), 'notification', notif);
    emitToUser(String(delivery.customer_id), 'delivery_updated', { deliveryId: delivery.id, paymentStatus: 'verified_paid' });
    emitToAdmins('delivery_updated', { deliveryId: delivery.id, paymentStatus: 'verified_paid' });
    return { ok: true, delivery: updated, alreadyVerified: false };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

app.post('/api/deliveries/:id/razorpay/order', paymentLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const rzpState = getRazorpayState();
  if (rzpState.mode === 'live_locked') {
    res.status(403).json({
      error: 'Live Razorpay payments are locked until verified merchant credentials are approved (RAZORPAY_LIVE_APPROVED=true).',
      requiresConfig: 'RAZORPAY_LIVE_APPROVED',
    });
    return;
  }
  const rzp = rzpState.config;
  if (!rzp) {
    res.status(503).json({ error: 'Razorpay Checkout requires valid credentials.', requiresConfig: 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET' });
    return;
  }
  const user = req.user!;
  const delivery = db.prepare('SELECT * FROM deliveries WHERE id = ? AND customer_id = ?').get(req.params.id, user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!delivery) {
    res.status(404).json({ error: 'Delivery job not found.' });
    return;
  }
  if (delivery.status === 'Cancelled') {
    res.status(400).json({ error: 'Cancelled delivery cannot be paid.' });
    return;
  }
  if (delivery.payment_status === 'verified_paid') {
    res.status(409).json({ error: `Duplicate payment prevented: parcel ${delivery.tracking_code} is already paid.` });
    return;
  }
  const totalPaise = Math.round(Number(delivery.fee) * 100);
  const { preferredMethod } = (req.body || {}) as { preferredMethod?: 'upi' | 'razorpay' };
  const channel: 'upi' | 'razorpay' = preferredMethod === 'upi' ? 'upi' : 'razorpay';
  const { keyId, keySecret, mode } = rzp;

  if (delivery.gateway_order_id && delivery.payment_status === 'awaiting_payment' && delivery.gateway_mode === mode) {
    res.json({
      orderId: delivery.gateway_order_id,
      amount: totalPaise,
      currency: 'INR',
      keyId,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
      reusedOrder: true,
    });
    return;
  }

  try {
    let rzpOrder: { id: string; amount: number; currency: string };
    if (rzp.isSandboxSimulated) {
      rzpOrder = { id: `order_test_${crypto.randomBytes(7).toString('hex')}`, amount: totalPaise, currency: 'INR' };
    } else {
      const authB64 = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: `Basic ${authB64}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: totalPaise,
          currency: 'INR',
          receipt: String(delivery.tracking_code).slice(0, 40),
          payment_capture: 1,
          notes: { kind: 'delivery', delivery_id: String(delivery.id), tracking_code: String(delivery.tracking_code), mode },
        }),
      });
      if (!rzpRes.ok) {
        res.status(502).json({ error: 'Could not create Razorpay order for delivery.' });
        return;
      }
      rzpOrder = (await rzpRes.json()) as { id: string; amount: number; currency: string };
    }
    db.prepare(`
      UPDATE deliveries
      SET payment_method = ?, payment_channel = ?, gateway_mode = ?, payment_status = 'awaiting_payment', gateway_order_id = ?, updated_at = ?
      WHERE id = ?
    `).run(channel, channel, mode, rzpOrder.id, new Date().toISOString(), delivery.id);
    res.json({
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId,
      mode,
      preferredMethod: channel,
      sandboxSimulated: rzp.isSandboxSimulated,
    });
  } catch {
    res.status(502).json({ error: 'Failed to reach Razorpay API.' });
  }
});

app.post('/api/deliveries/:id/razorpay/verify', paymentLimiter, requireAuth, (req: AuthedRequest, res) => {
  const rzp = getConfiguredRazorpay();
  if (!rzp) {
    res.status(503).json({ error: 'Razorpay credentials are not configured.' });
    return;
  }
  const user = req.user!;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, preferredMethod } = (req.body || {}) as Record<string, string>;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    res.status(400).json({ error: 'Missing Razorpay verification fields.' });
    return;
  }
  const delivery = db
    .prepare('SELECT * FROM deliveries WHERE id = ? AND gateway_order_id = ?')
    .get(req.params.id, razorpay_order_id) as Record<string, SQLInputValue> | undefined;
  if (!delivery || (delivery.customer_id !== user.id && user.role !== 'admin')) {
    res.status(404).json({ error: 'Delivery payment order not found.' });
    return;
  }
  if (!verifyRazorpayHmacSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, rzp.keySecret)) {
    res.status(400).json({ error: 'Invalid payment gateway signature.' });
    return;
  }
  const finalized = finalizeVerifiedDeliveryPayment({
    deliveryId: String(delivery.id),
    gatewayPaymentId: razorpay_payment_id,
    gatewaySignature: razorpay_signature,
    paymentChannel: preferredMethod === 'upi' ? 'upi' : String(delivery.payment_channel || 'razorpay'),
  });
  if (!finalized.ok) {
    res.status(finalized.status).json({ error: finalized.error });
    return;
  }
  res.json({ delivery: finalized.delivery, alreadyVerified: finalized.alreadyVerified });
});

app.post('/api/deliveries/:id/razorpay/failed', paymentLimiter, requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { reason } = (req.body || {}) as { reason?: string };
  const delivery = db.prepare('SELECT * FROM deliveries WHERE id = ? AND customer_id = ?').get(req.params.id, user.id) as
    | Record<string, SQLInputValue>
    | undefined;
  if (!delivery) {
    res.status(404).json({ error: 'Delivery job not found.' });
    return;
  }
  if (delivery.payment_status !== 'verified_paid') {
    db.prepare("UPDATE deliveries SET payment_status = 'failed', failure_reason = ?, updated_at = ? WHERE id = ?").run(
      typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 240) : 'Checkout cancelled or failed.',
      new Date().toISOString(),
      delivery.id
    );
  }
  res.json({ delivery: db.prepare('SELECT * FROM deliveries WHERE id = ?').get(delivery.id) });
});

// ==================== SANDBOX TESTING MODE API (STRICTLY TEST-ENV ISOLATED) ====================
function requireSandboxTestMode(_req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (getCurrentAppMode() !== 'test') {
    res.status(403).json({
      error: 'Sandbox testing endpoints are strictly disabled in LIVE mode to protect real customer and payment data.',
      appMode: 'live',
    });
    return;
  }
  next();
}

const SANDBOX_PERSONAS = [
  { key: 'customer', userId: 'usr_test_customer', role: 'customer', label: 'Customer', name: 'Aarav Singh', mobile: '9000000001', otp: '123456', detail: 'Shopping, Rides, Services & Repairs' },
  { key: 'service_provider', userId: 'usr_test_provider', role: 'service_provider', label: 'Home Service Pro', name: 'Rakesh Tiwari', mobile: '9000000002', otp: '123456', detail: 'Electrician, Plumber, AC & RO' },
  { key: 'technician', userId: 'usr_test_technician', role: 'technician', label: 'Repair Technician', name: 'Sandeep Maurya', mobile: '9000000003', otp: '123456', detail: 'Mobile, Laptop & Smart TV Repair' },
  { key: 'ride_driver', userId: 'usr_test_driver', role: 'worker', label: 'Ride Driver', name: 'Vikas Yadav', mobile: '9000000004', otp: '123456', detail: 'Bike, Auto & Cab Partner' },
  { key: 'mechanic', userId: 'usr_test_mechanic', role: 'worker', label: '24x7 Mechanic', name: 'Imran Ansari', mobile: '9000000005', otp: '123456', detail: 'Emergency Roadside Breakdown' },
  { key: 'delivery_partner', userId: 'usr_test_delivery', role: 'delivery_partner', label: 'Delivery Partner', name: 'Deepak Bind', mobile: '9000000006', otp: '123456', detail: 'Parcel Pickup & Local Drop' },
  { key: 'seller', userId: 'usr_test_seller', role: 'seller', label: 'Local Shop Seller', name: 'Manoj Gupta', mobile: '9000000007', otp: '123456', detail: 'Chandauli Super Mart & Catalog' },
  { key: 'machine_owner', userId: 'usr_test_owner', role: 'machine_owner', label: 'Machine Owner', name: 'Brijesh Patel', mobile: '9000000008', otp: '123456', detail: 'Tractor & Farm Machinery' },
  { key: 'manager', userId: 'usr_test_manager', role: 'manager', label: 'Ops Manager', name: 'Priya Verma', mobile: '9000000010', otp: '123456', detail: 'Staff Operations & Approvals' },
  { key: 'admin', userId: 'usr_test_admin', role: 'admin', label: 'Super Admin', name: 'Sandbox Admin', mobile: '9000000009', otp: '123456', detail: 'Full Admin & Security Panel' },
] as const;

app.get('/api/sandbox/state', requireSandboxTestMode, (_req, res) => {
  res.json({
    mode: 'test',
    dbFile: 'marketplace_test.db',
    liveDbProtected: true,
    razorpayTestMode: true,
    summary: getSandboxSummary(),
    personas: SANDBOX_PERSONAS,
  });
});

app.post('/api/sandbox/switch-role', requireSandboxTestMode, (req, res) => {
  const { roleKey, userId } = (req.body || {}) as { roleKey?: string; userId?: string };
  const persona =
    SANDBOX_PERSONAS.find((p) => (userId && p.userId === userId) || (roleKey && (p.key === roleKey || p.role === roleKey))) ||
    SANDBOX_PERSONAS[0];

  seedSandboxTestData();
  const existingRow = db.prepare(`
    SELECT u.id, u.full_name, u.email, u.mobile, u.role, u.status, u.avatar_url,
           u.preferred_language, u.state, u.district, u.village, u.pin_code, u.address, u.lat, u.lng,
           u.email_verified, u.mobile_verified, u.referral_code, u.referred_by_user_id,
           u.is_super_admin, u.mfa_enabled,
           sp.id as sp_id, sp.staff_code as sp_code, sp.staff_role as sp_role,
           sp.manager_user_id as sp_manager_user_id, sp.department as sp_department,
           sp.designation as sp_designation, sp.bio as sp_bio,
           sp.permissions_json as sp_permissions_json, sp.is_active as sp_is_active
    FROM users u
    LEFT JOIN staff_profiles sp ON sp.user_id = u.id
    WHERE u.id = ?
  `).get(persona.userId) as Record<string, unknown> | undefined;

  if (!existingRow) {
    res.status(404).json({ error: 'Sandbox test account not found. Reset sandbox database to restore.' });
    return;
  }

  const prevReqToken = extractToken(req);
  if (prevReqToken) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(prevReqToken));
  }

  const clientIp = getClientIp(req);
  const userAgent = getUserAgent(req);
  const { token, sessionId } = createSession(String(existingRow.id), {
    ipAddress: clientIp,
    userAgent,
    mfaVerified: false,
    role: String(existingRow.role),
  });
  setSessionCookie(res, token);

  const staff_profile =
    existingRow.sp_id && existingRow.sp_code && existingRow.sp_role
      ? {
          id: existingRow.sp_id,
          staff_code: existingRow.sp_code,
          staff_role: existingRow.sp_role,
          manager_user_id: existingRow.sp_manager_user_id,
          department: existingRow.sp_department || 'Operations',
          designation: existingRow.sp_designation || '',
          bio: existingRow.sp_bio || '',
          permissions: safeJsonParse<StaffPermissionKey[]>(String(existingRow.sp_permissions_json || '[]'), []),
          is_active: existingRow.sp_is_active ?? 1,
        }
      : null;

  const {
    sp_id: _a,
    sp_code: _b,
    sp_role: _c,
    sp_manager_user_id: _d,
    sp_department: _e,
    sp_designation: _f,
    sp_bio: _g,
    sp_permissions_json: _h,
    sp_is_active: _i,
    ...safeUser
  } = existingRow;

  res.json({
    token,
    user: { ...safeUser, session_id: sessionId, staff_profile },
    switchedPersona: persona,
  });
});

app.post('/api/sandbox/reset', requireSandboxTestMode, (_req, res) => {
  const result = resetSandboxTestDatabase();
  broadcastEvent('sandbox_reset', { at: new Date().toISOString() });
  res.json({
    ok: result.ok,
    wipedTables: result.wipedTables,
    summary: getSandboxSummary(),
    message: 'Sandbox TEST database wiped and re-seeded cleanly. LIVE data untouched.',
  });
});

app.post('/api/sandbox/razorpay/simulate', requireSandboxTestMode, requireAuth, (req: AuthedRequest, res) => {
  const rzp = getConfiguredRazorpay();
  if (!rzp) {
    res.status(503).json({ error: 'Razorpay Test simulator unavailable.' });
    return;
  }
  const user = req.user!;
  const { kind, orderId, preferredMethod, outcome, methodDetail } = (req.body || {}) as {
    kind?: 'booking' | 'shop_order' | 'ride' | 'delivery';
    orderId?: string;
    preferredMethod?: 'upi' | 'razorpay';
    outcome?: 'success' | 'failed';
    methodDetail?: string;
  };
  if (!orderId || typeof orderId !== 'string') {
    res.status(400).json({ error: 'orderId is required.' });
    return;
  }
  const channel = preferredMethod === 'upi' || methodDetail === 'upi' ? 'upi' : 'razorpay';
  const simPayId = `pay_test_${crypto.randomBytes(6).toString('hex')}`;
  const signature = crypto.createHmac('sha256', rzp.keySecret).update(`${orderId}|${simPayId}`).digest('hex');

  if (outcome === 'failed') {
    const now = new Date().toISOString();
    if (kind === 'shop_order') {
      db.prepare("UPDATE shop_orders SET payment_status = 'failed', failure_reason = 'Simulated Test Payment Declined by Sandbox', updated_at = ? WHERE gateway_order_id = ?").run(now, orderId);
    } else if (kind === 'ride') {
      db.prepare("UPDATE rides SET payment_status = 'failed', failure_reason = 'Simulated Test Ride Payment Declined by Sandbox', updated_at = ? WHERE gateway_order_id = ?").run(now, orderId);
    } else if (kind === 'delivery') {
      db.prepare("UPDATE deliveries SET payment_status = 'failed', failure_reason = 'Simulated Test Delivery Payment Declined by Sandbox', updated_at = ? WHERE gateway_order_id = ?").run(now, orderId);
    } else {
      db.prepare("UPDATE payments SET status = 'failed', failure_code = 'SANDBOX_DECLINED', failure_reason = 'Simulated Test Payment Declined by Sandbox', updated_at = ? WHERE gateway_order_id = ?").run(now, orderId);
    }
    res.json({ ok: false, simulatedOutcome: 'failed', razorpay_order_id: orderId });
    return;
  }

  if (kind === 'shop_order') {
    const row = db.prepare('SELECT id, customer_id FROM shop_orders WHERE gateway_order_id = ?').get(orderId) as { id: string; customer_id: string } | undefined;
    if (!row || (row.customer_id !== user.id && !isAdminUser(user))) {
      res.status(404).json({ error: 'Shop order not found.' });
      return;
    }
    const finalized = finalizeVerifiedShopOrderPayment({
      orderId: row.id,
      gatewayPaymentId: simPayId,
      gatewaySignature: signature,
      paymentChannel: channel,
    });
    if (!finalized.ok) {
      res.status(finalized.status).json({ error: finalized.error });
      return;
    }
    res.json({ ok: true, simulatedOutcome: 'success', order: finalized.order, razorpay_payment_id: simPayId, razorpay_order_id: orderId });
    return;
  }

  if (kind === 'ride') {
    const row = db.prepare('SELECT id, customer_id FROM rides WHERE gateway_order_id = ?').get(orderId) as { id: string; customer_id: string } | undefined;
    if (!row || (row.customer_id !== user.id && !isAdminUser(user))) {
      res.status(404).json({ error: 'Ride order not found.' });
      return;
    }
    const finalized = finalizeVerifiedRidePayment({
      rideId: row.id,
      gatewayPaymentId: simPayId,
      gatewaySignature: signature,
      paymentChannel: channel,
    });
    if (!finalized.ok) {
      res.status(finalized.status).json({ error: finalized.error });
      return;
    }
    res.json({ ok: true, simulatedOutcome: 'success', ride: finalized.ride, razorpay_payment_id: simPayId, razorpay_order_id: orderId });
    return;
  }

  if (kind === 'delivery') {
    const row = db.prepare('SELECT id, customer_id FROM deliveries WHERE gateway_order_id = ?').get(orderId) as { id: string; customer_id: string } | undefined;
    if (!row || (row.customer_id !== user.id && !isAdminUser(user))) {
      res.status(404).json({ error: 'Delivery payment order not found.' });
      return;
    }
    const finalized = finalizeVerifiedDeliveryPayment({
      deliveryId: row.id,
      gatewayPaymentId: simPayId,
      gatewaySignature: signature,
      paymentChannel: channel,
    });
    if (!finalized.ok) {
      res.status(finalized.status).json({ error: finalized.error });
      return;
    }
    res.json({ ok: true, simulatedOutcome: 'success', delivery: finalized.delivery, razorpay_payment_id: simPayId, razorpay_order_id: orderId });
    return;
  }

  const payRow = db.prepare('SELECT id, customer_id, booking_id FROM payments WHERE gateway_order_id = ?').get(orderId) as
    | { id: string; customer_id: string; booking_id: string }
    | undefined;
  if (!payRow || (payRow.customer_id !== user.id && !isAdminUser(user))) {
    res.status(404).json({ error: 'Booking payment order not found.' });
    return;
  }
  const finalized = finalizeVerifiedRazorpayPayment({
    paymentId: payRow.id,
    gatewayPaymentId: simPayId,
    gatewaySignature: signature,
    paymentChannel: channel,
    verifiedBy: 'razorpay_test_sandbox',
  });
  if (!finalized.ok) {
    res.status(finalized.status).json({ error: finalized.error });
    return;
  }
  res.json({ ok: true, simulatedOutcome: 'success', payment: finalized.payment, razorpay_payment_id: simPayId, razorpay_order_id: orderId });
});

app.post('/api/sandbox/simulate/order', requireSandboxTestMode, (req, res) => {
  seedSandboxTestData();
  const actor = getUserFromRequest(req);
  const customerId = actor?.id || 'usr_test_customer';
  const { orderId, action } = (req.body || {}) as { orderId?: string; action?: 'create' | 'advance' };
  const now = new Date().toISOString();

  if (action === 'advance' && orderId) {
    const existing = db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(orderId) as Record<string, SQLInputValue> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Order not found in test database.' });
      return;
    }
    const flow = ['Placed', 'Confirmed', 'Packed', 'Out for Delivery', 'Delivered'];
    const idx = flow.indexOf(String(existing.order_status));
    const nextStatus = idx >= 0 && idx < flow.length - 1 ? flow[idx + 1] : 'Delivered';
    db.prepare('UPDATE shop_orders SET order_status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, existing.id);
    const n = createNotification(
      String(existing.customer_id),
      'shop_order_updated',
      `Test Order ${existing.order_code} — ${nextStatus}`,
      `Simulated shop delivery moved to "${nextStatus}".`,
      'shop',
      String(existing.id)
    );
    emitToUser(String(existing.customer_id), 'notification', n);
    emitToUser(String(existing.customer_id), 'shop_order_updated', { orderId: existing.id, orderStatus: nextStatus });
    emitToAdmins('shop_order_updated', { orderId: existing.id, orderStatus: nextStatus });
    res.json({ order: formatShopOrderRow(db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(existing.id) as Record<string, SQLInputValue>) });
    return;
  }

  const prod = db.prepare('SELECT * FROM shop_products WHERE is_active = 1 ORDER BY sort_order ASC LIMIT 1').get() as
    | { id: string; seller_id: string | null; name: string; unit: string; price: number }
    | undefined;
  if (!prod) {
    res.status(404).json({ error: 'No catalog product available in test DB.' });
    return;
  }
  const id = newId('shp_test');
  const orderCode = `SHP-TEST-${crypto.randomInt(1000, 9999)}`;
  const items = [{ productId: prod.id, name: prod.name, unit: prod.unit, price: prod.price, quantity: 1, sellerId: prod.seller_id }];
  const fee = prod.price >= 499 ? 0 : 30;
  const total = Math.round(prod.price + fee);
  db.prepare(`
    INSERT INTO shop_orders (
      id, order_code, customer_id, seller_id, order_type, items_json,
      delivery_address, state, district, pin_code, lat, lng, contact_mobile,
      delivery_fee, subtotal_amount, coupon_code, coupon_discount, total_amount,
      payment_method, payment_channel, gateway_mode, payment_status, receipt_number, order_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'catalog', ?, 'Station Road, Chandauli Sadar (Test)', 'Uttar Pradesh', 'Chandauli', '232104', 25.2602, 83.2683, '9000000001', ?, ?, '', 0, ?, 'razorpay', 'razorpay', 'test', 'verified_paid', ?, 'Confirmed', ?, ?)
  `).run(id, orderCode, customerId, prod.seller_id, JSON.stringify(items), fee, prod.price, total, `SHP-${crypto.randomInt(100000, 999999)}`, now, now);

  const n = createNotification(customerId, 'shop_order_placed', `Dummy Shop Order ${orderCode}`, `Created test order for ${prod.name} (₹${total}).`, 'shop', id);
  emitToUser(customerId, 'notification', n);
  emitToUser(customerId, 'shop_order_updated', { orderId: id, orderStatus: 'Confirmed' });
  res.status(201).json({ order: formatShopOrderRow(db.prepare('SELECT * FROM shop_orders WHERE id = ?').get(id) as Record<string, SQLInputValue>) });
});

app.post('/api/sandbox/simulate/ride', requireSandboxTestMode, (req, res) => {
  seedSandboxTestData();
  const actor = getUserFromRequest(req);
  const customerId = actor?.id || 'usr_test_customer';
  const { rideId, action, vehicleType } = (req.body || {}) as { rideId?: string; action?: 'create' | 'advance'; vehicleType?: RideVehicleKey };
  const now = new Date().toISOString();

  if (action === 'advance' && rideId) {
    const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(rideId) as Record<string, SQLInputValue> | undefined;
    if (!ride) {
      res.status(404).json({ error: 'Test ride not found.' });
      return;
    }
    const flow = ['Requested', 'Accepted', 'Arriving', 'In Progress', 'Completed'];
    const idx = flow.indexOf(String(ride.status));
    const nextStatus = idx >= 0 && idx < flow.length - 1 ? flow[idx + 1] : 'Completed';
    const progressRatio = nextStatus === 'Requested' ? 0 : nextStatus === 'Accepted' ? 0.2 : nextStatus === 'Arriving' ? 0.45 : nextStatus === 'In Progress' ? 0.75 : 1;
    const pLat = Number(ride.pickup_lat ?? 25.2602);
    const pLng = Number(ride.pickup_lng ?? 83.2683);
    const dLat = Number(ride.drop_lat ?? 25.2838);
    const dLng = Number(ride.drop_lng ?? 83.1156);
    const curLat = Math.round((pLat + (dLat - pLat) * progressRatio) * 100000) / 100000;
    const curLng = Math.round((pLng + (dLng - pLng) * progressRatio) * 100000) / 100000;
    const driverId = ride.driver_user_id || 'usr_test_driver';
    db.prepare('UPDATE rides SET status = ?, driver_user_id = ?, current_lat = ?, current_lng = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      driverId,
      curLat,
      curLng,
      now,
      ride.id
    );
    const n = createNotification(String(ride.customer_id), 'ride_updated', `Test Ride ${ride.ride_code} — ${nextStatus}`, `Mock driver Vikas Yadav updated ride to ${nextStatus}.`, 'ride', String(ride.id));
    emitToUser(String(ride.customer_id), 'notification', n);
    emitToUser(String(ride.customer_id), 'ride_updated', { rideId: ride.id, status: nextStatus, currentLat: curLat, currentLng: curLng });
    emitToAdmins('ride_updated', { rideId: ride.id, status: nextStatus });
    res.json({ ride: db.prepare('SELECT * FROM rides WHERE id = ?').get(ride.id) });
    return;
  }

  const vKey: RideVehicleKey = vehicleType && vehicleType in RIDE_RATE_CONFIG ? vehicleType : 'auto';
  const id = newId('ride_test');
  const rideCode = `BIR-TEST-R${crypto.randomInt(100, 999)}`;
  const otp = String(crypto.randomInt(1000, 9999));
  const pricing = computeRidePricing({ vehicleType: vKey, distanceKm: 12.5 });
  db.prepare(`
    INSERT INTO rides (
      id, ride_code, customer_id, driver_user_id, vehicle_type, trip_type,
      pickup_address, drop_address, pickup_lat, pickup_lng, drop_lat, drop_lng, current_lat, current_lng,
      distance_km, estimated_fare, coupon_code, coupon_discount, final_fare,
      payment_method, payment_status, state, district, pin_code, contact_mobile, notes, scheduled_time, ride_otp, status, created_at, updated_at
    ) VALUES (?, ?, ?, 'usr_test_driver', ?, 'now', 'Chandauli Bus Stand', 'Pt. DDU Nagar Railway Station', 25.2602, 83.2683, 25.2838, 83.1156, 25.2661, 83.2351, ?, ?, '', 0, ?, 'razorpay', 'pending', 'Uttar Pradesh', 'Chandauli', '232104', '9000000001', 'Simulated Sandbox Ride', '', ?, 'Accepted', ?, ?)
  `).run(id, rideCode, customerId, vKey, pricing.distanceKm, pricing.estimatedFare, pricing.finalFare, otp, now, now);

  const n = createNotification(customerId, 'ride_updated', `Dummy Ride ${rideCode} Assigned`, `Mock driver Vikas Yadav is on the way (${pricing.label}). OTP: ${otp}.`, 'ride', id);
  emitToUser(customerId, 'notification', n);
  emitToUser(customerId, 'ride_updated', { rideId: id, status: 'Accepted' });
  res.status(201).json({ ride: db.prepare('SELECT * FROM rides WHERE id = ?').get(id) });
});

app.post('/api/sandbox/simulate/delivery', requireSandboxTestMode, (req, res) => {
  seedSandboxTestData();
  const actor = getUserFromRequest(req);
  const customerId = actor?.id || 'usr_test_customer';
  const { deliveryId, action } = (req.body || {}) as { deliveryId?: string; action?: 'create' | 'advance' };
  const now = new Date().toISOString();

  if (action === 'advance' && deliveryId) {
    const del = db.prepare('SELECT * FROM deliveries WHERE id = ?').get(deliveryId) as Record<string, SQLInputValue> | undefined;
    if (!del) {
      res.status(404).json({ error: 'Test delivery not found.' });
      return;
    }
    const flow = ['Requested', 'Assigned', 'Picked Up', 'In Transit', 'Delivered'];
    const idx = flow.indexOf(String(del.status));
    const nextStatus = idx >= 0 && idx < flow.length - 1 ? flow[idx + 1] : 'Delivered';
    const progressRatio = nextStatus === 'Requested' ? 0 : nextStatus === 'Assigned' ? 0.15 : nextStatus === 'Picked Up' ? 0.4 : nextStatus === 'In Transit' ? 0.72 : 1;
    const pLat = Number(del.pickup_lat ?? 25.2618);
    const pLng = Number(del.pickup_lng ?? 83.2669);
    const dLat = Number(del.drop_lat ?? 25.2838);
    const dLng = Number(del.drop_lng ?? 83.1156);
    const curLat = Math.round((pLat + (dLat - pLat) * progressRatio) * 100000) / 100000;
    const curLng = Math.round((pLng + (dLng - pLng) * progressRatio) * 100000) / 100000;
    const eta = nextStatus === 'Delivered' ? 0 : Math.max(2, Math.round((1 - progressRatio) * 28));
    const partnerId = del.partner_user_id || 'usr_test_delivery';

    db.prepare(`
      UPDATE deliveries
      SET status = ?, partner_user_id = ?, current_lat = ?, current_lng = ?, eta_minutes = ?,
          payment_status = CASE WHEN ? = 'Delivered' AND payment_method = 'cash' THEN 'verified_paid' ELSE payment_status END,
          updated_at = ?
      WHERE id = ?
    `).run(nextStatus, partnerId, curLat, curLng, eta, nextStatus, now, del.id);

    const n = createNotification(String(del.customer_id), 'delivery_updated', `Test Parcel ${del.tracking_code} — ${nextStatus}`, `Simulated delivery waypoint (${curLat}, ${curLng}) · ETA ${eta} min.`, 'delivery', String(del.id));
    emitToUser(String(del.customer_id), 'notification', n);
    emitToUser(String(del.customer_id), 'delivery_updated', { deliveryId: del.id, status: nextStatus, currentLat: curLat, currentLng: curLng, etaMinutes: eta });
    emitToAdmins('delivery_updated', { deliveryId: del.id, status: nextStatus });
    res.json({ delivery: db.prepare('SELECT * FROM deliveries WHERE id = ?').get(del.id) });
    return;
  }

  const id = newId('del_test');
  const code = `DEL-TEST-${crypto.randomInt(1000, 9999)}`;
  const otp = String(crypto.randomInt(1000, 9999));
  db.prepare(`
    INSERT INTO deliveries (
      id, tracking_code, customer_id, partner_user_id, parcel_title, parcel_category,
      weight_kg, pickup_address, drop_address, pickup_lat, pickup_lng, drop_lat, drop_lng, current_lat, current_lng,
      distance_km, fee, payment_method, payment_status, delivery_otp, status, notes, recipient_mobile, eta_minutes, created_at, updated_at
    ) VALUES (?, ?, ?, 'usr_test_delivery', 'Medicines & Electronics Box (Test)', 'Medicines & Health', 2, 'Chandauli Main Market', 'Subhash Nagar, Pt. DDU Nagar', 25.2618, 83.2669, 25.2838, 83.1156, 25.2682, 83.2291, 14.5, 165, 'razorpay', 'pending', ?, 'Assigned', 'Simulated tracking active', '9000000002', 24, ?, ?)
  `).run(id, code, customerId, otp, now, now);

  const n = createNotification(customerId, 'delivery_updated', `Dummy Parcel ${code} Assigned`, `Test partner Deepak Bind assigned. Delivery OTP: ${otp}.`, 'delivery', id);
  emitToUser(customerId, 'notification', n);
  emitToUser(customerId, 'delivery_updated', { deliveryId: id, status: 'Assigned' });
  res.status(201).json({ delivery: db.prepare('SELECT * FROM deliveries WHERE id = ?').get(id) });
});

app.post('/api/sandbox/simulate/booking', requireSandboxTestMode, (req, res) => {
  seedSandboxTestData();
  const actor = getUserFromRequest(req);
  const customerId = actor?.id || 'usr_test_customer';
  const { kind, bookingId, action } = (req.body || {}) as { kind?: 'repair' | 'home' | 'emergency'; bookingId?: string; action?: 'create' | 'advance' };
  const now = new Date().toISOString();

  if (action === 'advance' && bookingId) {
    const bk = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as Record<string, SQLInputValue> | undefined;
    if (!bk) {
      res.status(404).json({ error: 'Test booking not found.' });
      return;
    }
    const flow = ['Pending', 'Accepted', 'In Progress', 'Completed'];
    const idx = flow.indexOf(String(bk.status));
    const nextStatus = idx >= 0 && idx < flow.length - 1 ? flow[idx + 1] : 'Completed';
    db.prepare('UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, bk.id);
    const n = createNotification(String(bk.customer_id), 'booking_updated', `Test Booking ${bk.booking_code} — ${nextStatus}`, `${bk.service_title} moved to ${nextStatus}.`, 'bookings', String(bk.id));
    emitToUser(String(bk.customer_id), 'notification', n);
    emitToUser(String(bk.customer_id), 'booking_updated', { bookingId: bk.id, status: nextStatus });
    emitToAdmins('booking_updated', { bookingId: bk.id, status: nextStatus });
    res.json({ booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(bk.id) });
    return;
  }

  const bookingKind = kind === 'home' ? 'home' : kind === 'emergency' ? 'emergency' : 'repair';
  const providerUserId = bookingKind === 'home' ? 'usr_test_provider' : bookingKind === 'emergency' ? 'usr_test_mechanic' : 'usr_test_technician';
  const workerProfileId = bookingKind === 'home' ? 'wp_test_provider' : bookingKind === 'emergency' ? 'wp_test_mechanic' : 'wp_test_technician';
  const serviceTitle =
    bookingKind === 'home'
      ? 'Home Service — Electrician & RO Filter Check (Test)'
      : bookingKind === 'emergency'
        ? 'SOS CAR Mechanic — Engine / Jump Start (Test)'
        : 'Laptop & Mobile Repair Diagnostics (Test)';
  const totalAmount = bookingKind === 'home' ? 299 : bookingKind === 'emergency' ? 399 : 449;
  const comm = Math.round(totalAmount * 0.1);
  const payout = totalAmount - comm;
  const bookingIdNew = newId('bkg_test');
  const bookingCode = `BIR-TST-${crypto.randomInt(1000, 9999)}`;

  db.prepare(`
    INSERT INTO bookings (
      id, booking_code, customer_id, provider_user_id, provider_type, worker_profile_id,
      service_title, job_details, scheduled_date, scheduled_time, duration_value, duration_unit,
      service_address, state, district, village, pin_code, lat, lng,
      estimated_price, platform_commission, provider_earnings, total_amount,
      status, urgency, emergency_vehicle, emergency_issue, eta_minutes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'worker', ?, ?, 'Simulated sandbox service test booking.', ?, '14:00', 1, 'visit', 'Station Road, Chandauli Sadar (Test)', 'Uttar Pradesh', 'Chandauli', 'Chandauli Sadar', '232104', 25.2602, 83.2683, ?, ?, ?, ?, 'Accepted', ?, ?, ?, 15, ?, ?)
  `).run(
    bookingIdNew,
    bookingCode,
    customerId,
    providerUserId,
    workerProfileId,
    serviceTitle,
    now.slice(0, 10),
    totalAmount,
    comm,
    payout,
    totalAmount,
    bookingKind === 'emergency' ? 'emergency' : 'standard',
    bookingKind === 'emergency' ? 'car' : '',
    bookingKind === 'emergency' ? 'battery' : '',
    now,
    now
  );

  db.prepare(`
    INSERT INTO payments (
      id, booking_id, customer_id, provider_user_id, method, payment_channel, gateway_mode,
      amount, platform_commission, provider_payout, currency, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'razorpay', 'razorpay', 'test', ?, ?, ?, 'INR', 'awaiting_payment', ?, ?)
  `).run(newId('pay_test'), bookingIdNew, customerId, providerUserId, totalAmount, comm, payout, now, now);

  const n = createNotification(customerId, 'booking_updated', `Dummy Booking ${bookingCode}`, `Created ${serviceTitle} (ready for Razorpay Test Payment).`, 'bookings', bookingIdNew);
  emitToUser(customerId, 'notification', n);
  emitToUser(customerId, 'booking_updated', { bookingId: bookingIdNew, status: 'Accepted' });
  res.status(201).json({ booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingIdNew) });
});

app.post('/api/sandbox/simulate/mock-drivers', requireSandboxTestMode, (req, res) => {
  seedSandboxTestData();
  const { lat, lng } = (req.body || {}) as { lat?: number; lng?: number };
  const baseLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : 25.2602;
  const baseLng = typeof lng === 'number' && Number.isFinite(lng) ? lng : 83.2683;
  const now = new Date().toISOString();

  const ids = ['wp_test_driver', 'wp_test_mechanic', 'wp_test_delivery', 'wp_test_provider', 'wp_test_technician'];
  const updated: Array<{ id: string; lat: number; lng: number }> = [];
  for (const wid of ids) {
    const jitterLat = Math.round((baseLat + (Math.random() - 0.5) * 0.035) * 100000) / 100000;
    const jitterLng = Math.round((baseLng + (Math.random() - 0.5) * 0.035) * 100000) / 100000;
    db.prepare('UPDATE worker_profiles SET lat = ?, lng = ?, is_available = 1, updated_at = ? WHERE id = ?').run(
      jitterLat,
      jitterLng,
      now,
      wid
    );
    updated.push({ id: wid, lat: jitterLat, lng: jitterLng });
  }
  broadcastEvent('mock_drivers_moved', { at: now, drivers: updated });
  res.json({ ok: true, updated });
});

app.post('/api/sandbox/simulate/notification', requireSandboxTestMode, (req, res) => {
  const actor = getUserFromRequest(req);
  const targetUserId = actor?.id || 'usr_test_customer';
  const { title, body, linkTab } = (req.body || {}) as { title?: string; body?: string; linkTab?: string };
  const notif = createNotification(
    targetUserId,
    'sandbox_test_ping',
    (typeof title === 'string' && title.trim()) || 'Sandbox Test Notification Ping',
    (typeof body === 'string' && body.trim()) || `Real-time SSE push verified at ${new Date().toLocaleTimeString('en-IN')}.`,
    (typeof linkTab === 'string' && linkTab.trim()) || 'home',
    ''
  );
  emitToUser(targetUserId, 'notification', notif);
  res.json({ notification: notif });
});

// Phase 8: Unified Partner Earnings Ledger & Bank/UPI Payout Requests + Admin Settlement
function computePartnerLedger(partnerUserId: string, partnerRole: string) {
  const commRatePct = Number(getSetting('commission_rate_pct', '10'));
  const keepRatio = Math.max(0, Math.min(1, (100 - commRatePct) / 100));

  const bookingsRow = db
    .prepare(`
      SELECT COUNT(*) as cnt,
             COALESCE(SUM(amount), 0) as gross,
             COALESCE(SUM(platform_commission), 0) as comm,
             COALESCE(SUM(provider_payout), 0) as net
      FROM payments
      WHERE provider_user_id = ? AND status = 'verified_paid'
    `)
    .get(partnerUserId) as { cnt: number; gross: number; comm: number; net: number };

  const ridesRow = db
    .prepare(`
      SELECT COUNT(*) as cnt, COALESCE(SUM(final_fare), 0) as gross
      FROM rides
      WHERE driver_user_id = ? AND status = 'Completed' AND payment_status = 'verified_paid'
    `)
    .get(partnerUserId) as { cnt: number; gross: number };
  const ridesNet = Math.round(Number(ridesRow.gross || 0) * keepRatio);
  const ridesComm = Math.max(0, Math.round(Number(ridesRow.gross || 0)) - ridesNet);

  const delRow = db
    .prepare(`
      SELECT COUNT(*) as cnt, COALESCE(SUM(fee), 0) as gross
      FROM deliveries
      WHERE partner_user_id = ? AND status = 'Delivered' AND payment_status = 'verified_paid'
    `)
    .get(partnerUserId) as { cnt: number; gross: number };
  const deliveriesNet = Math.round(Number(delRow.gross || 0) * keepRatio);
  const deliveriesComm = Math.max(0, Math.round(Number(delRow.gross || 0)) - deliveriesNet);

  let shopGross = 0;
  let shopOrdersCount = 0;
  let payoutUpi = '';
  if (partnerRole === 'seller') {
    const sp = db.prepare('SELECT id, payout_upi FROM seller_profiles WHERE user_id = ?').get(partnerUserId) as
      | { id: string; payout_upi?: string }
      | undefined;
    payoutUpi = sp?.payout_upi || '';
    if (sp) {
      const sellerProds = db.prepare('SELECT id FROM shop_products WHERE seller_id = ?').all(sp.id) as Array<{ id: string }>;
      const prodSet = new Set(sellerProds.map((p) => p.id));
      const paidOrders = db
        .prepare("SELECT id, seller_id, items_json, total_amount FROM shop_orders WHERE order_status = 'Delivered' AND payment_status = 'verified_paid'")
        .all() as Array<{ id: string; seller_id: string | null; items_json: string; total_amount: number }>;
      for (const ord of paidOrders) {
        const items = safeJsonParse<Array<{ productId?: string }>>(ord.items_json, []);
        if (ord.seller_id === sp.id || items.some((it) => it.productId && prodSet.has(it.productId))) {
          shopOrdersCount += 1;
          shopGross += Number(ord.total_amount || 0);
        }
      }
    }
  } else if (partnerRole === 'machine_owner') {
    const mo = db.prepare('SELECT payout_upi FROM machine_owners WHERE user_id = ?').get(partnerUserId) as { payout_upi?: string } | undefined;
    payoutUpi = mo?.payout_upi || '';
  } else {
    const wp = db.prepare('SELECT payout_upi FROM worker_profiles WHERE user_id = ?').get(partnerUserId) as { payout_upi?: string } | undefined;
    payoutUpi = wp?.payout_upi || '';
  }
  const shopOrdersNet = Math.round(shopGross * keepRatio);
  const shopComm = Math.max(0, Math.round(shopGross) - shopOrdersNet);

  const payoutAgg = db
    .prepare(`
      SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) as paid_total,
             COALESCE(SUM(CASE WHEN status IN ('pending','processing') THEN amount ELSE 0 END), 0) as pending_total
      FROM partner_payouts
      WHERE partner_user_id = ?
    `)
    .get(partnerUserId) as { paid_total: number; pending_total: number };

  const totalGross = Math.round(Number(bookingsRow.gross || 0) + Number(ridesRow.gross || 0) + Number(delRow.gross || 0) + shopGross);
  const totalCommission = Math.round(Number(bookingsRow.comm || 0) + ridesComm + deliveriesComm + shopComm);
  const totalNetEarned = Math.round(Number(bookingsRow.net || 0) + ridesNet + deliveriesNet + shopOrdersNet);
  const totalPaidOut = Math.round(Number(payoutAgg.paid_total || 0));
  const pendingPayouts = Math.round(Number(payoutAgg.pending_total || 0));
  const withdrawableBalance = Math.max(0, totalNetEarned - totalPaidOut - pendingPayouts);
  const payouts = db
    .prepare('SELECT * FROM partner_payouts WHERE partner_user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(partnerUserId);

  return {
    commissionRatePct: commRatePct,
    payoutUpi,
    totalGross,
    totalCommission,
    totalNetEarned,
    totalPaidOut,
    pendingPayouts,
    withdrawableBalance,
    breakdown: {
      bookingsNet: Math.round(Number(bookingsRow.net || 0)),
      bookingsCount: Number(bookingsRow.cnt || 0),
      ridesNet,
      ridesCount: Number(ridesRow.cnt || 0),
      deliveriesNet,
      deliveriesCount: Number(delRow.cnt || 0),
      shopOrdersNet,
      shopOrdersCount,
    },
    payouts,
  };
}

app.get('/api/partner/earnings', requireRole(...WORKER_LIKE_ROLES, 'seller', 'machine_owner', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  res.json(computePartnerLedger(user.id, user.role));
});

app.post('/api/partner/payouts', paymentLimiter, requireRole(...WORKER_LIKE_ROLES, 'seller', 'machine_owner', 'admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { amount, payoutMethod, payoutDestination, accountHolderName, ifscCode } = (req.body || {}) as Record<string, unknown>;
  const reqAmount = Math.round(Number(amount));
  if (!Number.isFinite(reqAmount) || reqAmount < 100) {
    res.status(400).json({ error: 'Minimum payout withdrawal amount is ₹100.' });
    return;
  }
  const method = payoutMethod === 'bank' ? 'bank' : 'upi';
  const cleanDest = typeof payoutDestination === 'string' ? payoutDestination.trim().slice(0, 80) : '';
  const cleanHolder = typeof accountHolderName === 'string' ? accountHolderName.trim().slice(0, 100) : user.full_name;
  const cleanIfsc = typeof ifscCode === 'string' ? ifscCode.trim().toUpperCase().slice(0, 15) : '';

  if (method === 'upi' && !/^[a-zA-Z0-9._-]{2,50}@[a-zA-Z]{2,30}$/.test(cleanDest)) {
    res.status(400).json({ error: 'Enter a valid UPI ID (e.g. name@okaxis or mobile@ybl).' });
    return;
  }
  if (method === 'bank' && (!/^\d{6,20}$/.test(cleanDest) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc))) {
    res.status(400).json({ error: 'Enter a valid bank account number (6-20 digits) and 11-character IFSC code.' });
    return;
  }

  const now = new Date().toISOString();
  const payoutId = newId('pyt');

  db.exec('BEGIN IMMEDIATE');
  try {
    const ledger = computePartnerLedger(user.id, user.role);
    if (reqAmount > ledger.withdrawableBalance) {
      db.exec('ROLLBACK');
      res.status(400).json({
        error: `Requested ₹${reqAmount} exceeds your withdrawable balance of ₹${ledger.withdrawableBalance}.`,
      });
      return;
    }

    db.prepare(`
      INSERT INTO partner_payouts (
        id, partner_user_id, partner_role, amount, payout_method, payout_destination,
        account_holder_name, ifsc_code, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(payoutId, user.id, user.role, reqAmount, method, cleanDest, cleanHolder, cleanIfsc, now, now);

    if (method === 'upi') {
      if (user.role === 'seller') {
        db.prepare('UPDATE seller_profiles SET payout_upi = ?, updated_at = ? WHERE user_id = ?').run(cleanDest, now, user.id);
      } else if (user.role === 'machine_owner') {
        db.prepare('UPDATE machine_owners SET payout_upi = ?, updated_at = ? WHERE user_id = ?').run(cleanDest, now, user.id);
      } else {
        db.prepare('UPDATE worker_profiles SET payout_upi = ?, updated_at = ? WHERE user_id = ?').run(cleanDest, now, user.id);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all() as Array<{ id: string }>;
  for (const adm of admins) {
    const n = createNotification(
      adm.id,
      'payout_requested',
      `Partner Payout Request ₹${reqAmount}`,
      `${user.full_name} (${user.role}) requested ₹${reqAmount} via ${method.toUpperCase()} (${cleanDest}).`,
      'admin',
      payoutId
    );
    emitToUser(adm.id, 'notification', n);
  }
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.full_name,
    action: 'partner_payout_requested',
    targetType: 'partner_payout',
    targetId: payoutId,
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { amount: reqAmount, method },
  });

  res.status(201).json({
    payout: db.prepare('SELECT * FROM partner_payouts WHERE id = ?').get(payoutId),
    ledger: computePartnerLedger(user.id, user.role),
  });
});

app.get('/api/admin/payouts', requireRole('admin', 'manager'), (_req, res) => {
  const payouts = db.prepare(`
    SELECT pp.*, u.full_name as partner_name, u.mobile as partner_mobile
    FROM partner_payouts pp
    JOIN users u ON u.id = pp.partner_user_id
    ORDER BY pp.created_at DESC LIMIT 200
  `).all();
  res.json({ payouts });
});

app.patch('/api/admin/payouts/:id', requireRole('admin'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const { status, utrNumber, adminNotes } = (req.body || {}) as {
    status?: 'processing' | 'paid' | 'rejected';
    utrNumber?: string;
    adminNotes?: string;
  };
  if (!status || !['processing', 'paid', 'rejected'].includes(status)) {
    res.status(400).json({ error: 'Invalid payout status.' });
    return;
  }
  const payout = db.prepare('SELECT * FROM partner_payouts WHERE id = ?').get(req.params.id) as Record<string, SQLInputValue> | undefined;
  if (!payout) {
    res.status(404).json({ error: 'Payout request not found.' });
    return;
  }
  const cleanUtr = typeof utrNumber === 'string' ? utrNumber.trim().slice(0, 60) : '';
  if (status === 'paid' && cleanUtr.length < 6) {
    res.status(400).json({ error: 'Please enter the bank/UPI UTR reference number (min 6 chars) to mark a payout as Paid.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE partner_payouts
    SET status = ?,
        utr_number = COALESCE(NULLIF(?, ''), utr_number),
        admin_notes = COALESCE(NULLIF(?, ''), admin_notes),
        processed_by = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    status,
    cleanUtr,
    typeof adminNotes === 'string' ? adminNotes.trim().slice(0, 240) : '',
    user.full_name,
    now,
    payout.id
  );

  const pn = createNotification(
    String(payout.partner_user_id),
    'payout_updated',
    `Payout ₹${payout.amount} — ${status.toUpperCase()}`,
    status === 'paid'
      ? `Your payout of ₹${payout.amount} has been settled. UTR: ${cleanUtr}.`
      : `Your payout request of ₹${payout.amount} is now ${status}.`,
    'account',
    String(payout.id)
  );
  emitToUser(String(payout.partner_user_id), 'notification', pn);
  recordAuditLog({
    actorUserId: user.id,
    actorRole: user.role,
    actorLabel: user.full_name,
    action: 'admin_payout_updated',
    targetType: 'partner_payout',
    targetId: String(payout.id),
    ipAddress: getClientIp(req),
    userAgent: getUserAgent(req),
    status: 'success',
    metadata: { nextStatus: status, utr: cleanUtr },
  });
  res.json({ payout: db.prepare('SELECT * FROM partner_payouts WHERE id = ?').get(payout.id) });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Centralized Express error handler — prevents leaking stack traces, SQLite errors, or internal paths
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const errObj = err as { type?: string; status?: number; message?: string } | null;
  if (errObj && (errObj.type === 'entity.parse.failed' || (err instanceof SyntaxError && errObj.status === 400))) {
    res.status(400).json({ error: 'Malformed JSON request payload.' });
    return;
  }
  if (errObj && errObj.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request payload exceeds allowed size limit.' });
    return;
  }
  console.error(`[API ERROR] ${req.method} ${req.originalUrl}:`, err instanceof Error ? err.message : err);
  if (req.originalUrl.startsWith('/api')) {
    res.status(500).json({ error: 'An internal server error occurred.' });
    return;
  }
  res.status(500).send('Internal Server Error');
});

// ==================== VITE / STATIC SERVING ====================
async function startServer() {
  startAutoBackupScheduler('live');
  startAutoBackupScheduler('test');
  const httpServer = http.createServer(app);

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'public/.well-known/assetlinks.json'),
      path.resolve(process.cwd(), 'dist/.well-known/assetlinks.json'),
    ];
    const found = candidates.find((p) => fs.existsSync(p));
    if (!found) {
      res.status(404).json({
        error: 'assetlinks.json not configured yet. Add PWABuilder assetlinks.json to public/.well-known/assetlinks.json after APK signing.',
      });
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(found);
  });

  if (process.env.NODE_ENV !== 'production') {
    const isHmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      plugins: isHmrDisabled
        ? [
            {
              name: 'disable-vite-client-ws-when-hmr-off',
              enforce: 'post',
              transform(code, id) {
                const cleanId = id.split('?')[0];
                if (cleanId.endsWith('/vite/dist/client/client.mjs')) {
                  return code
                    .replaceAll(
                      'await wsTransport.connect(handlers);',
                      '/* HMR disabled: no-op connect */',
                    )
                    .replace(
                      'await wsTransport.disconnect();',
                      '/* HMR disabled: no-op disconnect */',
                    )
                    .replace(
                      'wsTransport.send(data);',
                      '/* HMR disabled: no-op send */',
                    );
                }
                return null;
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        forwardConsole: false,
        ws: isHmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.json')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
          if (filePath.endsWith('manifest.json')) {
            res.setHeader('Content-Type', 'application/manifest+json');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    const defaultMode = getProcessDefaultAppMode();
    runWithAppMode(defaultMode, () => {
      const adminCnt = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
      console.log(
        `BIR listening on http://0.0.0.0:${PORT} | defaultMode=${defaultMode.toUpperCase()} | switchAllowed=${isEnvSwitchAllowed()} | adminCount=${adminCnt} | started=${SERVER_STARTED_AT}`
      );
    });
  });
}

startServer();
