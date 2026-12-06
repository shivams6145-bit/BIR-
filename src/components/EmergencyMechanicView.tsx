import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  Car,
  CarFront,
  CheckCircle2,
  Clock,
  CreditCard,
  Crosshair,
  IndianRupee,
  MapPin,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Star,
  Tractor,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AddressItem, Booking, LocationSelection, NearbyMechanic, PublicConfig, User } from '../types';
import { RazorpaySandboxOrderSession, RazorpayTestModal } from './RazorpayTestModal';
import { SimulatedMapCanvas, SimulatedMapPin } from './SimulatedMapCanvas';

interface EmergencyMechanicViewProps {
  lang: string;
  user: User | null;
  config?: PublicConfig | null;
  location: LocationSelection;
  addresses: AddressItem[];
  onRequireAuth: () => void;
  onNavigate: (tab: string) => void;
  onBookingCreated: () => void;
}

const VEHICLE_CHOICES = [
  { id: 'bike', en: 'Bike / Scooter', hi: 'बाइक / स्कूटी', Icon: Bike },
  { id: 'car', en: 'Car / SUV', hi: 'कार / एसयूवी', Icon: Car },
  { id: 'auto', en: 'Auto / E-Rickshaw', hi: 'ऑटो / ई-रिक्शा', Icon: CarFront },
  { id: 'tractor', en: 'Tractor / Tempo', hi: 'ट्रैक्टर / टेम्पो', Icon: Tractor },
] as const;

const ISSUE_CHOICES = [
  { id: 'puncture', en: 'Tyre Puncture', hi: 'टायर पंचर / ट्यूब', fee: 149 },
  { id: 'battery', en: 'Dead Battery', hi: 'बैटरी / स्टार्ट नहीं', fee: 199 },
  { id: 'engine', en: 'Engine Breakdown', hi: 'इंजन खराबी / रुक गई', fee: 249 },
  { id: 'fuel', en: 'Fuel Help', hi: 'पेट्रोल / डीज़ल मदद', fee: 149 },
  { id: 'key_lock', en: 'Key / Ignition Lock', hi: 'चाबी / लॉक समस्या', fee: 199 },
  { id: 'towing', en: 'Towing / Recovery', hi: 'टोइंग / गाड़ी खींचना', fee: 499 },
] as const;

