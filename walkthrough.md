# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Session & Cookie Storage Consistency | `server/db.ts` | 642 | Session backfill migration used double-quoted empty strings inside SQL literals, causing strict SQLite query errors during server startup. | High | Fixed | Replaced SQLite string literals with single quotes (`''`) and backfilled unique session IDs, IP tracking, and idle expiration windows. |
| Password Hashing & Brute-Force Protection | `server/auth.ts` | 59 | Authentication relied on basic hashing without per-account lockout or automated migration on older accounts. | High | Fixed | Upgraded password hashing to cost-12 `bcrypt` with automatic rehash on sign-in, 5-attempt lockout (`423 Locked`), and strong password validation. |
| Two-Factor Authentication & Recovery Encryption | `server/security.ts` | 45 | TOTP authenticator support and encrypted storage for secondary verification factors were missing. | High | Fixed | Added RFC 6238 TOTP 2FA, 8 one-time hashed recovery codes, and AES-256-GCM field encryption (`DATA_ENCRYPTION_KEY` -> HKDF) for stored secrets. |
| Super Admin & Multi-Role Access Isolation | `server/auth.ts` | 371 | Any admin could invoke privileged system operations, and public sign-in lacked unusual-location detection for administrators. | High | Fixed | Added `is_super_admin` owner guard on `/api/security/*`, blocked privileged self-registration (`403` + critical alert), and added unusual Admin login alerts. |
| File Upload Spoofing & HTTP Hardening | `server/security.ts` | 469 | Uploaded images/PDFs checked declared MIME types without verifying file header signatures, and API routes lacked CSP and rate tiers. | Medium | Fixed | Added magic-byte binary header validation (`PNG`, `JPEG`, `WebP`, `PDF`), strict CSP & security headers, CSRF origin/header verification, and tiered rate limits. |
| Payment Fraud, Webhooks & Disaster Recovery | `server.ts` | 2957 | UPI references lacked global duplicate enforcement, webhook signature validation was absent, and automated DB backups were missing. | High | Fixed | Blocked cross-booking duplicate UPI UTR IDs (`409`), added raw-body HMAC verification on `/api/webhooks/razorpay`, hash-chained audit logs, and automated `VACUUM INTO` backups. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Environment Variables | `.env.example` | Server keys (`ADMIN_PASSCODE`, `DATA_ENCRYPTION_KEY`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_KEY_SECRET`, `SMS_OTP_API_KEY`) stay strictly server-side in `process.env` and never enter `VITE_*` browser bundles. |
| Parameterized Database Queries | `server/db.ts` | All SQL reads and mutations use parameterized prepared statements and application-enforced user/team/role ownership filters. |
| Tamper-Resistant Audit Chain | `server/security.ts` | Security actions and denied admin access attempts write SHA-256 hash-chained records to `security_audit_logs`, verifiable end-to-end (`118` entries intact). |
| Automated Verified Backups | `server/security.ts` | Startup and 12-hour SQLite `VACUUM INTO` snapshots store SHA-256 checksums and support integrity-checked restore with an automatic `pre_restore` safety snapshot. |
| Client-Side State & XSS Hygiene | `src/components/AuthModal.tsx` | All React views bind text through JSX escaping without `innerHTML`/`dangerouslySetInnerHTML`, and enforce password complexity plus 2FA prompts cleanly. |

### Pending External Configuration (User Action)
- **Secrets Modal Variables**: Configure `DATA_ENCRYPTION_KEY` (32+ chars), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GOOGLE_OAUTH_CLIENT_ID`, and `SMS_OTP_API_KEY` in AI Studio Secrets when moving from preview to live production gateways.
- **Architectural Notes**: SQLite enforces strict row isolation in the backend API layer rather than native multi-tenant database-engine RLS, and in-memory rate-limit counters reset upon server restart.

---

## PoC Verification

### Unauthenticated / Cross-Role Privilege Escalation & Self-Signup Block

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Role Enforcement / Privileged Signup Bypass |
| Impact | High |
| Affected File | `server.ts:547`, `server/auth.ts:371` |
| Test Scenario | `POST /api/auth/register` with `{"role":"admin"}` and `GET /api/security/overview` called by a `customer` and a non-owner secondary `admin` |

#### How It Was Fixed
Public registration permits only `customer`, `worker`, and `machine_owner`, raising a critical alert and returning `403` for any privileged role; `/api/security/*` additionally requires `role === 'admin' && is_super_admin === 1`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Public `POST /api/auth/register` receives `role: 'admin'` | Enters signup handler (`server.ts:547`) |
| 2 | Allowlist rejects `'admin'`, logs `blocked_privileged_signup` and raises critical alert | Blocked with `403` |
| 3 | `GET /api/security/overview` with customer or secondary admin token hits `requireSuperAdminAudited` (`server.ts:148`) | Denied with `403` and audit log entry |
| 4 | Same request with `is_super_admin === 1` owner token succeeds | Returns telemetry (`200`) with `auditIntegrity.intact === true` |

#### Conclusion
**Fix Verified** - Privileged self-registration and unauthorized access to Super Admin endpoints are consistently blocked and audited.

---

### Brute-Force Lockout, 2FA Enforcement & Session Revocation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Credential Brute-Force & Stale Session Persistence |
| Impact | High |
| Affected File | `server.ts:755`, `server.ts:921`, `server.ts:1210`, `server.ts:1358` |
| Test Scenario | Five consecutive wrong passwords followed by valid password, 2FA login without code vs. valid TOTP, recovery-code password reset, and `POST /api/auth/logout-all` |

#### How It Was Fixed
Failed logins increment `failed_login_count` and trigger a 15-minute `locked_until` (`423 Locked`) on threshold; MFA-enabled accounts require a valid RFC 6238 6-digit code or single-use recovery code; password resets and logout-all revoke active sessions immediately.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | 5 wrong password attempts hit `POST /api/auth/login` (`server.ts:755`) | Each returns `401` and increments failure counter |
| 2 | 6th login attempt even with valid password checks `locked_until` (`server.ts:780`) | Blocked with `423 Locked` |
| 3 | MFA-enabled user logs in without `mfaCode` (`server.ts:921`) | Blocked with `403 { requiresMfa: true }`; succeeds (`200`) with TOTP |
| 4 | Recovery-code password reset (`server.ts:1210`) & `logout-all` (`server.ts:1358`) execute | Prior bearer token returns `401` on `GET /api/auth/me` |

#### Conclusion
**Fix Verified** - Accounts lock after repeated failures, 2FA cannot be bypassed, and revoked sessions are rejected immediately.

---

### CSRF Guard, Magic-Byte Upload Validation & Anti-Fraud Payment Checks

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Site Request Forgery, Spoofed Upload & Duplicate Payment Reuse |
| Impact | High |
| Affected File | `server/auth.ts:302`, `server/security.ts:560`, `server.ts:2975`, `server.ts:3228` |
| Test Scenario | Cookie-only `POST /api/auth/logout-all` without `X-Requested-With`, PNG upload containing HTML bytes, duplicate UPI UTR submitted by another customer, and unsigned Razorpay webhook payload |

#### How It Was Fixed
Cookie-authenticated mutations require a matching `Origin` or `X-Requested-With: XMLHttpRequest`; `/api/uploads` inspects decoded binary magic bytes; UPI submissions block cross-booking UTR reuse (`409` + alert); and `/api/webhooks/razorpay` checks raw-body HMAC signatures.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cookie mutation omits `X-Requested-With` (`server/auth.ts:323`) | Rejected with `403` |
| 2 | `POST /api/uploads` decodes payload containing `<html>alert(1)</html>` claiming `image/png` (`server/security.ts:560`) | Rejected with `400` |
| 3 | Second booking submits already-used UTR `UTRTEST...` (`server.ts:2975`) | Rejected with `409 Conflict` |
| 4 | `POST /api/webhooks/razorpay` arrives with invalid signature (`server.ts:3239`) | Rejected (`401` / `503`) |

#### Conclusion
**Fix Verified** - Cross-origin cookie mutations, spoofed uploads, duplicate UTR reuse, and unverified webhooks are all blocked at the server boundary.
