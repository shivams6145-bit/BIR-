import React, { useEffect, useState } from 'react';
import {
  X,
  Phone,
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  UserPlus,
  Store,
  Wrench,
  Tractor,
  User as UserIcon,
  Eye,
  EyeOff,
  Lock,
  Package,
  CarFront,
  Cpu,
  FlaskConical,
  Flame,
} from 'lucide-react';
import type { ConfirmationResult } from 'firebase/auth';
import { apiRequest, setAuthToken } from '../lib/api';
import {
  recordSandboxFirebaseSession,
  signInWithFirebaseGooglePopup,
  startFirebaseTestPhoneVerification,
} from '../lib/firebase';
import { IndiaStateNode, PublicConfig, User } from '../types';
import { SUPPORTED_LANGUAGES, t } from '../i18n/translations';
import { BrandMarkIcon } from './BrandLogo';

export type SignupRole =
  | 'customer'
  | 'worker'
  | 'technician'
  | 'delivery_partner'
  | 'ride_driver'
  | 'seller'
  | 'machine_owner';

const WORKER_CATEGORIES = [
  'Mobile & Appliance Technicians',
  'Mobile Technicians',
  'Emergency Mechanics',
  'Ride Drivers',
  'Electricians',
  'Plumbers',
  'Mechanics',
  'Carpenters',
  'Painters',
  'Cleaning Workers',
  'Delivery Partners',
  'Shop Owners',
  'Independent Professionals',
] as const;

const SHOP_CATEGORIES = [
  'Kirana & Groceries',
  'Food & Tiffin',
  'Electrical & Tools',
  'Fashion & Apparel',
  'Mobile & Electronics',
  'Farm & Seeds',
  'Home Essentials',
] as const;

interface AuthModalProps {
  open: boolean;
  initialMode: 'login' | 'register' | 'admin';
  initialRole?: SignupRole;
  initialReferralCode?: string;
  lang: string;
  config: PublicConfig | null;
  indiaLocations: IndiaStateNode[];
  onClose: () => void;
  onSuccess: (user: User) => void;
}

