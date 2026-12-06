import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { db, newId } from './db.ts';
import { getCurrentAppMode, getEnvPaths } from './envConfig.ts';

export type UserRole =
  | 'customer'
  | 'worker'
  | 'service_provider'
  | 'technician'
  | 'delivery_partner'
  | 'seller'
  | 'machine_owner'
  | 'support'
  | 'manager'
  | 'employee'
  | 'admin'
  | 'super_admin';

export const WORKER_LIKE_ROLES: readonly UserRole[] = [
  'worker',
  'service_provider',
  'technician',
  'delivery_partner',
];

export function isWorkerLikeRole(role: string): boolean {
  return (WORKER_LIKE_ROLES as readonly string[]).includes(role);
}

export function isSuperAdminUser(user: { role?: string; is_super_admin?: number } | null | undefined): boolean {
  return Boolean(user && (user.role === 'super_admin' || (user.role === 'admin' && user.is_super_admin === 1)));
}

export function isAdminUser(user: { role?: string; is_super_admin?: number } | null | undefined): boolean {
  return Boolean(user && (user.role === 'admin' || user.role === 'super_admin'));
}

export const STAFF_PERMISSION_KEYS = [
  'view_analytics',
  'manage_bookings',
  'verify_kyc',
  'manage_support',
  'manage_catalog',
  'view_team',
  'manage_delivery',
  'manage_resale',
  'manage_finance',
  'manage_users',
  'manage_security',
  'manage_settings',
] as const;

export type StaffPermissionKey = (typeof STAFF_PERMISSION_KEYS)[number];

export const MANAGER_OPERATIONAL_PERMISSIONS: readonly StaffPermissionKey[] = [
  'view_analytics',
  'manage_bookings',
  'verify_kyc',
  'manage_support',
  'manage_catalog',
  'view_team',
  'manage_delivery',
  'manage_resale',
];

export interface StaffProfileSummary {
  id: string;
  staff_code: string;
  staff_role: 'manager' | 'employee' | 'support';
  manager_user_id: string | null;
  department: string;
  designation: string;
  bio: string;
  permissions: StaffPermissionKey[];
  is_active: number;
}

export interface AuthUser {
  id: string;
  full_name: string;
  email: string | null;
  mobile: string | null;
  role: UserRole;
  status: 'active' | 'suspended';
  avatar_url: string;
  preferred_language: string;
  state: string;
  district: string;
  village: string;
  pin_code: string;
  address: string;
  lat: number | null;
  lng: number | null;
  email_verified: number;
  mobile_verified: number;
  referral_code?: string | null;
  referred_by_user_id?: string | null;
  is_super_admin: number;
  mfa_enabled: number;
  session_id?: string;
  staff_profile?: StaffProfileSummary | null;
}

const BCRYPT_ROUNDS = 12;

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

export function needsPasswordRehash(storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  return !storedHash.startsWith('$2a$') && !storedHash.startsWith('$2b$') && !storedHash.startsWith('$2y$');
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    try {
      return bcrypt.compareSync(password, storedHash);
    } catch {
      return false;
    }
  }
  // Legacy scrypt verification for seamless backward compatibility with existing accounts
  if (!storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getIdleWindowMs(role: string): number {
  return role === 'admin' || role === 'super_admin' || role === 'manager' || role === 'support'
    ? 4 * 60 * 60 * 1000
    : 24 * 60 * 60 * 1000;
}

function getAbsoluteWindowMs(role: string): number {
  return role === 'admin' || role === 'super_admin' ? 7 * 24 * 60 * 60 * 1000 : 14 * 24 * 60 * 60 * 1000;
}

const MAX_ACTIVE_SESSIONS_PER_USER = 10;

export function createSession(
  userId: string,
  options?: { ipAddress?: string; userAgent?: string; mfaVerified?: boolean; role?: string }
): { token: string; sessionId: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const sessionId = newId('ses');
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const role = options?.role || 'customer';
  const expiresAt = new Date(nowMs + getAbsoluteWindowMs(role)).toISOString();
  const idleExpiresAt = new Date(nowMs + getIdleWindowMs(role)).toISOString();

  // Prune expired sessions and enforce per-user active session concurrency limit
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND (expires_at <= ? OR (idle_expires_at != \'\' AND idle_expires_at <= ?))').run(
    userId,
    nowIso,
    nowIso
  );
  const oldestExcess = db
    .prepare(
      'SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY COALESCE(last_seen_at, created_at) DESC LIMIT -1 OFFSET ?'
    )
    .all(userId, MAX_ACTIVE_SESSIONS_PER_USER - 1) as Array<{ token_hash: string }>;
  if (oldestExcess.length > 0) {
    const delStmt = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
    for (const s of oldestExcess) {
      delStmt.run(s.token_hash);
    }
  }

  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, ip_address, user_agent, last_seen_at, idle_expires_at, mfa_verified, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sessionId,
    tokenHash,
    userId,
    (options?.ipAddress || '').slice(0, 64),
    (options?.userAgent || '').slice(0, 220),
    nowIso,
    idleExpiresAt,
    options?.mfaVerified ? 1 : 0,
    expiresAt,
    nowIso
  );
  return { token, sessionId, expiresAt };
}

export function revokeAllUserSessions(userId: string, exceptTokenHash?: string): number {
  if (exceptTokenHash) {
    const r = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, exceptTokenHash);
    return Number(r.changes || 0);
  }
  const r = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return Number(r.changes || 0);
}

