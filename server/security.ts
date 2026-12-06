import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response } from 'express';
import { db, newId } from './db.ts';
import { createNotification } from './auth.ts';
import { emitToAdmins } from './realtime.ts';
import { getAdminPasscodeForMode, getCurrentAppMode, getEncryptionSecretForMode, getEnvPaths, runWithAppMode, type AppMode } from './envConfig.ts';

function getActiveBackupDir(): string {
  const dir = getEnvPaths(getCurrentAppMode()).backupDir;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

const EPHEMERAL_FALLBACK_SEED = crypto.randomBytes(32);

export function getClientIp(req: Request): string {
  const raw = (req.ip || req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '').trim();
  return (raw || 'unknown').slice(0, 64);
}

export function getUserAgent(req: Request): string {
  return String(req.headers['user-agent'] || 'unknown').slice(0, 220);
}

export function maskIdentifier(identifier: string): string {
  const s = identifier.trim();
  if (!s) return 'unknown';
  if (s.includes('@')) {
    const [local, domain] = s.split('@');
    const safeLocal = local.length <= 2 ? `${local[0] || '*'}*` : `${local.slice(0, 2)}***`;
    return `${safeLocal}@${domain || 'domain'}`;
  }
  if (/^\+?\d{7,15}$/.test(s)) {
    return `${s.slice(0, 2)}******${s.slice(-2)}`;
  }
  if (s.length <= 4) return '****';
  return `${s.slice(0, 3)}***${s.slice(-2)}`;
}

// ==================== FIELD-LEVEL AES-256-GCM ENCRYPTION ====================
export function getFieldEncryptionKeyInfo(): {
  key: Buffer;
  source: 'DATA_ENCRYPTION_KEY' | 'ADMIN_PASSCODE_DERIVED' | 'EPHEMERAL';
  persistent: boolean;
  keyVersion: 'v1' | 'v2';
  warning: string | null;
} {
  const mode = getCurrentAppMode();
  const rawKey = getEncryptionSecretForMode(mode);
  if (rawKey.length >= 16) {
    const derived = Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(rawKey, 'utf8'), Buffer.from(`bir-field-enc-${mode}-v1`, 'utf8'), Buffer.from('aes-256-gcm', 'utf8'), 32)
    );
    const warning = rawKey.length < 32 ? 'DATA_ENCRYPTION_KEY is shorter than recommended 32 characters.' : null;
    return { key: derived, source: 'DATA_ENCRYPTION_KEY', persistent: true, keyVersion: 'v2', warning };
  }
  const adminPass = getAdminPasscodeForMode(mode);
  if (adminPass.length >= 6) {
    const derived = Buffer.from(
      crypto.hkdfSync('sha256', Buffer.from(adminPass, 'utf8'), Buffer.from(`bir-pass-enc-${mode}-v1`, 'utf8'), Buffer.from('aes-256-gcm', 'utf8'), 32)
    );
    return {
      key: derived,
      source: 'ADMIN_PASSCODE_DERIVED',
      persistent: true,
      keyVersion: 'v1',
      warning: 'CRITICAL: DATA_ENCRYPTION_KEY is not set; falling back to ADMIN_PASSCODE-derived key.',
    };
  }
  const derived = Buffer.from(
    crypto.hkdfSync('sha256', EPHEMERAL_FALLBACK_SEED, Buffer.from(`bir-ephemeral-${mode}-v1`, 'utf8'), Buffer.from('aes-256-gcm', 'utf8'), 32)
  );
  return {
    key: derived,
    source: 'EPHEMERAL',
    persistent: false,
    keyVersion: 'v1',
    warning: 'CRITICAL CONFIGURATION WARNING: DATA_ENCRYPTION_KEY is missing. Encrypted MFA secrets will not persist across restarts until DATA_ENCRYPTION_KEY is configured.',
  };
}

function getLegacyFallbackKeys(): Buffer[] {
  const keys: Buffer[] = [];
  const mode = getCurrentAppMode();
  const adminPass = getAdminPasscodeForMode(mode);
  if (adminPass.length >= 6) {
    keys.push(
      Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(adminPass, 'utf8'), Buffer.from('aism-pass-enc-v1', 'utf8'), Buffer.from('aes-256-gcm', 'utf8'), 32)
      )
    );
  }
  const rawKey = getEncryptionSecretForMode(mode);
  if (rawKey.length >= 16) {
    keys.push(
      Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(rawKey, 'utf8'), Buffer.from('aism-field-enc-v1', 'utf8'), Buffer.from('aes-256-gcm', 'utf8'), 32)
      )
    );
  }
  return keys;
}

