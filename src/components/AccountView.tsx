import React, { useEffect, useState } from 'react';
import {
  User as UserIcon,
  MapPin,
  Heart,
  Receipt,
  Globe2,
  Sun,
  Moon,
  LogOut,
  Trash2,
  ShieldCheck,
  Briefcase,
  Tractor,
  FileText,
  X,
  Upload,
  Smartphone,
  KeyRound,
  Copy,
  ExternalLink,
  Store,
} from 'lucide-react';
import { apiRequest, setAuthToken, uploadFileAsBase64 } from '../lib/api';
import { SUPPORTED_LANGUAGES, t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';
import { ReferralCard } from './ReferralCard';
import {
  AddressItem,
  IndiaStateNode,
  MachineListing,
  ReferralSummary,
  User,
  UserSessionItem,
  WorkerListing,
} from '../types';

interface PaymentRecord {
  id: string;
  booking_code: string;
  service_title: string;
  method: string;
  payment_channel?: string;
  gateway_order_id?: string;
  transaction_id?: string;
  amount: number;
  status: string;
  refund_status?: string;
  receipt_number: string | null;
  upi_reference_id: string | null;
  created_at: string;
}

interface RoleReqRecord {
  id: string;
  requested_role: string;
  status: string;
  admin_notes: string;
  created_at: string;
}

interface AccountViewProps {
  user: User | null;
  lang: string;
  theme: 'light' | 'dark';
  uiMode?: 'simple' | 'smart';
  onToggleUiMode?: () => void;
  indiaLocations: IndiaStateNode[];
  addresses: AddressItem[];
  workers: WorkerListing[];
  machines: MachineListing[];
  savedWorkerIds: string[];
  savedMachineIds: string[];
  referralSummary: ReferralSummary | null;
  referralDiscountDefault: number;
  onChangeLang: (code: string) => void;
  onToggleTheme: () => void;
  onRequireAuth: (mode?: 'login' | 'register' | 'admin') => void;
  onUserUpdated: (user: User | null) => void;
  onRefreshAddresses: () => void;
  onNavigate: (tab: string) => void;
  onBookWorker: (w: WorkerListing) => void;
  onBookMachine: (m: MachineListing) => void;
}

export function AccountView({
  user,
  lang,
  theme,
  uiMode = 'smart',
  onToggleUiMode,
  indiaLocations,
  addresses,
  workers,
  machines,
  savedWorkerIds,
  savedMachineIds,
  referralSummary,
  referralDiscountDefault,
  onChangeLang,
  onToggleTheme,
  onRequireAuth,
  onUserUpdated,
  onRefreshAddresses,
  onNavigate,
  onBookWorker,
  onBookMachine,
}: AccountViewProps) {
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || '');
  const [stateName, setStateName] = useState(user?.state || 'Maharashtra');
  const [districtName, setDistrictName] = useState(user?.district || 'Pune');
  const [villageName, setVillageName] = useState(user?.village || '');
  const [pinCode, setPinCode] = useState(user?.pin_code || '');
  const [addressLine, setAddressLine] = useState(user?.address || '');

  const [newAddrLabel, setNewAddrLabel] = useState('Home');
  const [newAddrText, setNewAddrText] = useState('');
  const [newAddrPin, setNewAddrPin] = useState('');

  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [roleRequests, setRoleRequests] = useState<RoleReqRecord[]>([]);
  const [switchRoleTarget, setSwitchRoleTarget] = useState<
    'worker' | 'technician' | 'delivery_partner' | 'ride_driver' | 'seller' | 'machine_owner'
  >('worker');
  const [switchNotes, setSwitchNotes] = useState('');

  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [policyModal, setPolicyModal] = useState<'privacy' | 'terms' | 'cancellation' | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Account Security: Sessions & 2FA
  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [mfaSetupSecret, setMfaSetupSecret] = useState<string | null>(null);
  const [mfaSetupUri, setMfaSetupUri] = useState<string | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disableMfaCode, setDisableMfaCode] = useState('');

  const loadSessions = async () => {
    try {
      const s = await apiRequest<{ sessions: UserSessionItem[] }>('/api/auth/sessions');
      setSessions(s.sessions || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (user) {
      setFullName(user.full_name);
      setAvatarUrl(user.avatar_url || '');
      setStateName(user.state || 'Maharashtra');
      setDistrictName(user.district || 'Pune');
      setVillageName(user.village || '');
      setPinCode(user.pin_code || '');
      setAddressLine(user.address || '');

      Promise.all([
        apiRequest<{ payments: PaymentRecord[] }>('/api/payments'),
        apiRequest<{ requests: RoleReqRecord[] }>('/api/role-requests'),
        apiRequest<{ sessions: UserSessionItem[] }>('/api/auth/sessions'),
      ])
        .then(([p, r, s]) => {
          setPayments(p.payments || []);
          setRoleRequests(r.requests || []);
          setSessions(s.sessions || []);
        })
        .catch(() => {});
    }
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: {
          fullName,
          avatarUrl,
          preferredLanguage: lang,
          state: stateName,
          district: districtName,
          village: villageName,
          pinCode,
          address: addressLine,
        },
      });
      onUserUpdated(res.user);
      setFeedback({ kind: 'info', text: 'Profile and address preferences saved.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/addresses', {
        method: 'POST',
        body: {
          label: newAddrLabel,
          fullAddress: newAddrText,
          state: stateName,
          district: districtName,
          village: villageName,
          pinCode: newAddrPin || pinCode || '411001',
          isDefault: addresses.length === 0,
        },
      });
      setNewAddrText('');
      setNewAddrPin('');
      onRefreshAddresses();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not add address.' });
    }
  };

  const handleRoleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const requestedRole = switchRoleTarget === 'ride_driver' ? 'worker' : switchRoleTarget;
      const skillsList = switchNotes.split(',').map((s) => s.trim()).filter(Boolean);
      const details =
        switchRoleTarget === 'ride_driver'
          ? {
              workerCategory: 'Ride Drivers',
              skills: skillsList.length > 0 ? skillsList : ['Bike Taxi', 'Auto / Cab Ride'],
            }
          : switchRoleTarget === 'technician'
            ? {
                workerCategory: 'Mobile & Appliance Technicians',
                skills: skillsList.length > 0 ? skillsList : ['Mobile & Electronics Repair'],
              }
            : switchRoleTarget === 'delivery_partner'
              ? {
                  workerCategory: 'Delivery Partners',
                  skills: skillsList.length > 0 ? skillsList : ['Parcel Delivery', 'Local Courier'],
                }
              : switchRoleTarget === 'worker'
                ? { skills: skillsList }
                : switchRoleTarget === 'seller'
                  ? { shopName: switchNotes }
                  : { businessName: switchNotes };
      await apiRequest('/api/role-requests', {
        method: 'POST',
        body: {
          requestedRole,
          details,
        },
      });
      setSwitchNotes('');
      setFeedback({ kind: 'info', text: 'Role switch request submitted for Admin approval.' });
      const r = await apiRequest<{ requests: RoleReqRecord[] }>('/api/role-requests');
      setRoleRequests(r.requests || []);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Request failed.' });
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    onUserUpdated(null);
  };

  const handleLogoutAllDevices = async () => {
    await apiRequest('/api/auth/logout-all', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    onUserUpdated(null);
  };

  const handleStartMfaSetup = async () => {
    setFeedback(null);
    try {
      const res = await apiRequest<{ secret: string; otpAuthUri: string }>('/api/auth/mfa/setup', { method: 'POST' });
      setMfaSetupSecret(res.secret);
      setMfaSetupUri(res.otpAuthUri);
      setRecoveryCodes(null);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not initiate 2FA setup.' });
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; recoveryCodes: string[] }>('/api/auth/mfa/verify', {
        method: 'POST',
        body: { code: mfaVerifyCode.trim() },
      });
      setRecoveryCodes(res.recoveryCodes || []);
      setMfaSetupSecret(null);
      setMfaSetupUri(null);
      setMfaVerifyCode('');
      if (user) {
        onUserUpdated({ ...user, mfa_enabled: 1 });
      }
      setFeedback({ kind: 'info', text: 'Two-factor authentication enabled! Save your recovery codes safely.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : '2FA verification failed.' });
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/auth/mfa/disable', {
        method: 'POST',
        body: { code: disableMfaCode.trim() },
      });
      setDisableMfaCode('');
      setRecoveryCodes(null);
      if (user) {
        onUserUpdated({ ...user, mfa_enabled: 0 });
      }
      setFeedback({ kind: 'info', text: 'Two-factor authentication has been disabled.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not disable 2FA.' });
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await apiRequest('/api/auth/account', { method: 'DELETE', body: { confirmText: deleteConfirm } });
      setAuthToken(null);
      onUserUpdated(null);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Account deletion failed.' });
    }
  };

  const savedWorkers = workers.filter((w) => savedWorkerIds.includes(w.id));
  const savedMachines = machines.filter((m) => savedMachineIds.includes(m.id));
  const districts = indiaLocations.find((s) => s.state === stateName)?.districts || [];

  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
    const nextDistricts = indiaLocations.find((s) => s.state === nextState)?.districts || [];
    if (nextDistricts.length > 0) {
      setDistrictName(nextDistricts[0].district);
    } else {
      setDistrictName('');
    }
  };

  useEffect(() => {
    if (districts.length > 0 && !districts.some((d) => d.district === districtName)) {
      setDistrictName(districts[0].district);
    }
  }, [districts, districtName]);

  return (
    <div className="space-y-6">
      {/* Guest or Signed-in Banner */}
      {!user ? (
        <div className="p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display font-bold text-xl">My Account & Preferences</h1>
            <p className="text-xs text-slate-500">
              Sign in or create a Customer, Service Worker, or Machine Owner account to save addresses, view receipts, and manage bookings.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onRequireAuth('login')}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onRequireAuth('register')}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => onRequireAuth('admin')}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Admin Access
            </button>
          </div>
        </div>
      ) : (
        <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {avatarUrl ? (
              <img src={avatarUrl} alt={user.full_name} className="w-14 h-14 rounded-2xl object-cover border" />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-blue-800 text-white flex items-center justify-center font-display font-bold text-xl">
                {user.full_name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="font-display font-bold text-lg">{user.full_name}</h1>
              <div className="text-xs text-slate-500 font-mono-num">
                {user.mobile || user.email} · Role: <strong className="capitalize text-blue-800 dark:text-blue-400">{user.role.replace('_', ' ')}</strong>
                {user.staff_profile?.staff_code ? ` · ID: ${user.staff_profile.staff_code}` : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['worker', 'service_provider', 'technician', 'delivery_partner'] as const).includes(user.role as 'worker') && (
              <button type="button" onClick={() => onNavigate('worker_dashboard')} className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <Briefcase className="w-4 h-4" />
                {user.role === 'technician'
                  ? 'Technician Desk'
                  : user.role === 'delivery_partner'
                    ? 'Delivery Partner'
                    : 'Worker Dashboard'}
              </button>
            )}
            {user.role === 'seller' && (
              <button type="button" onClick={() => onNavigate('seller_dashboard')} className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <Store className="w-4 h-4" /> Seller Shop Dashboard
              </button>
            )}
            {user.role === 'machine_owner' && (
              <button type="button" onClick={() => onNavigate('owner_dashboard')} className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <Tractor className="w-4 h-4" /> Machine Owner Dashboard
              </button>
            )}
            {(user.role === 'manager' || user.role === 'employee' || user.role === 'support') && (
              <button type="button" onClick={() => onNavigate('staff_portal')} className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <Briefcase className="w-4 h-4" /> {user.role === 'manager' ? 'Manager Team Portal' : user.role === 'support' ? 'Support Desk' : 'Employee Workspace'}
              </button>
            )}
            {(user.role === 'admin' || user.role === 'super_admin') && (
              <button type="button" onClick={() => onNavigate('admin')} className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Admin Console
              </button>
            )}
            <button type="button" onClick={() => onNavigate('one_track')} className="min-h-[42px] px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 text-xs font-semibold">
              {lang === 'hi' ? 'लाइव ट्रैक' : 'One Tracking'}
            </button>
            <button type="button" onClick={() => onNavigate('super_hub')} className="min-h-[42px] px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 text-xs font-semibold">
              {lang === 'hi' ? 'फैमिली व रिवॉर्ड्स' : 'Family & Rewards'}
            </button>
            <button type="button" onClick={handleLogout} className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5">
              <LogOut className="w-4 h-4" /> {t('logout', lang)}
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            feedback.kind === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Language & Theme Settings (Available for all users) */}
      <div className="grid md:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-display font-bold text-base">
            <Globe2 className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <span>{t('chooseLanguage', lang)}</span>
          </div>
          <select
            value={lang}
            onChange={(e) => onChangeLang(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeName} — {l.name}
              </option>
            ))}
          </select>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="font-display font-bold text-base">App Theme &amp; Display Mode</div>
            <p className="text-xs text-slate-500">Switch Light/Dark theme or {t('simpleMode', lang)} / {t('smartMode', lang)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onToggleUiMode && (
              <button
                type="button"
                onClick={onToggleUiMode}
                className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 ${
                  uiMode === 'simple'
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                <span>{uiMode === 'simple' ? `${t('simpleMode', lang)} (On)` : `${t('smartMode', lang)} (On)`}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleTheme}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-2"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-blue-800" />}
              <span>{theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* App Install / Download Card */}
      <PWAInstallButton variant="card" />

      {/* Referral Program Dashboard */}
      {user && (
        <ReferralCard
          summary={referralSummary}
          discountDefault={referralDiscountDefault}
          onRefresh={onRefreshAddresses}
          onBookNow={() => onNavigate('workers')}
        />
      )}

      {user && (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Edit Profile */}
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 font-display font-bold text-base">
              <UserIcon className="w-4 h-4 text-blue-700" />
              <span>Edit Profile & Address</span>
            </div>
            <div className="flex items-center gap-3">
              <label className="min-h-[40px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Upload Profile Photo</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const url = await uploadFileAsBase64(file, 'avatar');
                      setAvatarUrl(url);
                    } catch (err) {
                      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Profile photo upload failed.' });
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
            <input type="text" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="House / Street / Village Landmark" className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
            <div className="grid grid-cols-2 gap-2.5">
              <select value={stateName} onChange={(e) => handleStateChange(e.target.value)} className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs">
                {indiaLocations.map((s) => (
                  <option key={s.state} value={s.state}>{s.state}</option>
                ))}
              </select>
              <select value={districtName} onChange={(e) => setDistrictName(e.target.value)} className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs">
                {districts.map((d) => (
                  <option key={d.district} value={d.district}>{d.district}</option>
                ))}
              </select>
              <input type="text" value={villageName} onChange={(e) => setVillageName(e.target.value)} placeholder="Village / Town" className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
              <input type="text" value={pinCode} onChange={(e) => setPinCode(e.target.value)} placeholder="PIN Code" className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num" />
            </div>
            <button type="submit" className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold">
              Save Profile Changes
            </button>
          </form>

          {/* Saved Addresses & Approved Role Switch */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-display font-bold text-base">
                <MapPin className="w-4 h-4 text-emerald-600" />
                <span>Saved Service Addresses ({addresses.length})</span>
              </div>
              <form onSubmit={handleAddAddress} className="grid grid-cols-3 gap-2">
                <input type="text" value={newAddrLabel} onChange={(e) => setNewAddrLabel(e.target.value)} placeholder="Label (Home/Farm)" className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
                <input type="text" required value={newAddrText} onChange={(e) => setNewAddrText(e.target.value)} placeholder="Full address" className="col-span-2 min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
                <input type="text" required value={newAddrPin} onChange={(e) => setNewAddrPin(e.target.value)} placeholder="PIN Code" className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num" />
                <button type="submit" className="col-span-2 min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                  Add Address
                </button>
              </form>
              <div className="space-y-2 text-xs">
                {addresses.map((a) => (
                  <div key={a.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2">
                    <div>
                      <strong>{a.label}</strong> · {a.full_address}, {a.district} ({a.pin_code})
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/addresses/${a.id}`, { method: 'DELETE' });
                        onRefreshAddresses();
                      }}
                      className="text-red-600 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {user.role === 'customer' && (
              <form onSubmit={handleRoleRequest} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <div className="font-display font-bold text-base">Request Approved Role Switch</div>
                <p className="text-xs text-slate-500">
                  Role changes require Administrator approval to keep provider listings verified.
                </p>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <select
                    value={switchRoleTarget}
                    onChange={(e) =>
                      setSwitchRoleTarget(
                        e.target.value as 'worker' | 'technician' | 'delivery_partner' | 'ride_driver' | 'seller' | 'machine_owner'
                      )
                    }
                    className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="worker">Become a Service Worker / Mechanic</option>
                    <option value="technician">Become a Repair Technician (Mobile/Laptop/AC)</option>
                    <option value="delivery_partner">Become a Delivery Partner</option>
                    <option value="ride_driver">Become a Ride Driver (Bike / Auto / Cab)</option>
                    <option value="seller">Become a Local Seller / Shop</option>
                    <option value="machine_owner">Become a Machine Owner</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={switchNotes}
                    onChange={(e) => setSwitchNotes(e.target.value)}
                    placeholder={
                      switchRoleTarget === 'seller'
                        ? 'Your shop / store name'
                        : switchRoleTarget === 'machine_owner'
                          ? 'Machinery business name'
                          : switchRoleTarget === 'ride_driver'
                            ? 'Vehicle type & reg no. (e.g. Auto, MH12AB1234)'
                            : 'Your skills or experience (comma separated)'
                    }
                    className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-blue-800 text-white text-xs font-semibold">
                  Submit Role Upgrade Request
                </button>
                {roleRequests.map((rr) => (
                  <div key={rr.id} className="text-xs text-slate-500">
                    Request ({rr.requested_role.replace('_', ' ')}): <strong className="capitalize">{rr.status}</strong>
                  </div>
                ))}
              </form>
            )}
          </div>
        </div>
      )}

      {/* Saved Workers, Saved Machines & Payment History */}
      {user && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-display font-bold text-base">
              <Heart className="w-4 h-4 text-red-500" />
              <span>Saved Workers & Machines</span>
            </div>
            {savedWorkers.length === 0 && savedMachines.length === 0 ? (
              <p className="text-xs text-slate-500">Tap the heart icon on any worker or machine card to bookmark them here.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {savedWorkers.map((w) => (
                  <div key={w.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center justify-between">
                    <div>
                      <div className="font-bold">{w.fullName}</div>
                      <div className="text-slate-500">{w.skills.slice(0, 2).join(', ')} · ₹{w.hourlyRate}/hr</div>
                    </div>
                    <button type="button" onClick={() => onBookWorker(w)} className="px-3 py-1.5 rounded-lg bg-blue-800 text-white font-semibold">Book</button>
                  </div>
                ))}
                {savedMachines.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center justify-between">
                    <div>
                      <div className="font-bold">{m.machineName}</div>
                      <div className="text-slate-500">{m.machineType} · ₹{m.hourlyRate}/hr</div>
                    </div>
                    <button type="button" onClick={() => onBookMachine(m)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">Book</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-display font-bold text-base">
              <Receipt className="w-4 h-4 text-emerald-600" />
              <span>Payment History & Receipts</span>
            </div>
            {payments.length === 0 ? (
              <p className="text-xs text-slate-500">No payments recorded yet.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {payments.map((p) => (
                  <div key={p.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">{p.service_title} ({p.booking_code})</div>
                      <div className="text-slate-500 uppercase font-mono-num">
                        {p.payment_channel || p.method} · {p.status.replace(/_/g, ' ')}
                        {p.receipt_number ? ` · ${p.receipt_number}` : ''}
                        {p.refund_status && p.refund_status !== 'none' ? ` · Refund: ${p.refund_status.replace(/_/g, ' ')}` : ''}
                      </div>
                      {(p.transaction_id || p.gateway_order_id) && (
                        <div className="text-[11px] font-mono-num text-slate-400">
                          {p.gateway_order_id ? `Order: ${p.gateway_order_id}` : ''}
                          {p.gateway_order_id && p.transaction_id ? ' · ' : ''}
                          {p.transaction_id ? `Txn: ${p.transaction_id}` : ''}
                        </div>
                      )}
                    </div>
                    <div className="font-bold font-mono-num">₹{p.amount}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Account Security, 2FA & Active Device Sessions */}
      {user && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display font-bold text-base">
                <KeyRound className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                <span>Account Security &amp; 2FA</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold ${
                  user.mfa_enabled === 1
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                }`}
              >
                {user.mfa_enabled === 1 ? '2FA Enabled' : '2FA Off'}
              </span>
            </div>

            {user.mfa_enabled !== 1 ? (
              <div className="space-y-3 text-xs">
                <p className="text-slate-600 dark:text-slate-300">
                  Protect your account with Authenticator App 2FA (TOTP) and 8 one-time recovery codes.
                </p>
                {!mfaSetupSecret ? (
                  <button
                    type="button"
                    onClick={handleStartMfaSetup}
                    className="min-h-[42px] px-4 rounded-xl bg-blue-800 text-white text-xs font-semibold"
                  >
                    Set Up Authenticator 2FA
                  </button>
                ) : (
                  <form onSubmit={handleVerifyMfa} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="font-semibold">Add this secret key in Google Authenticator / Authy:</div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs break-all select-all">
                        {mfaSetupSecret}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(mfaSetupSecret);
                          setFeedback({ kind: 'info', text: '2FA Secret Key copied!' });
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy Key
                      </button>
                    </div>
                    {mfaSetupUri && (
                      <a
                        href={mfaSetupUri}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Open in Authenticator App
                      </a>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={mfaVerifyCode}
                        onChange={(e) => setMfaVerifyCode(e.target.value)}
                        placeholder="Enter 6-digit code"
                        className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                      />
                      <button type="submit" className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white font-semibold">
                        Verify &amp; Activate
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <form onSubmit={handleDisableMfa} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="font-semibold">Two-factor authentication is protecting this account.</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={disableMfaCode}
                    onChange={(e) => setDisableMfaCode(e.target.value)}
                    placeholder="Enter 6-digit 2FA or recovery code"
                    className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                  <button type="submit" className="min-h-[38px] px-3 rounded-lg border border-red-300 text-red-700 dark:text-red-300 font-semibold">
                    Disable 2FA
                  </button>
                </div>
              </form>
            )}

            {recoveryCodes && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-emerald-900 dark:text-emerald-200">
                    One-Time Recovery Codes (Store Offline):
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                      setFeedback({ kind: 'info', text: 'All 8 recovery codes copied!' });
                    }}
                    className="px-2 py-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 font-semibold inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> Copy All
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {recoveryCodes.map((c) => (
                    <div key={c} className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900">
                      {c}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200">
              <strong>Mobile OTP Security Active:</strong> Your account uses verified mobile OTP sign-in with no reusable passwords.
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display font-bold text-base">
                <Smartphone className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                <span>Active Device Sessions ({sessions.length})</span>
              </div>
              <button
                type="button"
                onClick={handleLogoutAllDevices}
                className="min-h-[38px] px-3.5 rounded-xl border border-red-300 text-red-700 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Logout All Devices
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Sessions expire automatically after inactivity or absolute timeout. Revoke unrecognized devices immediately.
            </p>
            <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
              {sessions.map((s) => (
                <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-semibold truncate">
                      {s.ip_address || 'Unknown IP'} {s.is_current === 1 ? '· This Device' : ''}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{s.user_agent}</div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Expires {new Date(s.expires_at).toLocaleDateString()} · {s.mfa_verified === 1 ? '2FA Verified' : 'Mobile OTP'}
                    </div>
                  </div>
                  {s.is_current !== 1 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/auth/sessions/${s.id}`, { method: 'DELETE' });
                        await loadSessions();
                      }}
                      className="px-2.5 py-1 rounded-lg border border-red-300 text-red-700 dark:text-red-300 font-semibold shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Legal & Policies + Delete Account */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
          <button type="button" onClick={() => setPolicyModal('privacy')} className="inline-flex items-center gap-1 text-blue-800 dark:text-blue-400 hover:underline">
            <FileText className="w-3.5 h-3.5" /> {t('privacyPolicy', lang)}
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => setPolicyModal('terms')} className="inline-flex items-center gap-1 text-blue-800 dark:text-blue-400 hover:underline">
            <FileText className="w-3.5 h-3.5" /> {t('termsConditions', lang)}
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => setPolicyModal('cancellation')} className="inline-flex items-center gap-1 text-blue-800 dark:text-blue-400 hover:underline">
            <FileText className="w-3.5 h-3.5" /> {t('cancellationPolicy', lang)}
          </button>
        </div>

        {user && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE"
              className="w-28 min-h-[38px] px-2.5 rounded-lg border border-red-300 dark:border-red-900 bg-white dark:bg-slate-950 text-xs font-mono-num"
            />
            <button
              type="button"
              disabled={deleteConfirm !== 'DELETE'}
              onClick={handleDeleteAccount}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-red-600 disabled:opacity-40 text-white text-xs font-semibold"
            >
              Delete Account
            </button>
          </div>
        )}
      </div>

      {/* Policy Modal */}
      {policyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bir-modal-in w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg capitalize">{policyModal} Policy</h3>
              <button type="button" onClick={() => setPolicyModal(null)} className="bir-press p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2.5 leading-relaxed">
              {policyModal === 'privacy' && (
                <>
                  <p>BIR collects your name, phone number, service address, and optional uploaded KYC documents solely to deliver verified bookings, receipts, and safety checks.</p>
                  <p>Customer and provider phone numbers remain masked until a booking is accepted. GPS coordinates are requested only when you click "Use Current GPS" and can be revoked anytime in browser/device settings.</p>
                  <p>
                    Maps and place search features integrate Google Maps Platform and are governed by the{' '}
                    <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer" className="underline text-blue-700 dark:text-blue-400">
                      Google Privacy Policy
                    </a>.
                  </p>
                </>
              )}
              {policyModal === 'terms' && (
                <>
                  <p>All bookings represent direct service agreements between customers and independent verified workers or machine owners across India.</p>
                  <p>No payment is marked paid without verified Razorpay signature confirmation, verified UPI UTR, or provider cash-receipt confirmation.</p>
                  <p>
                    By using interactive map and route features, you agree to the{' '}
                    <a href="https://maps.google.com/help/terms_maps/" target="_blank" rel="noreferrer" className="underline text-blue-700 dark:text-blue-400">
                      Google Maps / Google Earth Additional Terms of Service
                    </a>.
                  </p>
                </>
              )}
              {policyModal === 'cancellation' && (
                <>
                  <p>Bookings in Pending, Accepted, or Confirmed status may be cancelled free of charge at least 4 hours prior to the scheduled time.</p>
                  <p>Disputed bookings or verified payments eligible for refund can be submitted via Request Refund or Customer Support for Admin resolution.</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