export function setSessionCookie(res: Response, token: string): void {
  const cookieName = getEnvPaths(getCurrentAppMode()).sessionCookieName;
  res.setHeader(
    'Set-Cookie',
    `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${14 * 24 * 3600}`
  );
}

export function clearSessionCookie(res: Response): void {
  const cookieName = getEnvPaths(getCurrentAppMode()).sessionCookieName;
  res.setHeader(
    'Set-Cookie',
    `${cookieName}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieName = getEnvPaths(getCurrentAppMode()).sessionCookieName;
  if (cookies[cookieName]) return cookies[cookieName];
  return null;
}

export function getUserFromRequest(req: Request): AuthUser | null {
  const token = extractToken(req);
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db.prepare(`
    SELECT u.id, u.full_name, u.email, u.mobile, u.role, u.status, u.avatar_url,
           u.preferred_language, u.state, u.district, u.village, u.pin_code,
           u.address, u.lat, u.lng, u.email_verified, u.mobile_verified,
           u.referral_code, u.referred_by_user_id,
           u.is_super_admin, u.mfa_enabled, u.locked_until,
           s.id as session_id, s.expires_at, s.idle_expires_at, s.last_seen_at,
           sp.id as sp_id, sp.staff_code as sp_code, sp.staff_role as sp_role,
           sp.manager_user_id as sp_manager_user_id, sp.department as sp_department,
           sp.designation as sp_designation, sp.bio as sp_bio,
           sp.permissions_json as sp_permissions_json, sp.is_active as sp_is_active
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN staff_profiles sp ON sp.user_id = u.id
    WHERE s.token_hash = ?
  `).get(tokenHash) as
    | (Omit<AuthUser, 'staff_profile'> & {
        locked_until: string | null;
        session_id: string | null;
        expires_at: string;
        idle_expires_at: string | null;
        last_seen_at: string | null;
        sp_id: string | null;
        sp_code: string | null;
        sp_role: 'manager' | 'employee' | 'support' | null;
        sp_manager_user_id: string | null;
        sp_department: string | null;
        sp_designation: string | null;
        sp_bio: string | null;
        sp_permissions_json: string | null;
        sp_is_active: number | null;
      })
    | undefined;

  if (!row) return null;
  const nowMs = Date.now();
  if (new Date(row.expires_at).getTime() < nowMs) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  if (row.idle_expires_at && new Date(row.idle_expires_at).getTime() < nowMs) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  if (row.status === 'suspended') return null;
  if (row.locked_until && new Date(row.locked_until).getTime() > nowMs) {
    return null;
  }

  if ((row.role === 'manager' || row.role === 'employee') && (!row.sp_id || row.sp_is_active !== 1)) {
    return null;
  }
  if (row.role === 'support' && row.sp_id && row.sp_is_active !== 1) {
    return null;
  }

  // Slide idle window if last_seen_at is older than 60 seconds
  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (!lastSeenMs || nowMs - lastSeenMs > 60 * 1000) {
    const nextIdle = new Date(nowMs + getIdleWindowMs(row.role)).toISOString();
    db.prepare('UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE token_hash = ?').run(
      new Date(nowMs).toISOString(),
      nextIdle,
      tokenHash
    );
  }

  let parsedPerms: StaffPermissionKey[] = [];
  if (row.sp_permissions_json) {
    try {
      const arr = JSON.parse(row.sp_permissions_json) as unknown[];
      if (Array.isArray(arr)) {
        parsedPerms = arr.filter((p): p is StaffPermissionKey =>
          typeof p === 'string' && (STAFF_PERMISSION_KEYS as readonly string[]).includes(p)
        );
      }
    } catch {
      parsedPerms = [];
    }
  }

  const staff_profile: StaffProfileSummary | null =
    row.sp_id && row.sp_code && row.sp_role
      ? {
          id: row.sp_id,
          staff_code: row.sp_code,
          staff_role: row.sp_role,
          manager_user_id: row.sp_manager_user_id,
          department: row.sp_department || 'Operations',
          designation: row.sp_designation || '',
          bio: row.sp_bio || '',
          permissions: parsedPerms,
          is_active: row.sp_is_active ?? 1,
        }
      : null;

  const {
    locked_until: _lock,
    expires_at: _exp,
    idle_expires_at: _idle,
    last_seen_at: _last,
    sp_id: _spId,
    sp_code: _spCode,
    sp_role: _spRole,
    sp_manager_user_id: _spMgr,
    sp_department: _spDept,
    sp_designation: _spDesig,
    sp_bio: _spBio,
    sp_permissions_json: _spPerms,
    sp_is_active: _spActive,
    ...user
  } = row;
  return { ...user, session_id: row.session_id || undefined, staff_profile };
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  rawBody?: Buffer;
}

export function verifyCsrfForCookieMutations(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  // Signed external webhooks verify HMAC signature instead of browser CSRF headers
  if (req.path === '/api/webhooks/razorpay') {
    next();
    return;
  }
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (hasBearer) {
    next();
    return;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieName = getEnvPaths(getCurrentAppMode()).sessionCookieName;
  if (!cookies[cookieName]) {
    next();
    return;
  }
  const rawHost = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  const host = rawHost ? rawHost.split(',')[0].trim() : '';
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';

  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (host && originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
    res.status(403).json({ error: 'Cross-origin request blocked by CSRF protection.' });
    return;
  }

  if (referer) {
    try {
      const refererHost = new URL(referer).host;
      if (host && refererHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
    res.status(403).json({ error: 'Invalid request referer.' });
    return;
  }

  const xRequestedWith = req.headers['x-requested-with'];
  if (xRequestedWith === 'XMLHttpRequest') {
    next();
    return;
  }
  res.status(403).json({ error: 'Invalid request origin or missing security header.' });
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.user ?? getUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const allowed = roles.includes(user.role) || (roles.includes('admin') && isSuperAdminUser(user));
    if (!allowed) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    req.user = user;
    next();
  };
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = req.user ?? getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!isSuperAdminUser(user)) {
    res.status(403).json({ error: 'Only the authorized Super Admin owner can access Security & Backup controls.' });
    return;
  }
  req.user = user;
  next();
}

export function hasStaffPermission(user: AuthUser | null | undefined, permission: StaffPermissionKey): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  if (permission === 'manage_security') return false;
  if (user.role === 'admin') return true;
  if (user.role === 'manager') {
    return (MANAGER_OPERATIONAL_PERMISSIONS as readonly string[]).includes(permission);
  }
  if (user.role === 'support') {
    if (permission === 'manage_support' || permission === 'manage_bookings') return true;
    return Boolean(
      user.staff_profile &&
        user.staff_profile.is_active === 1 &&
        (MANAGER_OPERATIONAL_PERMISSIONS as readonly string[]).includes(permission) &&
        user.staff_profile.permissions.includes(permission)
    );
  }
  if (user.role === 'employee') {
    if (permission === 'manage_settings' || permission === 'manage_users') return false;
    return Boolean(
      user.staff_profile &&
        user.staff_profile.is_active === 1 &&
        user.staff_profile.permissions.includes(permission)
    );
  }
  return false;
}

export function requireStaffPermission(permission: StaffPermissionKey) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.user ?? getUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (hasStaffPermission(user, permission)) {
      req.user = user;
      next();
      return;
    }
    res.status(403).json({ error: `Permission denied: "${permission}" access is required.` });
  };
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return 'Verified Contact';
  const clean = phone.replace(/\s+/g, '');
  if (clean.length < 4) return '******';
  return `${clean.slice(0, 2)}******${clean.slice(-2)}`;
}

export function createNotification(
  userId: string,
  type: string,
  title: string,
  body: string,
  linkTab = 'bookings',
  relatedId = ''
): { id: string; user_id: string; type: string; title: string; body: string; link_tab: string; related_id: string; is_read: number; created_at: string } {
  const id = newId('notif');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO notifications (id, user_id, type, title, body, link_tab, related_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, userId, type, title, body, linkTab, relatedId, now);
  return { id, user_id: userId, type, title, body, link_tab: linkTab, related_id: relatedId, is_read: 0, created_at: now };
}