export function warnIfEncryptionKeyMissing(): void {
  const info = getFieldEncryptionKeyInfo();
  if (info.source !== 'DATA_ENCRYPTION_KEY') {
    console.warn(`[SECURITY WARNING] ${info.warning}`);
    try {
      const existing = db
        .prepare("SELECT id FROM security_alerts WHERE category = 'encryption_config' AND status = 'open' LIMIT 1")
        .get();
      if (!existing) {
        raiseSecurityAlert({
          severity: info.persistent ? 'high' : 'critical',
          category: 'encryption_config',
          title: 'DATA_ENCRYPTION_KEY Missing in Server Environment',
          description: info.warning || 'Set a 32+ character DATA_ENCRYPTION_KEY in environment secrets.',
        });
      }
    } catch {
      // Non-fatal during bootstrap
    }
  }
}

export function encryptField(plaintext: string): string {
  const { key, keyVersion } = getFieldEncryptionKeyInfo();
  const keyTag = crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  if (keyVersion === 'v2') {
    return `v2:${keyTag}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptField(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split(':');
  let ivHex = '';
  let tagHex = '';
  let dataHex = '';

  if (payload.startsWith('v2:') && parts.length === 5) {
    [, , ivHex, tagHex, dataHex] = parts;
  } else if (payload.startsWith('v1:') && parts.length === 4) {
    [, ivHex, tagHex, dataHex] = parts;
  } else {
    return null;
  }

  const primary = getFieldEncryptionKeyInfo().key;
  const candidateKeys = [primary, ...getLegacyFallbackKeys()];
  for (const key of candidateKeys) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      // try fallback key version if rotated
    }
  }
  return null;
}

// ==================== RFC 6238 TOTP 2FA ENGINE ====================
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

export function buildOtpAuthUri(accountLabel: string, secret: string, issuer = 'BIRSuperApp'): string {
  const label = encodeURIComponent(`${issuer}:${accountLabel}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

function generateHotpAtCounter(secretBase32: string, counter: number): string {
  const key = decodeBase32(secretBase32);
  const msg = Buffer.alloc(8);
  let tmp = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = tmp & 0xff;
    tmp = Math.floor(tmp / 256);
  }
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, rawCode: string, windowSteps = 1): boolean {
  const clean = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  const supplied = Buffer.from(clean, 'utf8');
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = generateHotpAtCounter(secretBase32, currentStep + delta);
    const expected = Buffer.from(candidate, 'utf8');
    if (expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied)) {
      return true;
    }
  }
  return false;
}

// ==================== ONE-TIME RECOVERY CODES ====================
export function hashRecoveryCode(userId: string, rawCode: string): string {
  const normalized = rawCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(`${userId}:${normalized}`).digest('hex');
}

export function generateRecoveryCodesForUser(userId: string, count = 8): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(8);
    let token = '';
    for (let j = 0; j < 8; j++) {
      token += alphabet[bytes[j] % alphabet.length];
    }
    codes.push(`${token.slice(0, 4)}-${token.slice(4)}`);
  }

  const now = new Date().toISOString();
  db.prepare('DELETE FROM security_recovery_codes WHERE user_id = ?').run(userId);
  const ins = db.prepare(
    'INSERT INTO security_recovery_codes (id, user_id, code_hash, used, created_at) VALUES (?, ?, ?, 0, ?)'
  );
  for (const c of codes) {
    ins.run(newId('rec'), userId, hashRecoveryCode(userId, c), now);
  }
  return codes;
}

export function consumeRecoveryCode(userId: string, rawCode: string): boolean {
  const codeHash = hashRecoveryCode(userId, rawCode);
  const row = db
    .prepare('SELECT id FROM security_recovery_codes WHERE user_id = ? AND code_hash = ? AND used = 0 LIMIT 1')
    .get(userId, codeHash) as { id: string } | undefined;
  if (!row) return false;
  const upd = db
    .prepare('UPDATE security_recovery_codes SET used = 1, used_at = ? WHERE id = ? AND used = 0')
    .run(new Date().toISOString(), row.id);
  return Number(upd.changes || 0) === 1;
}