export function AuthModal({
  open,
  initialMode,
  initialRole = 'customer',
  initialReferralCode = '',
  lang,
  config,
  indiaLocations,
  onClose,
  onSuccess,
}: AuthModalProps) {
  const isHi = lang === 'hi';
  const [tab, setTab] = useState<'mobile' | 'admin'>(initialMode === 'admin' ? 'admin' : 'mobile');
  const [role, setRole] = useState<SignupRole>(initialRole);
  const [mobile, setMobile] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // New-user signup completion fields (when server returns requiresSignupProfile: true)
  const [needsProfileStep, setNeedsProfileStep] = useState(initialMode === 'register');
  const [fullName, setFullName] = useState('');
  const [workerCategory, setWorkerCategory] = useState<string>(WORKER_CATEGORIES[0]);
  const [skillsText, setSkillsText] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [payoutUpi, setPayoutUpi] = useState('');
  const [emergencyReady, setEmergencyReady] = useState(false);
  const [shopName, setShopName] = useState('');
  const [shopCategory, setShopCategory] = useState<string>(SHOP_CATEGORIES[0]);
  const [businessName, setBusinessName] = useState('');
  const [stateName, setStateName] = useState(indiaLocations[0]?.state || 'Maharashtra');
  const [districtName, setDistrictName] = useState(indiaLocations[0]?.districts[0]?.district || 'Pune');
  const [referralCode, setReferralCode] = useState(initialReferralCode.toUpperCase());
  const [preferredLang, setPreferredLang] = useState(lang);

  // Admin / 2FA fields
  const [adminMode, setAdminMode] = useState<'login' | 'claim'>(config?.adminClaimed ? 'login' : 'claim');
  const [adminAuthMethod, setAdminAuthMethod] = useState<'otp' | 'password'>(config?.adminNeedsMobileBind ? 'password' : 'otp');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [showAdminPasscode, setShowAdminPasscode] = useState(false);
  const [requiresMfa, setRequiresMfa] = useState(false);
  const [mfaCode, setMfaCode] = useState('');

  const [liveConfig, setLiveConfig] = useState<PublicConfig | null>(config);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sandboxOtpPreview, setSandboxOtpPreview] = useState<string | null>(null);
  const [fbConfirmation, setFbConfirmation] = useState<ConfirmationResult | null>(null);
  const [fbCode, setFbCode] = useState('');

  useEffect(() => {
    setLiveConfig(config);
    if (config) {
      setAdminMode(config.adminClaimed ? 'login' : 'claim');
      if (config.adminNeedsMobileBind) setAdminAuthMethod('password');
    }
  }, [config]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    apiRequest<PublicConfig>('/api/config/public')
      .then((fresh) => {
        if (active) {
          setLiveConfig(fresh);
          setAdminMode(fresh.adminClaimed ? 'login' : 'claim');
          if (fresh.adminNeedsMobileBind) setAdminAuthMethod('password');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const activeConfig = liveConfig ?? config;
  const isSandboxMode = Boolean(activeConfig?.sandboxEnabled);
  const isLegacyAdminPasswordLogin = tab === 'admin' && adminMode === 'login' && adminAuthMethod === 'password' && Boolean(activeConfig?.adminNeedsMobileBind);
  const smsConfigured = isSandboxMode || isLegacyAdminPasswordLogin || (activeConfig?.smsOtpConfigured ?? false);
  const cleanDigits = mobile.replace(/\D/g, '').slice(-10);
  const currentDistricts = indiaLocations.find((s) => s.state === stateName)?.districts || [];

  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
    const firstDist = indiaLocations.find((s) => s.state === nextState)?.districts[0]?.district || '';
    setDistrictName(firstDist);
  };

  const handleRequestOtp = async () => {
    if (cleanDigits.length !== 10) {
      setError(isHi ? 'सही 10 अंकों का मोबाइल नंबर डालें।' : 'Enter a valid 10-digit Indian mobile number.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    setSandboxOtpPreview(null);
    try {
      const purpose = tab === 'admin' && adminMode === 'claim' ? 'admin_claim' : 'login';
      const res = await apiRequest<{
        sent: boolean;
        message?: string;
        sandboxTestOtp?: boolean;
        testOtpPreview?: string;
      }>('/api/auth/otp/request', {
        method: 'POST',
        body: { mobile: cleanDigits, purpose },
      });
      setOtpSent(true);
      setResendCooldown(45);
      if (res.sandboxTestOtp && res.testOtpPreview) {
        setSandboxOtpPreview(res.testOtpPreview);
        setOtpCode(res.testOtpPreview);
      }
      setNotice(
        res.message ||
          (isHi ? `+91 ${cleanDigits} पर OTP भेज दिया गया है।` : `OTP sent to +91 ${cleanDigits}.`)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickSandboxSwitch = async (roleKey: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/sandbox/switch-role', {
        method: 'POST',
        body: { roleKey },
      });
      if (res.token) setAuthToken(res.token, 'test');
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch sandbox role.');
    } finally {
      setLoading(false);
    }
  };

  const handleFirebaseGoogleTest = async () => {
    setLoading(true);
    setError(null);
    try {
      const fbUser = await signInWithFirebaseGooglePopup();
      const mappedRole = role === 'ride_driver' ? 'worker' : role;
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/firebase-test', {
        method: 'POST',
        body: {
          idToken: fbUser.idToken,
          fullName: fbUser.displayName || fullName.trim() || 'Firebase Test User',
          email: fbUser.email || undefined,
          mobile: cleanDigits.length === 10 ? cleanDigits : undefined,
          role: mappedRole,
        },
      });
      if (res.token) setAuthToken(res.token, 'test');
      await recordSandboxFirebaseSession(res.user.role, res.user.mobile || '').catch(() => {});
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Firebase Google Test Sign-In failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleFirebasePhoneStart = async () => {
    if (cleanDigits.length !== 10) {
      setError('Enter a 10-digit test phone number above (e.g. 9000000001) for Firebase Phone Test Auth.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const conf = await startFirebaseTestPhoneVerification(`+91${cleanDigits}`, 'bir-fb-recaptcha');
      setFbConfirmation(conf);
      setNotice(`Firebase test verification started for +91${cleanDigits}. Enter your Firebase test SMS code below.`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Tip: use pre-seeded OTP 123456 or Google Test Auth if Phone Auth test numbers are not listed in Firebase Console.)`
          : 'Firebase Phone Test Auth unavailable.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFirebasePhoneConfirm = async () => {
    if (!fbConfirmation || !fbCode.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const cred = await fbConfirmation.confirm(fbCode.trim());
      const idToken = await cred.user.getIdToken();
      const mappedRole = role === 'ride_driver' ? 'worker' : role;
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/firebase-test', {
        method: 'POST',
        body: {
          idToken,
          fullName: fullName.trim() || 'Firebase Phone Tester',
          mobile: cleanDigits,
          role: mappedRole,
        },
      });
      if (res.token) setAuthToken(res.token, 'test');
      await recordSandboxFirebaseSession(res.user.role, res.user.mobile || '').catch(() => {});
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Firebase test verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLegacyAdminPasswordLogin) {
      if (!adminEmail.trim() || !adminPassword) {
        setError('Enter your Administrator email and password.');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<{ token: string; user: User }>('/api/admin/login', {
          method: 'POST',
          body: {
            email: adminEmail.trim().toLowerCase(),
            password: adminPassword,
            ...(adminPasscode.trim() ? { adminPasscode: adminPasscode.trim() } : {}),
            ...(mfaCode.trim() ? { mfaCode: mfaCode.trim() } : {}),
            ...(cleanDigits.length === 10 ? { bindMobile: cleanDigits } : {}),
          },
        });
        if (res.token) setAuthToken(res.token);
        onSuccess(res.user);
      } catch (err) {
        const eObj = err as Error & { requiresMfa?: boolean };
        if (eObj.requiresMfa) setRequiresMfa(true);
        setError(err instanceof Error ? err.message : 'Administrator sign in failed.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (cleanDigits.length !== 10 || !/^\d{4,8}$/.test(otpCode.trim())) {
      setError(isHi ? '10 अंकों का मोबाइल नंबर और OTP कोड लिखें।' : 'Enter your 10-digit mobile number and OTP code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const purpose = tab === 'admin' && adminMode === 'claim' ? 'admin_claim' : 'login';
      const payload: Record<string, unknown> = {
        mobile: cleanDigits,
        code: otpCode.trim(),
        purpose,
        preferredLanguage: preferredLang,
      };
      if (tab === 'admin') {
        if (adminPasscode.trim()) payload.adminPasscode = adminPasscode.trim();
        if (fullName.trim()) payload.fullName = fullName.trim();
      } else if (fullName.trim().length >= 2 || needsProfileStep) {
        const mappedServerRole = role === 'ride_driver' ? 'worker' : role;
        payload.fullName = fullName.trim();
        payload.role = mappedServerRole;
        payload.state = stateName;
        payload.district = districtName;
        if (referralCode.trim()) payload.referralCode = referralCode.trim().toUpperCase();
        if (payoutUpi.trim()) payload.payoutUpi = payoutUpi.trim();
        if (['worker', 'technician', 'delivery_partner', 'ride_driver'].includes(role)) {
          payload.workerCategory =
            role === 'ride_driver'
              ? 'Ride Drivers'
              : role === 'delivery_partner'
                ? 'Delivery Partners'
                : workerCategory;
          const parsedSkills = skillsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          payload.skills =
            parsedSkills.length > 0
              ? parsedSkills
              : role === 'ride_driver'
                ? ['Bike Taxi', 'Auto / Cab Ride']
                : role === 'delivery_partner'
                  ? ['Parcel Delivery', 'Local Courier']
                  : [];
          if (vehicleType.trim()) payload.vehicleType = vehicleType.trim();
          if (vehicleNumber.trim()) payload.vehicleNumber = vehicleNumber.trim().toUpperCase();
          if (emergencyReady) payload.emergencyReady = true;
        } else if (role === 'seller') {
          payload.shopName = shopName.trim() || `${fullName.trim()}'s Shop`;
          payload.shopCategory = shopCategory;
        } else if (role === 'machine_owner') {
          payload.businessName = businessName.trim() || `${fullName.trim()} Rentals`;
        }
      }
      if (requiresMfa && mfaCode.trim()) {
        payload.mfaCode = mfaCode.trim();
      }

      const res = await apiRequest<{ token: string; user: User }>('/api/auth/otp/verify', {
        method: 'POST',
        body: payload,
      });
      if (res.token) setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      const eObj = err as Error & {
        requiresSignupProfile?: boolean;
        requiresMfa?: boolean;
        requiresAdminPasscode?: boolean;
      };
      if (eObj.requiresMfa) {
        setRequiresMfa(true);
      }
      if (err instanceof Error && err.message.toLowerCase().includes('full name')) {
        setNeedsProfileStep(true);
        setNotice(
          isHi
            ? 'OTP सत्यापित! नया खाता पूरा करने के लिए नीचे अपना नाम और भूमिका चुनें।'
            : 'Phone verified! Complete your name and role below to create your new BIR account.'
        );
      }
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="bir-sheet-in w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl">
        <div className="sticky top-0 z-10 px-5 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BrandMarkIcon className="w-8 h-8" />
            <div>
              <h2 className="font-display font-extrabold text-base text-slate-900 dark:text-white">
                {tab === 'admin'
                  ? isHi
                    ? 'सुपर एडमिन लॉग इन'
                    : 'Super Admin Mobile Login'
                  : isHi
                    ? 'BIR में साइन इन / नया खाता'
                    : 'BIR Mobile Sign In'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {isHi ? 'सिर्फ़ मोबाइल नंबर और OTP से सुरक्षित लॉग इन' : 'Phone number + OTP only · No passwords'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Switch between Standard Mobile OTP & Admin Mobile OTP */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setTab('mobile');
                setError(null);
              }}
              className={`min-h-[40px] rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'mobile' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{isHi ? 'मोबाइल OTP' : 'Mobile OTP'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('admin');
                setError(null);
              }}
              className={`min-h-[40px] rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                tab === 'admin' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{isHi ? 'सुपर एडमिन' : 'Super Admin'}</span>
            </button>
          </div>

          {!smsConfigured && !isSandboxMode && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-bold">
                {isHi ? 'लाइव SMS OTP अभी चालू नहीं है' : 'SMS OTP Provider Not Configured Yet'}
              </div>
              <p>
                {isHi
                  ? 'असली OTP भेजने के लिए सर्वर की .env फ़ाइल में SMS_OTP_API_KEY डालें।'
                  : 'Add a valid SMS_OTP_API_KEY (e.g. Fast2SMS / Msg91) in the server .env file to deliver real SMS OTPs.'}
              </p>
            </div>
          )}

          {isSandboxMode && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-950 dark:text-amber-200">
                  <FlaskConical className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>SANDBOX TEST MODE · Instant 1-Tap Login</span>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-200 text-amber-950">
                  OTP: 123456
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {(
                  [
                    ['customer', 'Customer'],
                    ['service_provider', 'Home Pro'],
                    ['technician', 'Repair Tech'],
                    ['ride_driver', 'Driver'],
                    ['mechanic', 'Mechanic'],
                    ['delivery_partner', 'Delivery'],
                    ['seller', 'Seller'],
                    ['machine_owner', 'Owner'],
                    ['manager', 'Manager'],
                    ['admin', 'Admin'],
                  ] as const
                ).map(([rk, lbl]) => (
                  <button
                    key={rk}
                    type="button"
                    disabled={loading}
                    onClick={() => handleQuickSandboxSwitch(rk)}
                    className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-950 text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate"
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {activeConfig?.firebaseTestAuthEnabled && (
                <div className="pt-2 border-t border-amber-200 dark:border-amber-800 space-y-2">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-orange-500" />
                    <span>Firebase Test Authentication</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleFirebaseGoogleTest}
                      className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold hover:border-blue-500"
                    >
                      Google Test Sign-In
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleFirebasePhoneStart}
                      className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px] font-bold hover:border-blue-500"
                    >
                      Firebase Phone Test
                    </button>
                  </div>
                  <div id="bir-fb-recaptcha" />
                  {fbConfirmation && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={fbCode}
                        onChange={(e) => setFbCode(e.target.value)}
                        placeholder="Firebase SMS code"
                        className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-amber-300 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleFirebasePhoneConfirm}
                        className="px-3 rounded-lg bg-orange-600 text-white text-xs font-bold"
                      >
                        Verify
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {sandboxOtpPreview && (
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-blue-900 dark:text-blue-200">
                Sandbox Test OTP: <span className="font-mono text-sm tracking-widest">{sandboxOtpPreview}</span>
              </span>
              <button
                type="button"
                onClick={() => setOtpCode(sandboxOtpPreview)}
                className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold"
              >
                Fill OTP
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleVerifyOtp} className="space-y-4">
            {tab === 'admin' && activeConfig?.adminClaimed && activeConfig?.adminNeedsMobileBind && (
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAdminAuthMethod('password');
                    setError(null);
                  }}
                  className={`min-h-[36px] rounded-lg font-bold ${
                    adminAuthMethod === 'password' ? 'bg-white dark:bg-slate-950 text-blue-800 dark:text-blue-300 shadow-xs' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Email &amp; Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminAuthMethod('otp');
                    setError(null);
                  }}
                  className={`min-h-[36px] rounded-lg font-bold ${
                    adminAuthMethod === 'otp' ? 'bg-white dark:bg-slate-950 text-blue-800 dark:text-blue-300 shadow-xs' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Mobile OTP
                </button>
              </div>
            )}

            {isLegacyAdminPasswordLogin ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Administrator Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="admin@yourdomain.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Administrator Password *
                  </label>
                  <input
                    type="password"
                    required
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Enter admin password"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Link Mobile Number for Future OTP Login (Optional)
                  </label>
                  <div className="flex gap-2">
                    <div className="flex items-center px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono-num font-bold">
                      +91
                    </div>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="10-digit mobile (optional)"
                      className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* 10-digit Mobile Number + Send OTP button */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isHi ? '10 अंकों का मोबाइल नंबर *' : '10-Digit Mobile Number *'}
                  </label>
                  <div className="flex gap-2">
                    <div className="flex items-center px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono-num font-bold text-slate-700 dark:text-slate-300 shrink-0">
                      +91
                    </div>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="98XXXXXXXX"
                      className="flex-1 min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono-num tracking-wide"
                    />
                    <button
                      type="button"
                      disabled={loading || resendCooldown > 0 || cleanDigits.length !== 10}
                      onClick={handleRequestOtp}
                      className="min-h-[46px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold shrink-0"
                    >
                      {resendCooldown > 0
                        ? `${resendCooldown}s`
                        : otpSent
                          ? isHi
                            ? 'फिर भेजें'
                            : 'Resend'
                          : isHi
                            ? 'OTP भेजें'
                            : 'Send OTP'}
                    </button>
                  </div>
                </div>

                {/* OTP Input */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isHi ? 'OTP कोड डालें *' : 'Enter 6-Digit OTP Code *'}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      placeholder="● ● ● ● ● ●"
                      className="w-full min-h-[46px] pl-10 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono-num tracking-[0.25em]"
                    />
                  </div>
                </div>
              </>
            )}

            {tab === 'admin' ? (
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    {activeConfig?.adminClaimed
                      ? isHi
                        ? 'सुपर एडमिन वेरिफिकेशन'
                        : 'Super Admin Verification'
                      : isHi
                        ? 'पहला सुपर एडमिन सेटअप'
                        : 'First-Time Super Admin Claim'}
                  </span>
                  {!activeConfig?.adminClaimed && (
                    <span className="text-[11px] font-bold text-blue-700 dark:text-blue-400">One-Time Setup</span>
                  )}
                </div>
                {adminMode === 'claim' && (
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={isHi ? 'एडमिन का पूरा नाम' : 'Admin Full Name'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                )}
                {activeConfig?.adminPasscodeConfigured && (
                  <div className="relative">
                    <input
                      type={showAdminPasscode ? 'text' : 'password'}
                      required
                      value={adminPasscode}
                      onChange={(e) => setAdminPasscode(e.target.value)}
                      placeholder="Server ADMIN_PASSCODE *"
                      className="w-full min-h-[42px] px-3 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPasscode((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                    >
                      {showAdminPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => setNeedsProfileStep((v) => !v)}
                    className="font-bold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>
                      {needsProfileStep
                        ? isHi
                          ? 'पहले से खाता है? नाम बंद करें'
                          : 'Already registered? Hide signup fields'
                        : isHi
                          ? 'नया खाता बना रहे हैं? नाम व भूमिका चुनें'
                          : 'New user? Choose role (Customer / Worker / Seller)'}
                    </span>
                  </button>
                </div>

                {needsProfileStep && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {isHi ? 'आपका पूरा नाम *' : 'Your Full Name *'}
                      </label>
                      <input
                        type="text"
                        required={needsProfileStep}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={isHi ? 'जैसे: राजेश शर्मा' : 'e.g. Rajesh Sharma'}
                        className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1.5">
                        {isHi ? 'खाता प्रकार चुनें' : 'Select Account Role'}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            ['customer', isHi ? 'ग्राहक' : 'Customer', UserIcon],
                            ['worker', isHi ? 'कामगार / मैकेनिक' : 'Worker / Mechanic', Wrench],
                            ['technician', isHi ? 'टेक्नीशियन (मोबाइल/AC)' : 'Repair Technician', Cpu],
                            ['delivery_partner', isHi ? 'डिलीवरी पार्टनर' : 'Delivery Partner', Package],
                            ['ride_driver', isHi ? 'राइड ड्राइवर' : 'Ride Driver', CarFront],
                            ['seller', isHi ? 'दुकानदार / विक्रेता' : 'Seller / Shop', Store],
                            ['machine_owner', isHi ? 'मशीन मालिक' : 'Machine Owner', Tractor],
                          ] as const
                        ).map(([val, lbl, Icon]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => {
                              setRole(val);
                              if (val === 'technician') setWorkerCategory('Mobile & Appliance Technicians');
                              else if (val === 'delivery_partner') setWorkerCategory('Delivery Partners');
                              else if (val === 'ride_driver') setWorkerCategory('Ride Drivers');
                            }}
                            className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                              role === val
                                ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{lbl}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {['worker', 'technician', 'delivery_partner', 'ride_driver'].includes(role) && (
                      <div className="space-y-2">
                        <label className="block text-xs font-bold">
                          {isHi ? 'कामगार / पार्टनर श्रेणी' : 'Partner Specialization'}
                        </label>
                        <select
                          value={workerCategory}
                          onChange={(e) => setWorkerCategory(e.target.value)}
                          className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                        >
                          {WORKER_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={skillsText}
                          onChange={(e) => setSkillsText(e.target.value)}
                          placeholder={isHi ? 'हुनर लिखें (जैसे: AC Repair, Bike Puncture)' : 'Skills (e.g. Mobile Repair, AC Servicing, Puncture)'}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        {(role === 'ride_driver' || role === 'delivery_partner' || workerCategory.toLowerCase().includes('mechanic')) && (
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={vehicleType}
                              onChange={(e) => setVehicleType(e.target.value)}
                              placeholder={isHi ? 'वाहन (Bike / Auto / Cab)' : 'Vehicle (Bike / Auto / Cab)'}
                              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                            />
                            <input
                              type="text"
                              value={vehicleNumber}
                              onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                              placeholder={isHi ? 'गाड़ी नं. (MH12AB1234)' : 'Reg No. (MH12AB1234)'}
                              className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs uppercase font-mono-num"
                            />
                          </div>
                        )}
                        <input
                          type="text"
                          value={payoutUpi}
                          onChange={(e) => setPayoutUpi(e.target.value)}
                          placeholder={isHi ? 'पेमेंट पाने की UPI ID (वैकल्पिक)' : 'Payout UPI ID (optional, e.g. name@upi)'}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={emergencyReady}
                            onChange={(e) => setEmergencyReady(e.target.checked)}
                            className="w-4 h-4 accent-blue-600"
                          />
                          <span>{isHi ? 'आपातकालीन SOS मैकेनिक सहायता के लिए उपलब्ध' : 'Available for 24x7 Emergency Mechanic SOS'}</span>
                        </label>
                      </div>
                    )}

                    {role === 'seller' && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={shopName}
                          onChange={(e) => setShopName(e.target.value)}
                          placeholder={isHi ? 'दुकान का नाम *' : 'Shop / Store Name *'}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <select
                          value={shopCategory}
                          onChange={(e) => setShopCategory(e.target.value)}
                          className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                        >
                          {SHOP_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {role === 'machine_owner' && (
                      <input
                        type="text"
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder={isHi ? 'व्यवसाय / ट्रैक्टर फर्म का नाम' : 'Rental Business / Farm Name'}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={stateName}
                        onChange={(e) => handleStateChange(e.target.value)}
                        className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        {indiaLocations.map((s) => (
                          <option key={s.state} value={s.state}>
                            {s.state}
                          </option>
                        ))}
                      </select>
                      <select
                        value={districtName}
                        onChange={(e) => setDistrictName(e.target.value)}
                        className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        {currentDistricts.map((d) => (
                          <option key={d.district} value={d.district}>
                            {d.district}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={referralCode}
                        onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                        placeholder={isHi ? 'रेफरल कोड (वैकल्पिक)' : 'Referral Code (Optional)'}
                        className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono uppercase"
                      />
                      <select
                        value={preferredLang}
                        onChange={(e) => setPreferredLang(e.target.value)}
                        className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        {SUPPORTED_LANGUAGES.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.nativeName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </>
            )}

            {requiresMfa && (
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 space-y-1.5">
                <label className="block text-xs font-bold text-blue-900 dark:text-blue-200">
                  2FA Authenticator or Recovery Code *
                </label>
                <input
                  type="text"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="6-digit 2FA code"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !smsConfigured}
              className="bir-press w-full min-h-[48px] rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {loading
                  ? isHi
                    ? 'सत्यापन हो रहा है...'
                    : 'Signing in...'
                  : tab === 'admin'
                    ? isLegacyAdminPasswordLogin
                      ? 'Sign In to Admin Panel'
                      : adminMode === 'claim'
                        ? 'Verify OTP & Claim Super Admin'
                        : 'Verify OTP & Enter Admin Panel'
                    : needsProfileStep
                      ? isHi
                        ? 'OTP सत्यापित करें और खाता बनाएँ'
                        : 'Verify OTP & Create Account'
                      : isHi
                        ? 'OTP सत्यापित करें और लॉग इन करें'
                        : 'Verify OTP & Continue'}
              </span>
            </button>
          </form>

          <p className="text-[11px] text-center text-slate-500 leading-relaxed">
            {isHi
              ? 'BIR सिर्फ़ सत्यापित मोबाइल नंबर + OTP से लॉग इन करता है। कोई ईमेल या पासवर्ड आवश्यक नहीं।'
              : 'Secure mobile-only authentication. Your phone number stays masked until bookings are confirmed.'}
          </p>
        </div>
      </div>
    </div>
  );
}
