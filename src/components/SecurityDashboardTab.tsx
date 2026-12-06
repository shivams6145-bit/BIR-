import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Activity,
  DatabaseBackup,
  KeyRound,
  LockOpen,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  UserPlus,
  HardDriveDownload,
  FileCheck,
  RotateCcw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  AdminActiveSessionItem,
  AdminSecurityOverview,
  AuditLogEntry,
  LoginEventEntry,
  SecurityAlertItem,
  SecurityBackupItem,
} from '../types';

interface SecurityDashboardTabProps {
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}

type SecuritySubTab = 'overview' | 'alerts' | 'sessions' | 'audit' | 'logins' | 'backups' | 'access';

export function SecurityDashboardTab({ onError, onNotice }: SecurityDashboardTabProps) {
  const [subTab, setSubTab] = useState<SecuritySubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<AdminSecurityOverview | null>(null);
  const [alerts, setAlerts] = useState<SecurityAlertItem[]>([]);
  const [sessions, setSessions] = useState<AdminActiveSessionItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginEventEntry[]>([]);
  const [backups, setBackups] = useState<SecurityBackupItem[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | 'success' | 'denied' | 'alert'>('all');

  // Admin creation & recovery forms
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminMobile, setNewAdminMobile] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [recoverTargetId, setRecoverTargetId] = useState('');
  const [recoverNewPassword, setRecoverNewPassword] = useState('');
  const [recoverResetMfa, setRecoverResetMfa] = useState(false);
  const [recoveredCodes, setRecoveredCodes] = useState<string[] | null>(null);

  // Restore confirmation state
  const [restoreTargetId, setRestoreTargetId] = useState<string | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, al, ses, aud, lgn, bkp] = await Promise.all([
        apiRequest<AdminSecurityOverview>('/api/security/overview'),
        apiRequest<{ alerts: SecurityAlertItem[] }>('/api/security/alerts'),
        apiRequest<{ sessions: AdminActiveSessionItem[] }>('/api/security/sessions'),
        apiRequest<{ logs: AuditLogEntry[] }>(`/api/security/audit-logs?status=${auditFilter}`),
        apiRequest<{ events: LoginEventEntry[] }>('/api/security/login-events'),
        apiRequest<{ backups: SecurityBackupItem[] }>('/api/security/backups'),
      ]);
      setOverview(ov);
      setAlerts(al.alerts || []);
      setSessions(ses.sessions || []);
      setAuditLogs(aud.logs || []);
      setLoginEvents(lgn.events || []);
      setBackups(bkp.backups || []);
      if (!recoverTargetId && ov.adminsList.length > 0) {
        setRecoverTargetId(ov.adminsList[0].id);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load security telemetry.');
    } finally {
      setLoading(false);
    }
  }, [auditFilter, onError, recoverTargetId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAction = async (fn: () => Promise<unknown>, successMsg: string) => {
    setBusyAction(true);
    try {
      await fn();
      onNotice(successMsg);
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Security operation failed.');
    } finally {
      setBusyAction(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
        Loading Enterprise Security Center...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 rounded-2xl p-6 text-xs text-red-700 dark:text-red-300">
        Super Admin authorization is required to inspect Security &amp; Backup metrics.
      </div>
    );
  }

  const { metrics, auditIntegrity, configStatus } = overview;

  return (
    <div className="space-y-4">
      {/* Header & Sub-navigation */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-800 dark:text-blue-400" />
              <span>Enterprise Security &amp; Recovery Dashboard</span>
            </h2>
            <p className="text-xs text-slate-500">
              Restricted to Super Admin Owner · Real-time login telemetry, hash-chained audit logs, anti-fraud alerts, and verified SQLite backups
            </p>
          </div>
          <button
            type="button"
            disabled={loading || busyAction}
            onClick={loadAll}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
          {(
            [
              ['overview', 'Security Posture'],
              ['alerts', `Alerts (${metrics.openAlertsCount})`],
              ['sessions', `Sessions (${metrics.activeSessionsCount})`],
              ['audit', 'Audit Logs'],
              ['logins', 'Login History'],
              ['backups', `Backups (${backups.length})`],
              ['access', 'Admin & Access'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                subTab === key
                  ? 'bg-white dark:bg-slate-950 text-blue-800 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Login Attempts</div>
          <div className="font-display font-extrabold text-2xl font-mono tabular-nums mt-1">{metrics.totalLoginAttempts}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Failed Logins</div>
          <div className="font-display font-extrabold text-2xl font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {metrics.failedLoginAttempts}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Active Sessions</div>
          <div className="font-display font-extrabold text-2xl font-mono tabular-nums text-blue-800 dark:text-blue-400 mt-1">
            {metrics.activeSessionsCount}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Open Alerts</div>
          <div
            className={`font-display font-extrabold text-2xl font-mono tabular-nums mt-1 ${
              metrics.openAlertsCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {metrics.openAlertsCount}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Locked Accounts</div>
          <div className="font-display font-extrabold text-2xl font-mono tabular-nums mt-1">{metrics.lockedAccountsCount}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Admin 2FA</div>
          <div className="font-display font-extrabold text-2xl font-mono tabular-nums mt-1">
            {metrics.mfaAdminCount}/{metrics.totalAdminCount}
          </div>
        </div>
      </div>

      {/* Sub-tab Content */}
      {subTab === 'overview' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-sm flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-800 dark:text-blue-400" />
              <span>Security Configuration Status</span>
            </h3>
            <div className="space-y-2 text-xs">
              {[
                ['Bcrypt Password Hashing (12 rounds)', configStatus.bcryptPasswordHashing, 'Enforced'],
                ['Admin Passcode Protection (ADMIN_PASSCODE)', configStatus.adminPasscodeConfigured, configStatus.adminPasscodeConfigured ? 'Active' : 'Recommended in Secrets'],
                ['Admin 2FA (TOTP + Recovery Codes)', metrics.mfaAdminCount === metrics.totalAdminCount && metrics.totalAdminCount > 0, `${metrics.mfaAdminCount}/${metrics.totalAdminCount} enrolled`],
                ['CSRF & Origin Verification', configStatus.csrfProtection, 'Enforced'],
                ['Security Headers & CSP Policy', configStatus.securityHeadersAndCsp, 'Active'],
                ['Tiered API Rate Limiting', configStatus.rateLimitingActive, 'Active'],
                ['Upload Magic-Byte Signature Guard', configStatus.magicByteUploadValidation, 'Enforced'],
                ['AES-256-GCM Field Encryption', configStatus.fieldEncryptionPersistent, `${configStatus.fieldEncryptionSource}`],
                ['Razorpay Webhook HMAC Signature', configStatus.razorpayWebhookSecretConfigured, configStatus.razorpayWebhookSecretConfigured ? 'Configured' : 'Set RAZORPAY_WEBHOOK_SECRET'],
                ['Automated SQLite Backup Scheduler', true, `Every ${configStatus.autoBackupIntervalHours}h`],
                ['App-Scoped Row Access Policies (SQLite)', configStatus.sqliteAppScopedRls, 'Enforced in Queries'],
              ].map(([label, ok, detail]) => (
                <div key={String(label)} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="font-medium text-slate-700 dark:text-slate-200">{label}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold ${
                      ok
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {detail}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            {/* Audit Hash Chain Verification */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold text-sm flex items-center gap-2">
                  <Activity className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                  <span>Tamper-Resistant Audit Chain</span>
                </h3>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    handleAction(
                      () => apiRequest('/api/security/audit-logs/verify'),
                      auditIntegrity.intact
                        ? `Audit hash chain verified (${auditIntegrity.checkedCount} entries intact).`
                        : 'Audit chain check completed.'
                    )
                  }
                  className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Verify Integrity Now
                </button>
              </div>
              <div
                className={`p-3 rounded-xl border text-xs ${
                  auditIntegrity.intact
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {auditIntegrity.intact ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                  <span>
                    {auditIntegrity.intact
                      ? `SHA-256 Chain Intact (${auditIntegrity.checkedCount} entries verified)`
                      : `Chain Tampering Detected: ${auditIntegrity.reason}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Backup Status Summary */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold text-sm flex items-center gap-2">
                  <DatabaseBackup className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                  <span>Database Backup Status</span>
                </h3>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    handleAction(
                      () => apiRequest('/api/security/backups/create', { method: 'POST' }),
                      'Verified database snapshot created.'
                    )
                  }
                  className="min-h-[36px] px-3 rounded-lg bg-blue-800 text-white text-xs font-semibold"
                >
                  Create Snapshot
                </button>
              </div>
              {overview.latestBackup ? (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <div className="font-mono font-bold truncate">{overview.latestBackup.filename}</div>
                  <div className="text-slate-500 font-mono tabular-nums">
                    {(overview.latestBackup.size_bytes / 1024).toFixed(1)} KB · {overview.latestBackup.trigger_type} ·{' '}
                    {new Date(overview.latestBackup.created_at).toLocaleString()}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    SHA-256: {overview.latestBackup.sha256_checksum}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">No backup recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'alerts' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="font-display font-bold text-base flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-600" />
            <span>Suspicious Activity &amp; Anti-Fraud Alerts</span>
          </h3>
          {alerts.length === 0 ? (
            <p className="text-xs text-slate-500">No security alerts recorded.</p>
          ) : (
            <div className="space-y-2.5">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold uppercase ${
                          a.severity === 'critical' || a.severity === 'high'
                            ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {a.severity}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">{a.title}</span>
                      <span className="font-mono text-[11px] text-slate-500">[{a.status}]</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{a.description}</p>
                    <div className="font-mono text-[11px] text-slate-400">
                      {a.ip_address ? `IP ${a.ip_address} · ` : ''}
                      {new Date(a.created_at).toLocaleString()}
                    </div>
                  </div>
                  {a.status !== 'resolved' && (
                    <div className="flex gap-2">
                      {a.status === 'open' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            handleAction(
                              () => apiRequest(`/api/security/alerts/${a.id}`, { method: 'PATCH', body: { status: 'acknowledged' } }),
                              'Alert acknowledged.'
                            )
                          }
                          className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          handleAction(
                            () => apiRequest(`/api/security/alerts/${a.id}`, { method: 'PATCH', body: { status: 'resolved' } }),
                            'Alert marked resolved.'
                          )
                        }
                        className="min-h-[36px] px-3 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'sessions' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 overflow-x-auto">
          <h3 className="font-display font-bold text-base">Active Platform Sessions ({sessions.length})</h3>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="p-2.5">User</th>
                <th className="p-2.5">Role</th>
                <th className="p-2.5">IP &amp; Device</th>
                <th className="p-2.5">2FA</th>
                <th className="p-2.5">Last Active</th>
                <th className="p-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td className="p-2.5">
                    <div className="font-semibold">
                      {s.full_name} {s.is_current === 1 ? '(Current)' : ''}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{s.email || s.mobile}</div>
                  </td>
                  <td className="p-2.5 capitalize">{s.is_super_admin === 1 ? 'Super Admin' : s.role.replace('_', ' ')}</td>
                  <td className="p-2.5 max-w-xs">
                    <div className="font-mono">{s.ip_address || 'unknown'}</div>
                    <div className="text-[11px] text-slate-400 truncate">{s.user_agent}</div>
                  </td>
                  <td className="p-2.5 font-mono">{s.mfa_verified === 1 ? 'Verified' : 'Standard'}</td>
                  <td className="p-2.5 font-mono text-[11px]">{new Date(s.last_seen_at || s.created_at).toLocaleString()}</td>
                  <td className="p-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction || s.is_current === 1}
                        onClick={() =>
                          handleAction(
                            () => apiRequest(`/api/security/sessions/${s.id}`, { method: 'DELETE' }),
                            'Session terminated.'
                          )
                        }
                        className="px-2.5 py-1 rounded-lg border border-red-300 text-red-700 dark:text-red-300 font-semibold disabled:opacity-40"
                      >
                        Revoke
                      </button>
                      {s.is_current !== 1 && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            handleAction(
                              () => apiRequest(`/api/security/users/${s.user_id}/logout-all`, { method: 'POST' }),
                              `Signed out all sessions for ${s.full_name}.`
                            )
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1"
                        >
                          <LogOut className="w-3 h-3" /> All
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display font-bold text-base">Hash-Chained Admin &amp; Security Audit History</h3>
            <div className="flex items-center gap-2">
              <select
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value as 'all' | 'success' | 'denied' | 'alert')}
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="success">Success</option>
                <option value="denied">Denied</option>
                <option value="alert">Alerts</option>
              </select>
              <button
                type="button"
                disabled={busyAction}
                onClick={() =>
                  handleAction(
                    () => apiRequest('/api/security/audit-logs/verify'),
                    'Audit log chain verified.'
                  )
                }
                className="min-h-[36px] px-3 rounded-lg bg-blue-800 text-white text-xs font-semibold"
              >
                Verify Chain
              </button>
            </div>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="p-2.5">Timestamp</th>
                <th className="p-2.5">Actor</th>
                <th className="p-2.5">Action</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5">IP</th>
                <th className="p-2.5">Entry Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="p-2.5 font-mono text-[11px] whitespace-nowrap">{new Date(l.created_at).toLocaleString()}</td>
                  <td className="p-2.5">
                    <div className="font-semibold">{l.actor_label || l.actor_user_id || 'System'}</div>
                    <div className="text-[11px] text-slate-400">{l.actor_role}</div>
                  </td>
                  <td className="p-2.5 font-mono">{l.action}</td>
                  <td className="p-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold ${
                        l.status === 'success'
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                  <td className="p-2.5 font-mono text-[11px]">{l.ip_address || '-'}</td>
                  <td className="p-2.5 font-mono text-[11px] text-slate-400">{l.entry_hash.slice(0, 14)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'logins' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 overflow-x-auto">
          <h3 className="font-display font-bold text-base">Login Attempt Stream ({loginEvents.length})</h3>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="p-2.5">Time</th>
                <th className="p-2.5">Account</th>
                <th className="p-2.5">Role</th>
                <th className="p-2.5">Outcome</th>
                <th className="p-2.5">IP Address</th>
                <th className="p-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loginEvents.map((ev) => (
                <tr key={ev.id}>
                  <td className="p-2.5 font-mono text-[11px] whitespace-nowrap">{new Date(ev.created_at).toLocaleString()}</td>
                  <td className="p-2.5 font-mono">{ev.identifier_masked}</td>
                  <td className="p-2.5 capitalize">{ev.role_attempted}</td>
                  <td className="p-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold ${
                        ev.success === 1
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                      }`}
                    >
                      {ev.success === 1 ? 'Success' : 'Failed'}
                    </span>
                  </td>
                  <td className="p-2.5 font-mono text-[11px]">{ev.ip_address}</td>
                  <td className="p-2.5 font-mono text-[11px] text-slate-500">
                    {ev.failure_reason || (ev.is_suspicious === 1 ? 'suspicious_ip_or_device' : 'ok')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'backups' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base">Automated &amp; Manual Database Backups</h3>
              <p className="text-xs text-slate-500">
                Online SQLite VACUUM INTO snapshots stored under <span className="font-mono">data/backups/</span> with SHA-256 verification.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction}
              onClick={() =>
                handleAction(
                  () => apiRequest('/api/security/backups/create', { method: 'POST' }),
                  'Manual database backup snapshot completed.'
                )
              }
              className="min-h-[42px] px-4 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <HardDriveDownload className="w-4 h-4" /> Create Backup Now
            </button>
          </div>

          <div className="space-y-2.5">
            {backups.map((b) => (
              <div
                key={b.id}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 max-w-xl">
                  <div className="font-mono font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span>{b.filename}</span>
                    {b.file_exists === false && (
                      <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 text-[10px] font-sans font-semibold">
                        File missing on disk
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-slate-500 tabular-nums">
                    {(b.size_bytes / 1024).toFixed(1)} KB · Trigger: {b.trigger_type} · Status: {b.status} ·{' '}
                    {new Date(b.created_at).toLocaleString()}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 truncate">SHA-256: {b.sha256_checksum}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      handleAction(
                        () => apiRequest(`/api/security/backups/${b.id}/verify`, { method: 'POST' }),
                        'Backup SHA-256 checksum & SQLite PRAGMA integrity_check passed.'
                      )
                    }
                    className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold inline-flex items-center gap-1"
                  >
                    <FileCheck className="w-3.5 h-3.5" /> Verify
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      setRestoreTargetId(b.id);
                      setRestoreConfirmText('');
                    }}
                    className="min-h-[38px] px-3 rounded-lg border border-amber-400 text-amber-800 dark:text-amber-300 font-semibold inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restore
                  </button>
                </div>
              </div>
            ))}
          </div>

          {restoreTargetId && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2.5 text-xs">
              <div className="font-bold text-amber-900 dark:text-amber-200">
                Confirm Database Recovery (Pre-Restore Safety Snapshot Taken Automatically)
              </div>
              <p className="text-amber-800 dark:text-amber-300">
                Type <strong className="font-mono">RESTORE</strong> to replace active marketplace tables with the verified snapshot.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={restoreConfirmText}
                  onChange={(e) => setRestoreConfirmText(e.target.value)}
                  placeholder="Type RESTORE"
                  className="min-h-[40px] px-3 rounded-xl border border-amber-400 bg-white dark:bg-slate-950 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={busyAction || restoreConfirmText !== 'RESTORE'}
                  onClick={async () => {
                    await handleAction(
                      () =>
                        apiRequest(`/api/security/backups/${restoreTargetId}/restore`, {
                          method: 'POST',
                          body: { confirmText: restoreConfirmText },
                        }),
                      'Database state restored cleanly from verified backup.'
                    );
                    setRestoreTargetId(null);
                    setRestoreConfirmText('');
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-red-600 disabled:opacity-40 text-white font-semibold"
                >
                  Confirm Restore
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreTargetId(null)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'access' && (
        <div className="grid lg:grid-cols-2 gap-4">
          {/* Create Secondary Admin + Admin Recovery */}
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAction(
                  () =>
                    apiRequest('/api/security/admins', {
                      method: 'POST',
                      body: {
                        fullName: newAdminName,
                        email: newAdminEmail,
                        mobile: newAdminMobile,
                        ...(newAdminPassword ? { password: newAdminPassword } : {}),
                      },
                    }).then(() => {
                      setNewAdminName('');
                      setNewAdminEmail('');
                      setNewAdminMobile('');
                      setNewAdminPassword('');
                    }),
                  'Secondary Admin account provisioned securely.'
                );
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
            >
              <h3 className="font-display font-bold text-sm flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                <span>Provision Secondary Admin (Super Admin Only)</span>
              </h3>
              <p className="text-xs text-slate-500">
                Secondary admins sign in via Mobile OTP + Admin Passcode and cannot access the Super Admin Security &amp; Backup Center.
              </p>
              <input
                type="text"
                required
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="Administrator Full Name"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="tel"
                required
                value={newAdminMobile}
                onChange={(e) => setNewAdminMobile(e.target.value)}
                placeholder="10-digit Indian Mobile Number *"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
              <input
                type="email"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="admin@yourdomain.in"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="password"
                minLength={newAdminPassword ? 8 : undefined}
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="Optional internal recovery secret (leave blank for OTP-only)"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="min-h-[42px] px-4 rounded-xl bg-blue-800 text-white text-xs font-semibold"
              >
                Create Secondary Admin
              </button>
            </form>

            {/* Admin Account Recovery */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!recoverTargetId) return;
                setBusyAction(true);
                try {
                  const res = await apiRequest<{ ok: boolean; recoveryCodes: string[] }>(
                    `/api/security/admins/${recoverTargetId}/recover`,
                    {
                      method: 'POST',
                      body: { resetMfa: recoverResetMfa, newPassword: recoverNewPassword || undefined },
                    }
                  );
                  setRecoveredCodes(res.recoveryCodes || []);
                  setRecoverNewPassword('');
                  onNotice('Admin account unlocked and fresh emergency recovery codes generated.');
                  await loadAll();
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Recovery failed.');
                } finally {
                  setBusyAction(false);
                }
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
            >
              <h3 className="font-display font-bold text-sm flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                <span>Admin Account Recovery Process</span>
              </h3>
              <select
                value={recoverTargetId}
                onChange={(e) => setRecoverTargetId(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {overview.adminsList.map((adm) => (
                  <option key={adm.id} value={adm.id}>
                    {adm.full_name} ({adm.email}) {adm.is_super_admin === 1 ? '· Super Admin' : ''}
                  </option>
                ))}
              </select>
              <input
                type="password"
                value={recoverNewPassword}
                onChange={(e) => setRecoverNewPassword(e.target.value)}
                placeholder="Optional temporary strong password (leave blank to keep current)"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={recoverResetMfa} onChange={(e) => setRecoverResetMfa(e.target.checked)} />
                <span>Reset 2FA Authenticator binding during recovery</span>
              </label>
              <button
                type="submit"
                disabled={busyAction || !recoverTargetId}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
              >
                Execute Admin Recovery &amp; Issue Codes
              </button>
              {recoveredCodes && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                  <div className="font-bold">One-Time Emergency Recovery Codes (Save Securely):</div>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                    {recoveredCodes.map((c) => (
                      <div key={c} className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                        {c}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>
          </div>

          {/* Admin Directory & Locked/Flagged Accounts */}
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
              <h3 className="font-display font-bold text-sm">Administrator Accounts</h3>
              {overview.adminsList.map((adm) => (
                <div key={adm.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">
                      {adm.full_name} {adm.is_super_admin === 1 ? '(Super Admin Owner)' : '(Admin)'}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {adm.email || 'no email'}{adm.mobile ? ` · ${adm.mobile}` : ''} · 2FA: {adm.mfa_enabled === 1 ? 'Enabled' : 'Not set'} · Last IP: {adm.last_login_ip || 'n/a'}
                    </div>
                  </div>
                  {adm.is_super_admin !== 1 && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        handleAction(
                          () =>
                            apiRequest(`/api/admin/users/${adm.id}/status`, {
                              method: 'PATCH',
                              body: { status: adm.status === 'active' ? 'suspended' : 'active' },
                            }),
                          `Updated ${adm.full_name} status.`
                        )
                      }
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      {adm.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
              <h3 className="font-display font-bold text-sm">Locked or Flagged Accounts</h3>
              {overview.flaggedAccounts.length === 0 ? (
                <p className="text-xs text-slate-500">No locked or suspicious accounts detected.</p>
              ) : (
                overview.flaggedAccounts.map((acc) => (
                  <div key={acc.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">{acc.full_name} ({acc.role})</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        Failed attempts: {acc.failed_login_count} · IP: {acc.last_login_ip || 'n/a'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() =>
                        handleAction(
                          () => apiRequest(`/api/security/users/${acc.id}/unlock`, { method: 'POST' }),
                          `Unlocked and cleared flags for ${acc.full_name}.`
                        )
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-blue-800 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <LockOpen className="w-3.5 h-3.5" /> Unlock &amp; Clear
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