export function EmergencyMechanicView({
  lang,
  user,
  config,
  location,
  addresses,
  onRequireAuth,
  onNavigate,
  onBookingCreated,
}: EmergencyMechanicViewProps) {
  const isHi = lang === 'hi';

  const [vehicleKind, setVehicleKind] = useState<'bike' | 'car' | 'auto' | 'tractor'>('bike');
  const [issueType, setIssueType] = useState<string>('puncture');
  const [pickupAddress, setPickupAddress] = useState(() => {
    const def = addresses.find((a) => a.is_default) || addresses[0];
    if (def) return `${def.full_address}, ${def.district}`;
    return [location.village, location.district, location.state].filter(Boolean).join(', ');
  });
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: location.lat,
    lng: location.lng,
  });
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'razorpay'>('cash');
  const [selectedMechanicUserId, setSelectedMechanicUserId] = useState<string>('');

  const [mechanics, setMechanics] = useState<NearbyMechanic[]>([]);
  const [loadingMechanics, setLoadingMechanics] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [createdSos, setCreatedSos] = useState<{
    booking: Booking;
    etaMinutes: number;
    distanceKm: number;
    matchedMechanic: { fullName: string; ratingAvg?: number };
  } | null>(null);
  const [sandboxPaySession, setSandboxPaySession] = useState<RazorpaySandboxOrderSession | null>(null);

  const loadNearbyMechanics = useCallback(async () => {
    setLoadingMechanics(true);
    try {
      const params = new URLSearchParams({ issueType });
      if (coords.lat !== null && coords.lng !== null) {
        params.set('lat', String(coords.lat));
        params.set('lng', String(coords.lng));
      }
      const res = await apiRequest<{ mechanics: NearbyMechanic[] }>(`/api/emergency/nearby-mechanics?${params.toString()}`);
      setMechanics(res.mechanics || []);
    } catch {
      setMechanics([]);
    } finally {
      setLoadingMechanics(false);
    }
  }, [coords.lat, coords.lng, issueType]);

  useEffect(() => {
    loadNearbyMechanics();
  }, [loadNearbyMechanics]);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setFeedback({ kind: 'error', text: isHi ? 'आपके फ़ोन में GPS उपलब्ध नहीं है।' : 'GPS is not supported on this device.' });
      return;
    }
    setGpsLoading(true);
    setFeedback(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setCoords({ lat, lng });
        setPickupAddress((prev) =>
          prev && !prev.startsWith('GPS')
            ? prev
            : `GPS Roadside Pin (${lat}, ${lng})${location.district ? `, ${location.district}` : ''}`
        );
        setGpsLoading(false);
        setFeedback({
          kind: 'info',
          text: isHi ? 'GPS लोकेशन मिल गई — नजदीकी मैकेनिक अपडेट किए गए।' : 'GPS location locked — nearby mechanics updated.',
        });
      },
      () => {
        setGpsLoading(false);
        setFeedback({
          kind: 'error',
          text: isHi ? 'GPS नहीं चल सका। कृपया नज़दीकी लैंडमार्क लिखें।' : 'Unable to fetch GPS. Please type your roadside landmark.',
        });
      },
      { enableHighAccuracy: true, timeout: 9000 }
    );
  };

  const activeIssueMeta = ISSUE_CHOICES.find((i) => i.id === issueType) || ISSUE_CHOICES[0];
  const activeMechanic = mechanics.find((m) => m.userId === selectedMechanicUserId) || mechanics[0] || null;
  const previewFee = activeMechanic ? activeMechanic.estimatedCalloutFee : activeIssueMeta.fee;
  const previewEta = activeMechanic ? activeMechanic.etaMinutes : 15;

  const handleDispatchMechanic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (pickupAddress.trim().length < 4) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'कृपया सही लोकेशन या हाइवे लैंडमार्क लिखें।' : 'Please enter your exact roadside location or landmark.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        booking: Booking;
        etaMinutes: number;
        distanceKm: number;
        matchedMechanic: { fullName: string; workerProfileId: string; userId: string; ratingAvg: number };
      }>('/api/emergency/mechanic', {
        method: 'POST',
        body: {
          vehicleKind,
          issueType,
          pickupAddress: pickupAddress.trim(),
          notes: notes.trim(),
          lat: coords.lat,
          lng: coords.lng,
          state: location.state,
          district: location.district,
          pinCode: location.pinCode,
          providerUserId: selectedMechanicUserId || undefined,
          paymentMethod,
        },
      });
      setCreatedSos(res);
      setNotes('');
      onBookingCreated();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to dispatch mechanic right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* High-Clarity Emergency Header */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B132B] via-[#12204A] to-[#1D4ED8] text-white p-5 sm:p-7 border border-blue-900/40 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-300">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{isHi ? '24x7 रोडसाइड SOS सहायता' : '24x7 Roadside Breakdown SOS'}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
            {isHi ? 'आपातकालीन बाइक व कार मैकेनिक' : 'Emergency Bike, Auto & Car Mechanic'}
          </h1>
          <p className="text-xs sm:text-sm text-blue-100">
            {isHi
              ? 'पंचर, बैटरी डेड, इंजन समस्या या टोइंग — तुरंत नजदीकी सत्यापित मैकेनिक और साफ़ विज़िट शुल्क देखें।'
              : 'Stranded with a puncture, dead battery, or engine breakdown? Match with the nearest verified mechanic with upfront callout fees.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('bookings')}
            className="bir-press min-h-[44px] px-4 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-bold"
          >
            {isHi ? 'मेरी बुकिंग देखें' : 'My Bookings'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('support')}
            className="bir-press min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Phone className="w-4 h-4" /> {isHi ? 'हेल्पलाइन कॉल' : 'Helpline'}
          </button>
        </div>
      </section>

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs sm:text-sm font-medium ${
            feedback.kind === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Confirmation Banner after Dispatch */}
      {createdSos && (
        <section className="rounded-3xl border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase text-emerald-800 dark:text-emerald-300">
                  {isHi ? 'SOS बुकिंग भेजी गई' : 'Emergency Mechanic Dispatched'} · {createdSos.booking.booking_code}
                </div>
                <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {createdSos.matchedMechanic.fullName}
                </h2>
                <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                  {isHi
                    ? `अनुमानित आगमन समय: ~${createdSos.etaMinutes} मिनट (${createdSos.distanceKm} किमी) · विज़िट शुल्क ₹${createdSos.booking.total_amount}`
                    : `Estimated arrival: ~${createdSos.etaMinutes} mins (${createdSos.distanceKm} km away) · Callout fee ₹${createdSos.booking.total_amount}`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {paymentMethod !== 'cash' && config?.razorpaySandboxSimulated && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const ord = await apiRequest<{
                        orderId: string;
                        amount: number;
                        keyId: string;
                      }>('/api/payments/razorpay/order', {
                        method: 'POST',
                        body: { bookingId: createdSos.booking.id, preferredMethod: paymentMethod },
                      });
                      setSandboxPaySession({
                        kind: 'booking',
                        orderId: ord.orderId,
                        amountPaise: ord.amount,
                        keyId: ord.keyId,
                        preferredMethod: paymentMethod === 'upi' ? 'upi' : 'razorpay',
                        title: `SOS Booking ${createdSos.booking.booking_code}`,
                        subtitle: createdSos.matchedMechanic.fullName,
                      });
                    } catch (err) {
                      setFeedback({
                        kind: 'error',
                        text: err instanceof Error ? err.message : 'Unable to create test payment.',
                      });
                    }
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Pay Callout Fee (Test Mode)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('bookings')}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
              >
                {isHi ? 'बुकिंग स्थिति खोलें' : 'Track Status in Bookings'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('one_track')}
                className="min-h-[42px] px-4 rounded-xl border border-emerald-600 text-emerald-800 dark:text-emerald-300 text-xs font-bold"
              >
                {isHi ? 'लाइव ट्रैकिंग' : 'One Tracking'}
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* SOS Booking Form */}
        <form
          onSubmit={handleDispatchMechanic}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5 shadow-sm"
        >
          {/* Step 1: Vehicle */}
          <div className="space-y-2">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {isHi ? '1. आपका वाहन चुनें' : '1. Select Your Vehicle'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {VEHICLE_CHOICES.map(({ id, en, hi, Icon }) => {
                const active = vehicleKind === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setVehicleKind(id)}
                    className={`bir-press min-h-[76px] p-3 rounded-2xl border text-left flex flex-col justify-between gap-2 transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 ring-2 ring-blue-600/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-blue-400'
                    }`}
                  >
                    <Icon className={`w-5 h-5 ${active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'}`} />
                    <span className="text-xs font-bold leading-tight">{isHi ? hi : en}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Problem */}
          <div className="space-y-2">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {isHi ? '2. क्या समस्या आई है?' : '2. What Happened?'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {ISSUE_CHOICES.map((iss) => {
                const active = issueType === iss.id;
                return (
                  <button
                    key={iss.id}
                    type="button"
                    onClick={() => setIssueType(iss.id)}
                    className={`bir-press min-h-[60px] p-3 rounded-2xl border text-left transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-blue-500'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{isHi ? iss.hi : iss.en}</div>
                    <div className={`text-[11px] mt-0.5 tabular-nums ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                      {isHi ? 'शुरुआती' : 'From'} ₹{iss.fee}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Roadside Location */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {isHi ? '3. अभी आप कहाँ फंसे हैं? *' : '3. Exact Roadside Location / Highway Pin *'}
              </label>
              <button
                type="button"
                disabled={gpsLoading}
                onClick={handleUseGps}
                className="min-h-[34px] px-3 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{gpsLoading ? '...' : isHi ? 'मेरा GPS लें' : 'Use Current GPS'}</span>
              </button>
            </div>
            <div className="relative">
              <MapPin className="w-4 h-4 text-red-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                placeholder={isHi ? 'जैसे: NH-48 टोल प्लाज़ा के पास, पेट्रोल पंप के सामने' : 'e.g. Near HP Petrol Pump, NH-48 Bypass Road'}
                className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isHi ? 'अतिरिक्त जानकारी (गाड़ी नंबर / समस्या विवरण)' : 'Optional note (vehicle number, tyre size, model...)'}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
            />
          </div>

          {/* Payment Option */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {isHi ? 'भुगतान का तरीका' : 'Payment Method'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['cash', isHi ? 'Cash (मौके पर)' : 'Cash on Spot'],
                  ['upi', 'UPI'],
                  ['razorpay', isHi ? 'ऑनलाइन' : 'Online Pay'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`min-h-[42px] rounded-xl border text-xs font-bold ${
                    paymentMethod === m
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* Upfront Summary & Dispatch Button */}
          <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span>{isHi ? `अनुमानित आगमन: ~${previewEta} मिनट` : `Estimated Arrival: ~${previewEta} mins`}</span>
              </div>
              <div className="font-display text-2xl font-extrabold tabular-nums text-blue-950 dark:text-white flex items-center gap-0.5 mt-0.5">
                <IndianRupee className="w-5 h-5" />
                <span>{previewFee}</span>
                <span className="text-xs font-semibold text-slate-500 ml-1.5">
                  {isHi ? 'विज़िट व जाँच शुल्क' : 'Inspection & Visit Fee'}
                </span>
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting || mechanics.length === 0}
              className="bir-press min-h-[50px] px-6 rounded-2xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md"
            >
              <AlertTriangle className="w-4 h-4" />
              <span>
                {submitting
                  ? isHi
                    ? 'भेजा जा रहा है...'
                    : 'Dispatching...'
                  : user
                    ? isHi
                      ? 'तुरंत मैकेनिक बुलाएँ'
                      : 'Dispatch Mechanic Now'
                    : isHi
                      ? 'लॉग इन कर बुलाएँ'
                      : 'Sign In & Dispatch'}
              </span>
            </button>
          </div>
        </form>

        {/* Nearby Mechanics Match List */}
        <div className="lg:col-span-5 space-y-4">
          {config?.simulatedMapsActive && (
            <SimulatedMapCanvas
              title="24x7 Emergency Mechanic Radar"
              centerLat={coords.lat ?? 25.2602}
              centerLng={coords.lng ?? 83.2683}
              isTestMode={Boolean(config?.sandboxEnabled)}
              statusLabel={`${mechanics.length} mechanics ready`}
              pins={mechanics
                .filter((m) => m.lat != null && m.lng != null)
                .map((m): SimulatedMapPin => ({
                  id: m.workerProfileId,
                  kind: 'mechanic',
                  label: m.fullName,
                  subtitle: `${m.workerCategory} · ₹${m.estimatedCalloutFee}`,
                  lat: m.lat!,
                  lng: m.lng!,
                  etaMinutes: m.etaMinutes,
                }))}
              onSelectPin={(pin) => {
                const m = mechanics.find((x) => x.workerProfileId === pin.id);
                if (m) setSelectedMechanicUserId(m.userId);
              }}
              onSimulateMove={
                config?.sandboxEnabled
                  ? async () => {
                      await apiRequest('/api/sandbox/simulate/mock-drivers', {
                        method: 'POST',
                        body: { lat: coords.lat ?? 25.2602, lng: coords.lng ?? 83.2683 },
                      });
                      await loadNearbyMechanics();
                    }
                  : undefined
              }
              simulateMoveLabel="Move Mock Mechanics"
            />
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Wrench className="w-5 h-5 text-blue-600" />
              <span>{isHi ? 'नजदीकी उपलब्ध मैकेनिक' : 'Nearby Available Mechanics'}</span>
            </h2>
            <span className="text-xs font-bold text-blue-700 dark:text-blue-400 tabular-nums">
              {mechanics.length} {isHi ? 'उपलब्ध' : 'Online'}
            </span>
          </div>

          {loadingMechanics ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {isHi ? 'नजदीकी मैकेनिक खोजे जा रहे हैं...' : 'Finding nearest roadside mechanics...'}
            </div>
          ) : mechanics.length === 0 ? (
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
              <div className="font-bold">
                {isHi ? 'इस समय कोई ऑनलाइन मैकेनिक नहीं मिला' : 'No mechanics online right now'}
              </div>
              <p>{isHi ? 'कृपया BIR हेल्पलाइन से संपर्क करें या वर्कर सूची देखें।' : 'Please call BIR Helpline or browse all local technicians.'}</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
              {mechanics.map((m, idx) => {
                const isSelected = selectedMechanicUserId ? selectedMechanicUserId === m.userId : idx === 0;
                return (
                  <button
                    key={m.workerProfileId}
                    type="button"
                    onClick={() => setSelectedMechanicUserId(m.userId)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-all space-y-2 ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-blue-600'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-blue-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
                            {m.fullName}
                          </span>
                          {m.verificationStatus === 'verified' && (
                            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {m.workerCategory} · {m.vehicleType || 'Service Kit'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-display font-extrabold text-sm tabular-nums text-blue-800 dark:text-blue-300">
                          ₹{m.estimatedCalloutFee}
                        </div>
                        <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          ~{m.etaMinutes} min · {m.distanceKm} km
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                        {m.ratingAvg > 0 ? `${m.ratingAvg.toFixed(1)} (${m.reviewCount})` : 'New'} · {m.completedJobs} jobs
                      </span>
                      <span className="font-semibold text-blue-700 dark:text-blue-400">
                        {isSelected ? (isHi ? 'चुना गया' : 'Selected') : isHi ? 'चुनें' : 'Select'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          </div>
        </div>
      </div>

      <RazorpayTestModal
        session={sandboxPaySession}
        onClose={() => setSandboxPaySession(null)}
        onSuccess={(msg) => {
          setFeedback({ kind: 'info', text: msg });
          onBookingCreated();
        }}
        onFailed={(msg) => {
          setFeedback({ kind: 'error', text: msg });
          onBookingCreated();
        }}
      />
    </div>
  );
}