// ==================== TAMPER-RESISTANT HASH-CHAINED AUDIT LOGS ====================
const GENESIS_HASH = '0'.repeat(64);

function computeAuditEntryHash(input: {
  prevHash: string;
  id: string;
  createdAt: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  status: string;
  metadataJson: string;
}): string {
  const canonical = [
    input.prevHash,
    input.id,
    input.createdAt,
    input.actorUserId,
    input.actorRole,
    input.action,
    input.targetType,
    input.targetId,
    input.status,
    input.metadataJson,
  ].join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function recordAuditLog(params: {
  actorUserId?: string;
  actorRole?: string;
  actorLabel?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  ipAddress?: string;
  userAgent?: string;
  status?: 'success' | 'denied' | 'alert';
  metadata?: Record<string, unknown>;
}): void {
  const id = newId('aud');
  const createdAt = new Date().toISOString();
  const actorUserId = (params.actorUserId || '').slice(0, 80);
  const actorRole = (params.actorRole || 'anonymous').slice(0, 40);
  const actorLabel = (params.actorLabel || '').slice(0, 120);
  const action = params.action.slice(0, 80);
  const targetType = (params.targetType || '').slice(0, 60);
  const targetId = (params.targetId || '').slice(0, 80);
  const ipAddress = (params.ipAddress || '').slice(0, 64);
  const userAgent = (params.userAgent || '').slice(0, 220);
  const status = params.status || 'success';
  const metadataJson = JSON.stringify(params.metadata || {});

  const writeEntry = () => {
    const latest = db
      .prepare('SELECT entry_hash FROM security_audit_logs ORDER BY rowid DESC LIMIT 1')
      .get() as { entry_hash: string } | undefined;
    const prevHash = latest?.entry_hash || GENESIS_HASH;
    const entryHash = computeAuditEntryHash({
      prevHash,
      id,
      createdAt,
      actorUserId,
      actorRole,
      action,
      targetType,
      targetId,
      status,
      metadataJson,
    });
    db.prepare(`
      INSERT INTO security_audit_logs (
        id, actor_user_id, actor_role, actor_label, action, target_type, target_id,
        ip_address, user_agent, status, metadata_json, prev_hash, entry_hash, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      actorUserId,
      actorRole,
      actorLabel,
      action,
      targetType,
      targetId,
      ipAddress,
      userAgent,
      status,
      metadataJson,
      prevHash,
      entryHash,
      createdAt
    );
  };

  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      writeEntry();
      db.exec('COMMIT');
    } catch (innerErr) {
      db.exec('ROLLBACK');
      throw innerErr;
    }
  } catch {
    // Fallback if caller already holds an open SQLite transaction
    writeEntry();
  }
}

export function verifyAuditLogChain(): {
  intact: boolean;
  checkedCount: number;
  brokenLogId: string | null;
  reason: string | null;
} {
  const rows = db
    .prepare(`
      SELECT id, actor_user_id, actor_role, action, target_type, target_id, status, metadata_json, prev_hash, entry_hash, created_at
      FROM security_audit_logs
      ORDER BY rowid ASC
    `)
    .all() as Array<{
    id: string;
    actor_user_id: string;
    actor_role: string;
    action: string;
    target_type: string;
    target_id: string;
    status: string;
    metadata_json: string;
    prev_hash: string;
    entry_hash: string;
    created_at: string;
  }>;

  let expectedPrev = GENESIS_HASH;
  for (const r of rows) {
    if (r.prev_hash !== expectedPrev) {
      return {
        intact: false,
        checkedCount: rows.length,
        brokenLogId: r.id,
        reason: `Broken chain link at ${r.id}`,
      };
    }
    const recomputed = computeAuditEntryHash({
      prevHash: r.prev_hash,
      id: r.id,
      createdAt: r.created_at,
      actorUserId: r.actor_user_id,
      actorRole: r.actor_role,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      status: r.status,
      metadataJson: r.metadata_json,
    });
    if (recomputed !== r.entry_hash) {
      return {
        intact: false,
        checkedCount: rows.length,
        brokenLogId: r.id,
        reason: `Checksum mismatch at ${r.id}`,
      };
    }
    expectedPrev = r.entry_hash;
  }
  return { intact: true, checkedCount: rows.length, brokenLogId: null, reason: null };
}

// ==================== SECURITY ALERTS & OWNER NOTIFICATIONS ====================
export function notifySuperAdmins(title: string, body: string, relatedId = ''): void {
  const owners = db
    .prepare("SELECT id FROM users WHERE (role = 'super_admin' OR (role = 'admin' AND is_super_admin = 1)) AND status = 'active'")
    .all() as Array<{ id: string }>;
  const targets =
    owners.length > 0
      ? owners
      : (db.prepare("SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND status = 'active'").all() as Array<{ id: string }>);

  for (const owner of targets) {
    const notif = createNotification(owner.id, 'security_alert', title, body, 'admin', relatedId);
    emitToAdmins('notification', notif);
  }
  emitToAdmins('security_alert', { title, body, relatedId });
}

export function raiseSecurityAlert(params: {
  severity: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  title: string;
  description: string;
  userId?: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
  notifyOwner?: boolean;
}): string {
  const id = newId('alrt');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO security_alerts (id, severity, category, title, description, user_id, ip_address, metadata_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(
    id,
    params.severity,
    params.category.slice(0, 60),
    params.title.slice(0, 140),
    params.description.slice(0, 600),
    params.userId || '',
    params.ipAddress || '',
    JSON.stringify(params.metadata || {}),
    now
  );

  if (params.notifyOwner || params.severity === 'high' || params.severity === 'critical') {
    notifySuperAdmins(`Security Alert: ${params.title}`, params.description, id);
  }
  return id;
}

export function recordLoginEvent(params: {
  userId?: string;
  identifier: string;
  roleAttempted: string;
  ipAddress: string;
  userAgent: string;
  success: boolean;
  failureReason?: string;
  isSuspicious?: boolean;
}): void {
  db.prepare(`
    INSERT INTO security_login_events (
      id, user_id, identifier_masked, role_attempted, ip_address, user_agent, success, failure_reason, is_suspicious, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId('lgn'),
    params.userId || '',
    maskIdentifier(params.identifier),
    params.roleAttempted.slice(0, 30),
    params.ipAddress.slice(0, 64),
    params.userAgent.slice(0, 220),
    params.success ? 1 : 0,
    (params.failureReason || '').slice(0, 140),
    params.isSuspicious ? 1 : 0,
    new Date().toISOString()
  );
}

// ==================== HTTP SECURITY HEADERS & RATE LIMITING ====================
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self), payment=(self)');

  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // CSP tailored for React + Vite + Google Maps + Google Fonts while blocking object/base injection
  const isProd = process.env.NODE_ENV === 'production';
  const scriptSrc = isProd
    ? "'self' https://maps.googleapis.com https://maps.gstatic.com https://accounts.google.com https://checkout.razorpay.com"
    : "'self' 'unsafe-inline' 'unsafe-eval' https://maps.googleapis.com https://maps.gstatic.com https://accounts.google.com https://checkout.razorpay.com";

  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      `script-src ${scriptSrc}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https://maps.googleapis.com https://maps.gstatic.com https://*.googleusercontent.com https://*.razorpay.com",
      "media-src 'self' blob:",
      "connect-src 'self' ws: wss: https://maps.googleapis.com https://oauth2.googleapis.com https://api.razorpay.com https://lumberjack.razorpay.com",
      "frame-src 'self' https://accounts.google.com https://api.razorpay.com https://checkout.razorpay.com",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
    ].join('; ')
  );

  next();
}

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateLimitStore.entries()) {
    if (now > v.resetAt) rateLimitStore.delete(k);
  }
}, 5 * 60 * 1000).unref();

export function createRateLimiter(options: {
  bucket: string;
  windowMs: number;
  max: number;
  message?: string;
  alertOnExceed?: boolean;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const key = `${options.bucket}:${ip}`;
    const now = Date.now();
    let entry = rateLimitStore.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 1, resetAt: now + options.windowMs };
      rateLimitStore.set(key, entry);
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, options.max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      if (options.alertOnExceed && entry.count === options.max + 1) {
        raiseSecurityAlert({
          severity: 'medium',
          category: 'rate_limit',
          title: `Rate limit exceeded (${options.bucket})`,
          description: `Repeated high-frequency requests detected on ${req.method} ${req.originalUrl} from IP ${ip}.`,
          ipAddress: ip,
          metadata: { bucket: options.bucket, path: req.originalUrl },
        });
      }
      res.status(429).json({
        error: options.message || `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }

    next();
  };
}

