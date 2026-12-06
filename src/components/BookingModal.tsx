import React, { useState } from 'react';
import { X, Upload, Calendar, MapPin, ShieldCheck, IndianRupee, Gift, Video, Truck, Tag } from 'lucide-react';
import { apiRequest, uploadFileAsBase64 } from '../lib/api';
import {
  AddressItem,
  Booking,
  IndiaStateNode,
  LocationSelection,
  MachineListing,
  ReferralReward,
  User,
  WorkerListing,
} from '../types';
import { t } from '../i18n/translations';

interface BookingModalProps {
  open: boolean;
  lang: string;
  user: User | null;
  target:
    | { kind: 'worker'; worker: WorkerListing; serviceTitle?: string }
    | { kind: 'machine'; machine: MachineListing }
    | null;
  addresses: AddressItem[];
  indiaLocations: IndiaStateNode[];
  location: LocationSelection;
  commissionRatePct: number;
  availableRewards?: ReferralReward[];
  maxReferralDiscountPct?: number;
  onClose: () => void;
  onRequireAuth: () => void;
  onCreated: (booking: Booking) => void;
}

export function BookingModal({
  open,
  lang,
  user,
  target,
  addresses,
  indiaLocations,
  location,
  commissionRatePct,
  availableRewards = [],
  maxReferralDiscountPct = 50,
  onClose,
  onRequireAuth,
  onCreated,
}: BookingModalProps) {
  const isHi = lang === 'hi';
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const [serviceTitle, setServiceTitle] = useState(
    target?.kind === 'worker'
      ? target.serviceTitle || `${target.worker.skills[0] || 'Service'} — ${target.worker.fullName}`
      : target?.kind === 'machine'
        ? target.machine.machineName
        : ''
  );
  const [jobDetails, setJobDetails] = useState('');
  const [scheduledDate, setScheduledDate] = useState(tomorrow);
  const [scheduledTime, setScheduledTime] = useState('09:00');
  const [durationUnit, setDurationUnit] = useState<'hours' | 'days' | 'acres'>(
    target?.kind === 'machine' && target.machine.perAcreRate > 0 ? 'acres' : 'hours'
  );
  const [durationValue, setDurationValue] = useState(2);
  const [selectedAddressId, setSelectedAddressId] = useState(addresses[0]?.id || 'custom');
  const [serviceAddress, setServiceAddress] = useState(
    addresses[0]?.full_address || user?.address || `${location.village || ''} ${location.district || ''}`.trim()
  );
  const [stateName, setStateName] = useState(addresses[0]?.state || user?.state || location.state || 'Maharashtra');
  const [districtName, setDistrictName] = useState(addresses[0]?.district || user?.district || location.district || 'Pune');
  const [villageName, setVillageName] = useState(addresses[0]?.village || user?.village || location.village || '');
  const [pinCode, setPinCode] = useState(addresses[0]?.pin_code || user?.pin_code || location.pinCode || '');
  const [showRegionFields, setShowRegionFields] = useState(
    !(addresses[0]?.state || user?.state || location.state) || !(addresses[0]?.district || user?.district || location.district)
  );
  const [photos, setPhotos] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [pickupDropRequired, setPickupDropRequired] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number; title: string } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [showGpsConsent, setShowGpsConsent] = useState(false);
  const [useReferralReward, setUseReferralReward] = useState(availableRewards.length > 0);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open || !target) return null;

  const isWorker = target.kind === 'worker';
  const unitRate = isWorker
    ? durationUnit === 'days'
      ? target.worker.dailyRate
      : target.worker.hourlyRate
    : durationUnit === 'days'
      ? target.machine.dailyRate
      : durationUnit === 'acres' && target.machine.perAcreRate > 0
        ? target.machine.perAcreRate
        : target.machine.hourlyRate;

  const deliveryFee = isWorker ? 0 : target.machine.deliveryCharge || 0;
  const subtotalEstimate = Math.round(unitRate * Math.max(1, durationValue) + deliveryFee);
  const activeReward = availableRewards[0] || null;
  const referralDiscount =
    useReferralReward && activeReward
      ? Math.min(Math.round(activeReward.discount_amount), Math.floor((subtotalEstimate * maxReferralDiscountPct) / 100))
      : 0;
  const couponDiscount = appliedCoupon ? Math.min(appliedCoupon.discount, Math.max(0, subtotalEstimate - referralDiscount)) : 0;
  const estimatedTotal = Math.max(0, subtotalEstimate - referralDiscount - couponDiscount);
  const platformFeeIncluded = Math.round((estimatedTotal * commissionRatePct) / 100);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const url = await uploadFileAsBase64(file, 'booking');
      setPhotos((prev) => [...prev.slice(0, 3), url]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    setUploadingVideo(true);
    setError(null);
    try {
      const url = await uploadFileAsBase64(file, 'booking');
      setVideoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video upload failed (MP4/WebM up to 12 MB).');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleApplyCoupon = async () => {
    const clean = couponInput.trim().toUpperCase();
    if (!clean) return;
    setCouponBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ valid: boolean; code: string; discount: number; title: string }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          body: { code: clean, amount: Math.max(0, subtotalEstimate - referralDiscount) },
        }
      );
      setAppliedCoupon({ code: res.code, discount: res.discount, title: res.title });
    } catch (err) {
      setAppliedCoupon(null);
      setError(err instanceof Error ? err.message : 'Coupon code not applicable.');
    } finally {
      setCouponBusy(false);
    }
  };

  const handleConfirmedGpsFill = () => {
    setShowGpsConsent(false);
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coordsText = `Near GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`;
        setServiceAddress((prev) =>
          prev.trim().length >= 5 ? prev : `${coordsText}, ${villageName || districtName}, ${stateName}`
        );
      },
      () =>
        setError(
          isHi
            ? 'GPS अनुमति नहीं मिली। कृपया अपना पता नीचे टाइप करें।'
            : 'Location access denied. Please type your village/street address below.'
        )
    );
  };

  const handleAddressSelect = (id: string) => {
    setSelectedAddressId(id);
    const addr = addresses.find((a) => a.id === id);
    if (addr) {
      setServiceAddress(addr.full_address);
      setStateName(addr.state);
      setDistrictName(addr.district);
      setVillageName(addr.village);
      setPinCode(addr.pin_code);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ booking: Booking }>('/api/bookings', {
        method: 'POST',
        body: {
          providerType: isWorker ? 'worker' : 'machine_owner',
          workerProfileId: isWorker ? target.worker.id : null,
          machineId: !isWorker ? target.machine.id : null,
          serviceTitle:
            serviceTitle.trim() ||
            (isWorker ? target.worker.fullName : target.machine.machineName),
          jobDetails,
          scheduledDate,
          scheduledTime,
          durationValue,
          durationUnit,
          serviceAddress,
          state: stateName,
          district: districtName,
          village: villageName,
          pinCode,
          lat: location.lat,
          lng: location.lng,
          photos,
          videoUrl: videoUrl || undefined,
          pickupDropRequired,
          couponCode: appliedCoupon ? appliedCoupon.code : undefined,
          applyReferralDiscount: Boolean(useReferralReward && activeReward),
          referralRewardId: useReferralReward && activeReward ? activeReward.id : undefined,
        },
      });
      onCreated(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit booking.');
    } finally {
      setSubmitting(false);
    }
  };

  const districts = indiaLocations.find((s) => s.state === stateName)?.districts || [];

  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
    const nextDistricts = indiaLocations.find((s) => s.state === nextState)?.districts || [];
    if (nextDistricts.length > 0) {
      setDistrictName(nextDistricts[0].district);
      setVillageName(nextDistricts[0].villagesAndTowns[0]?.name || '');
      setPinCode(nextDistricts[0].villagesAndTowns[0]?.pin || '');
    } else {
      setDistrictName('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
      <div className="bir-sheet-in w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display font-bold text-base sm:text-lg">
              {isWorker
                ? isHi
                  ? `${target.worker.fullName} को बुक करें`
                  : `Book ${target.worker.fullName}`
                : isHi
                ? `${target.machine.machineName} बुक करें`
                : `Book ${target.machine.machineName}`}
            </h2>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{t('noAdvanceNotice', lang)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking modal"
            className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {!user && (
            <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex items-center justify-between gap-3 text-xs sm:text-sm">
              <span>
                {isHi ? 'बुकिंग भेजने के लिए साइन इन करें।' : 'Sign in to send this booking request and get live updates.'}
              </span>
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-blue-600 text-white font-bold shrink-0"
              >
                {t('signIn', lang)}
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* STEP 1: WHEN & HOW LONG */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="text-sm font-extrabold text-blue-800 dark:text-blue-400">{t('stepWhenTitle', lang)}</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setScheduledDate(new Date().toISOString().slice(0, 10))}
                className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold border ${
                  scheduledDate === new Date().toISOString().slice(0, 10)
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700'
                }`}
              >
                {t('todayLabel', lang)}
              </button>
              <button
                type="button"
                onClick={() => setScheduledDate(tomorrow)}
                className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold border ${
                  scheduledDate === tomorrow
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700'
                }`}
              >
                {t('tomorrowLabel', lang)}
              </button>
              {(
                [
                  ['09:00', '9 AM'],
                  ['12:00', '12 PM'],
                  ['15:00', '3 PM'],
                  ['18:00', '6 PM'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setScheduledTime(val)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border ${
                    scheduledTime === val
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-semibold mb-1">{isHi ? 'तारीख़ *' : 'Date *'}</label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().slice(0, 10)}
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full min-h-[44px] pl-8 pr-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{isHi ? 'समय *' : 'Time *'}</label>
                <input
                  type="time"
                  required
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="w-full min-h-[44px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{isHi ? 'इकाई' : 'Unit'}</label>
                <select
                  value={durationUnit}
                  onChange={(e) => setDurationUnit(e.target.value as 'hours' | 'days' | 'acres')}
                  className="w-full min-h-[44px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="hours">{isHi ? 'घंटे' : 'Hours'}</option>
                  <option value="days">{isHi ? 'दिन' : 'Days'}</option>
                  {!isWorker && target.machine.perAcreRate > 0 && <option value="acres">{isHi ? 'एकड़' : 'Acres'}</option>}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{isHi ? 'कितना' : 'Qty'}</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={durationValue}
                  onChange={(e) => setDurationValue(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 2, 4, 8].map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setDurationValue(qty)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold border ${
                    durationValue === qty
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {qty} {durationUnit}
                </button>
              ))}
            </div>
          </div>

          {/* STEP 2: WHERE SHOULD THEY COME */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-blue-800 dark:text-blue-400 inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4" />
                <span>{t('stepWhereTitle', lang)}</span>
              </div>
              <div className="flex items-center gap-2">
                {typeof navigator !== 'undefined' && 'geolocation' in navigator && (
                  <button
                    type="button"
                    onClick={() => setShowGpsConsent(true)}
                    className="min-h-[38px] px-3 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-800 dark:text-blue-300"
                  >
                    {t('useGpsHere', lang)}
                  </button>
                )}
                {addresses.length > 0 && (
                  <select
                    value={selectedAddressId}
                    onChange={(e) => handleAddressSelect(e.target.value)}
                    className="min-h-[38px] text-xs px-2.5 py-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} ({a.pin_code})
                      </option>
                    ))}
                    <option value="custom">{isHi ? 'नया पता लिखें' : 'Custom Address'}</option>
                  </select>
                )}
              </div>
            </div>

            {showGpsConsent && (
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs space-y-2">
                <div className="font-bold text-blue-900 dark:text-blue-200">{t('gpsConsentTitle', lang)}</div>
                <p className="text-slate-600 dark:text-slate-300">{t('gpsConsentDesc', lang)}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmedGpsFill}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-bold"
                  >
                    {t('allowGps', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGpsConsent(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                  >
                    {isHi ? 'रद्द करें' : 'Cancel'}
                  </button>
                </div>
              </div>
            )}

            <input
              type="text"
              required
              value={serviceAddress}
              onChange={(e) => setServiceAddress(e.target.value)}
              placeholder={isHi ? 'घर / खेत का पता, मोहल्ला, गाँव या कॉलोनी लिखें...' : 'House/Farm plot, landmark, street, village...'}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />

            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>
                {[villageName, districtName, stateName, pinCode].filter(Boolean).join(', ')}
              </span>
              <button
                type="button"
                onClick={() => setShowRegionFields((v) => !v)}
                className="font-bold text-blue-600 dark:text-blue-400 hover:underline"
              >
                {showRegionFields ? (isHi ? 'छुपाएँ' : 'Hide') : isHi ? 'जिला / पिन बदलें' : 'Edit District / PIN'}
              </button>
            </div>

            {showRegionFields && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                <select
                  value={stateName}
                  onChange={(e) => handleStateChange(e.target.value)}
                  className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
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
                  className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  {districts.map((d) => (
                    <option key={d.district} value={d.district}>
                      {d.district}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={villageName}
                  onChange={(e) => setVillageName(e.target.value)}
                  placeholder={isHi ? 'गाँव / वार्ड' : 'Village / Ward'}
                  className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  maxLength={6}
                  value={pinCode}
                  onChange={(e) => setPinCode(e.target.value)}
                  placeholder="PIN Code"
                  className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                />
              </div>
            )}
          </div>

          {/* STEP 3: WORK DETAILS */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="text-sm font-extrabold text-blue-800 dark:text-blue-400">{t('stepWorkTitle', lang)}</div>
            {(isWorker && /repair|mobile|laptop|computer|tv|appliance|ac|fridge|refrigerator|electric|plumb|mechanic|bike|car|technician/i.test(`${serviceTitle} ${target.worker.skills.join(' ')}`)) && (
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                  <span>{isHi ? 'डोरस्टेप रिपेयर जांच व कोटेशन सुरक्षा' : 'Doorstep Repair Inspection & Quote Approval'}</span>
                </div>
                <p className="text-slate-700 dark:text-slate-300">
                  {isHi
                    ? 'समस्या की फोटो/वीडियो जोड़ें ताकि टेक्नीशियन सही पुर्ज़े लेकर आए। अतिरिक्त खर्च आपकी मंज़ूरी के बाद ही लगेगा।'
                    : 'Attach a problem photo or short video so the technician brings the right parts. Any extra repair parts require your final quote approval first.'}
                </p>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold mb-1">{isHi ? 'काम का नाम' : 'Service / Work Title'}</label>
              <input
                type="text"
                required
                value={serviceTitle}
                onChange={(e) => setServiceTitle(e.target.value)}
                placeholder={isHi ? 'जैसे: घर की बिजली ठीक करानी है' : 'e.g. House wiring inspection or 4-acre wheat harvesting'}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">{isHi ? 'काम क्या है? *' : 'Job Details *'}</label>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">{t('quickDetailsHint', lang)}</p>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(isHi
                  ? ['आज तुरंत काम करवाना है', 'सामान्य घरेलू / खेती का काम', 'आने से पहले फोन करें']
                  : ['Urgent repair needed today', 'Standard home / farm work', 'Call me before arriving']
                ).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setJobDetails((prev) =>
                        prev.trim() ? (prev.includes(preset) ? prev : `${prev.trim()} · ${preset}`) : preset
                      )
                    }
                    className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-blue-600 text-xs font-semibold"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
              <textarea
                required
                rows={2}
                value={jobDetails}
                onChange={(e) => setJobDetails(e.target.value)}
                placeholder={isHi ? 'काम के बारे में संक्षेप में लिखें...' : 'Briefly describe the work needed...'}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="min-h-[40px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-600 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{uploading ? (isHi ? 'अपलोड हो रहा है...' : 'Uploading...') : isHi ? 'फोटो जोड़ें (वैकल्पिक)' : 'Add Photo (Optional)'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhotoUpload} className="hidden" />
              </label>

              <label className="min-h-[40px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-600 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Video className="w-4 h-4 text-blue-600" />
                <span>
                  {uploadingVideo
                    ? isHi
                      ? 'वीडियो अपलोड...'
                      : 'Uploading Video...'
                    : videoUrl
                      ? isHi
                        ? 'वीडियो जुड़ा ✓'
                        : 'Video Attached ✓'
                      : t('problemVideoLabel', lang)}
                </span>
                <input type="file" accept="video/mp4,video/webm" onChange={handleVideoUpload} className="hidden" />
              </label>

              {photos.map((p, idx) => (
                <img
                  key={idx}
                  src={p}
                  alt={`Job site ${idx + 1}`}
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                />
              ))}
            </div>

            {videoUrl && (
              <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 p-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-blue-800 dark:text-blue-300 inline-flex items-center gap-1.5">
                  <Video className="w-4 h-4" />
                  {isHi ? 'समस्या का वीडियो तैयार है' : 'Problem video attached for technician'}
                </span>
                <button
                  type="button"
                  onClick={() => setVideoUrl('')}
                  className="text-red-600 font-bold hover:underline"
                >
                  {isHi ? 'हटाएँ' : 'Remove'}
                </button>
              </div>
            )}

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer text-xs font-semibold">
              <input
                type="checkbox"
                checked={pickupDropRequired}
                onChange={(e) => setPickupDropRequired(e.target.checked)}
                className="rounded border-blue-600 text-blue-600"
              />
              <Truck className="w-4 h-4 text-blue-700 shrink-0" />
              <span>{t('pickupDropLabel', lang)}</span>
            </label>
          </div>

          {/* Coupon Code */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder={t('couponCodeLabel', lang)}
                className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono uppercase"
              />
            </div>
            <button
              type="button"
              disabled={couponBusy || !couponInput.trim()}
              onClick={handleApplyCoupon}
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold"
            >
              {couponBusy ? '...' : t('applyCoupon', lang)}
            </button>
          </div>

          {/* Price Estimate */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">
                Rate ({durationValue} {durationUnit} × ₹{unitRate})
              </span>
              <span className="font-mono-num font-semibold">₹{Math.round(unitRate * durationValue)}</span>
            </div>
            {deliveryFee > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Machine Delivery Charge</span>
                <span className="font-mono-num font-semibold">₹{deliveryFee}</span>
              </div>
            )}
            {activeReward && (
              <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 cursor-pointer">
                <span className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200 font-semibold">
                  <input
                    type="checkbox"
                    checked={useReferralReward}
                    onChange={(e) => setUseReferralReward(e.target.checked)}
                    className="rounded border-emerald-600 text-emerald-600"
                  />
                  <Gift className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Apply Referral Discount (₹{activeReward.discount_amount} off, max {maxReferralDiscountPct}%)</span>
                </span>
                <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                  {useReferralReward ? `-₹${referralDiscount}` : '₹0'}
                </span>
              </label>
            )}
            {appliedCoupon && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                <span>Coupon ({appliedCoupon.code})</span>
                <span className="font-mono-num">-₹{couponDiscount}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Platform Commission ({commissionRatePct}% included)</span>
              <span className="font-mono-num">₹{platformFeeIncluded}</span>
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-bold text-slate-900 dark:text-white">
              <span>{t('estimatedTotal', lang)}</span>
              <span className="font-mono-num inline-flex items-center">
                <IndianRupee className="w-3.5 h-3.5" />
                {estimatedTotal}
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="bir-press w-full min-h-[50px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-sm sm:text-base transition-colors"
          >
            {submitting
              ? isHi
                ? 'बुकिंग भेजी जा रही है...'
                : 'Sending Request...'
              : !user
              ? t('signInToConfirm', lang)
              : t('submitBooking', lang)}
          </button>
        </form>
      </div>
    </div>
  );
}