// ==================== UPLOAD MAGIC-BYTE VALIDATION ====================
export function verifyBufferMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'video/mp4') {
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mimeType === 'video/webm') {
    return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  }
  return false;
}

// ==================== DATABASE BACKUP & RECOVERY ENGINE ====================
function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

export function resolveSafeBackupPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]+\.db$/.test(filename)) return null;
  const backupDir = getActiveBackupDir();
  const resolved = path.resolve(backupDir, filename);
  if (!resolved.startsWith(backupDir + path.sep)) return null;
  return resolved;
}

export function createDatabaseBackup(
  triggerType: 'auto' | 'manual' | 'pre_restore',
  createdBy: string
): {
  id: string;
  filename: string;
  sizeBytes: number;
  sha256Checksum: string;
  triggerType: string;
  createdAt: string;
} {
  const id = newId('bkp');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `bir-${triggerType}-${stamp}-${id.slice(-4)}.db`;
  const targetPath = resolveSafeBackupPath(filename);
  if (!targetPath) {
    throw new Error('Invalid backup target path.');
  }
  const escapedPath = targetPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escapedPath}'`);

  const stat = fs.statSync(targetPath);
  const checksum = computeFileSha256(targetPath);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO security_backups (id, filename, size_bytes, sha256_checksum, trigger_type, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, 'completed', ?, ?)
  `).run(id, filename, stat.size, checksum, triggerType, createdBy, now);

  // Prune auto backups older than latest 14
  if (triggerType === 'auto') {
    const oldAuto = db
      .prepare("SELECT id, filename FROM security_backups WHERE trigger_type = 'auto' ORDER BY created_at DESC LIMIT -1 OFFSET 14")
      .all() as Array<{ id: string; filename: string }>;
    for (const old of oldAuto) {
      const p = resolveSafeBackupPath(old.filename);
      if (p && fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore cleanup failure
        }
      }
      db.prepare('DELETE FROM security_backups WHERE id = ?').run(old.id);
    }
  }

  return {
    id,
    filename,
    sizeBytes: stat.size,
    sha256Checksum: checksum,
    triggerType,
    createdAt: now,
  };
}

export function reconcileBackupRecords(): { removedAutoCount: number; totalTracked: number } {
  const rows = db
    .prepare('SELECT id, filename, trigger_type FROM security_backups ORDER BY created_at DESC')
    .all() as Array<{ id: string; filename: string; trigger_type: string }>;
  let removedAutoCount = 0;
  for (const r of rows) {
    const filePath = resolveSafeBackupPath(r.filename);
    const exists = Boolean(filePath && fs.existsSync(filePath));
    if (!exists && r.trigger_type === 'auto') {
      db.prepare('DELETE FROM security_backups WHERE id = ?').run(r.id);
      removedAutoCount += 1;
    }
  }
  const remaining = (db.prepare('SELECT COUNT(*) as c FROM security_backups').get() as { c: number }).c;
  return { removedAutoCount, totalTracked: remaining };
}

export function listBackupsWithStatus(limit = 40): Array<Record<string, unknown>> {
  reconcileBackupRecords();
  const rows = db
    .prepare('SELECT * FROM security_backups ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown> & { filename: string }>;
  return rows.map((row) => {
    const filePath = resolveSafeBackupPath(row.filename);
    const fileExists = Boolean(filePath && fs.existsSync(filePath));
    return {
      ...row,
      file_exists: fileExists,
    };
  });
}

export function verifyBackupIntegrity(backupId: string): {
  valid: boolean;
  checksumMatch: boolean;
  sqliteIntegrityOk: boolean;
  reason?: string;
} {
  const row = db.prepare('SELECT * FROM security_backups WHERE id = ?').get(backupId) as
    | { id: string; filename: string; sha256_checksum: string }
    | undefined;
  if (!row) {
    return { valid: false, checksumMatch: false, sqliteIntegrityOk: false, reason: 'Backup record not found.' };
  }
  const filePath = resolveSafeBackupPath(row.filename);
  if (!filePath || !fs.existsSync(filePath)) {
    return { valid: false, checksumMatch: false, sqliteIntegrityOk: false, reason: 'Backup file missing from storage.' };
  }

  const currentChecksum = computeFileSha256(filePath);
  const checksumMatch = currentChecksum === row.sha256_checksum;
  let sqliteIntegrityOk = false;
  try {
    const checkDb = new DatabaseSync(filePath, { readOnly: true });
    const res = checkDb.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
    sqliteIntegrityOk = res?.integrity_check === 'ok';
    checkDb.close();
  } catch {
    sqliteIntegrityOk = false;
  }

  return {
    valid: checksumMatch && sqliteIntegrityOk,
    checksumMatch,
    sqliteIntegrityOk,
    reason: !checksumMatch ? 'SHA-256 checksum mismatch' : !sqliteIntegrityOk ? 'SQLite integrity check failed' : undefined,
  };
}

const RESTORABLE_TABLES = [
  'platform_settings',
  'categories',
  'services',
  'advertisements',
  'users',
  'sessions',
  'otp_tokens',
  'customer_profiles',
  'worker_profiles',
  'seller_profiles',
  'machine_owners',
  'machine_listings',
  'bookings',
  'booking_messages',
  'payments',
  'reviews',
  'notifications',
  'addresses',
  'documents',
  'complaints',
  'support_messages',
  'platform_commissions',
  'role_switch_requests',
  'referrals',
  'referral_rewards',
  'staff_profiles',
  'security_recovery_codes',
  'uploaded_files',
  'shop_products',
  'shop_orders',
  'rides',
  'resale_listings',
  'resale_offers',
  'resale_orders',
  'deliveries',
  'partner_payouts',
  'open_requests',
  'open_request_bids',
  'smart_quotes',
  'price_watches',
  'family_groups',
  'family_members',
  'reward_transactions',
  'ai_sessions',
  'webhook_events',
] as const;

export function testBackupRestoreToStaging(backupId: string): {
  ok: boolean;
  integrityOk: boolean;
  foreignKeyViolations: number;
  restoredTables: number;
  mismatchedTables: string[];
} {
  const verification = verifyBackupIntegrity(backupId);
  if (!verification.valid) {
    throw new Error(verification.reason || 'Backup verification failed.');
  }
  const row = db.prepare('SELECT id, filename FROM security_backups WHERE id = ?').get(backupId) as { id: string; filename: string };
  const filePath = resolveSafeBackupPath(row.filename);
  if (!filePath) throw new Error('Invalid backup filename.');

  const stagingPath = path.join(getActiveBackupDir(), `_staging_verify_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.db`);
  fs.copyFileSync(filePath, stagingPath);
  const stagingDb = new DatabaseSync(stagingPath);
  try {
    const srcDb = new DatabaseSync(filePath, { readOnly: true });
    const srcTables = new Set(
      (srcDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name)
    );
    const mismatchedTables: string[] = [];
    let restoredTables = 0;

    stagingDb.exec('PRAGMA foreign_keys = OFF;');
    stagingDb.exec(`ATTACH DATABASE '${filePath.replace(/'/g, "''")}' AS bkp_src;`);
    stagingDb.exec('BEGIN IMMEDIATE');
    for (const table of [...RESTORABLE_TABLES].reverse()) {
      if (srcTables.has(table)) {
        stagingDb.exec(`DELETE FROM main.${table}`);
      }
    }
    for (const table of RESTORABLE_TABLES) {
      if (!srcTables.has(table)) continue;
      const mainCols = new Set(
        (stagingDb.prepare(`PRAGMA main.table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name)
      );
      const srcCols = (stagingDb.prepare(`PRAGMA bkp_src.table_info(${table})`).all() as Array<{ name: string }>)
        .map((c) => c.name)
        .filter((c) => mainCols.has(c));
      if (srcCols.length === 0) continue;
      const colList = srcCols.join(', ');
      stagingDb.exec(`INSERT INTO main.${table} (${colList}) SELECT ${colList} FROM bkp_src.${table}`);
      const expectedCnt = (srcDb.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as { c: number }).c;
      const actualCnt = (stagingDb.prepare(`SELECT COUNT(*) as c FROM main.${table}`).get() as { c: number }).c;
      if (expectedCnt !== actualCnt) mismatchedTables.push(table);
      restoredTables += 1;
    }
    stagingDb.exec('COMMIT');
    stagingDb.exec('DETACH DATABASE bkp_src;');
    stagingDb.exec('PRAGMA foreign_keys = ON;');
    srcDb.close();

    const integrityRow = stagingDb.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;
    const fkRows = stagingDb.prepare('PRAGMA foreign_key_check').all() as Array<unknown>;
    const integrityOk = integrityRow?.integrity_check === 'ok';
    return {
      ok: integrityOk && fkRows.length === 0 && mismatchedTables.length === 0,
      integrityOk,
      foreignKeyViolations: fkRows.length,
      restoredTables,
      mismatchedTables,
    };
  } finally {
    try {
      stagingDb.close();
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
    } catch {
      // ignore
    }
  }
}

export function restoreDatabaseBackup(backupId: string, actorId: string): { restoredFrom: string; preRestoreBackupId: string; integrityOk: boolean } {
  const verification = verifyBackupIntegrity(backupId);
  if (!verification.valid) {
    throw new Error(verification.reason || 'Backup verification failed before restore.');
  }
  const row = db.prepare('SELECT * FROM security_backups WHERE id = ?').get(backupId) as { id: string; filename: string };
  const filePath = resolveSafeBackupPath(row.filename);
  if (!filePath) throw new Error('Invalid backup filename.');

  // Take safety snapshot before overwriting active state
  const preRestore = createDatabaseBackup('pre_restore', actorId);
  const escaped = filePath.replace(/'/g, "''");

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec(`ATTACH DATABASE '${escaped}' AS restore_src;`);
  db.exec('BEGIN IMMEDIATE');
  try {
    const srcTables = new Set(
      (
        db
          .prepare("SELECT name FROM restore_src.sqlite_master WHERE type = 'table'")
          .all() as Array<{ name: string }>
      ).map((t) => t.name)
    );

    for (const table of [...RESTORABLE_TABLES].reverse()) {
      if (srcTables.has(table)) {
        db.exec(`DELETE FROM main.${table}`);
      }
    }
    for (const table of RESTORABLE_TABLES) {
      if (!srcTables.has(table)) continue;
      const mainCols = new Set(
        (db.prepare(`PRAGMA main.table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name)
      );
      const srcCols = (db.prepare(`PRAGMA restore_src.table_info(${table})`).all() as Array<{ name: string }>)
        .map((c) => c.name)
        .filter((c) => mainCols.has(c));
      if (srcCols.length === 0) continue;
      const colList = srcCols.join(', ');
      db.exec(`INSERT INTO main.${table} (${colList}) SELECT ${colList} FROM restore_src.${table}`);
    }

    db.prepare("UPDATE security_backups SET status = 'restored' WHERE id = ?").run(backupId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    db.exec('DETACH DATABASE restore_src;');
    db.exec('PRAGMA foreign_keys = ON;');
    throw err;
  }
  db.exec('DETACH DATABASE restore_src;');
  db.exec('PRAGMA foreign_keys = ON;');
  const postIntegrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined;

  return { restoredFrom: row.filename, preRestoreBackupId: preRestore.id, integrityOk: postIntegrity?.integrity_check === 'ok' };
}

export function startAutoBackupScheduler(mode: AppMode = 'live'): void {
  runWithAppMode(mode, () => {
    try {
      reconcileBackupRecords();
      const latest = db
        .prepare('SELECT filename, created_at FROM security_backups ORDER BY created_at DESC LIMIT 1')
        .get() as { filename: string; created_at: string } | undefined;
      const latestPath = latest ? resolveSafeBackupPath(latest.filename) : null;
      const latestExists = Boolean(latestPath && fs.existsSync(latestPath));
      const ageMs = latest ? Date.now() - new Date(latest.created_at).getTime() : Infinity;
      if (!latest || !latestExists || ageMs > 12 * 60 * 60 * 1000) {
        createDatabaseBackup('auto', 'scheduler');
      }
    } catch {
      // Non-fatal on startup
    }
  });

  setInterval(() => {
    runWithAppMode(mode, () => {
      try {
        createDatabaseBackup('auto', 'scheduler');
      } catch {
        // Non-fatal background tick
      }
    });
  }, 12 * 60 * 60 * 1000).unref();
}
