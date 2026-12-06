import React, { useCallback, useEffect, useState } from 'react';
import {
  Bike,
  Car,
  CarFront,
  CheckCircle2,
  Clock,
  CreditCard,
  Crosshair,
  IndianRupee,
  KeyRound,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Star,
  Tag,
  Truck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { t } from '../i18n/translations';
import {
  AddressItem,
  LocationSelection,
  NearbyDriver,
  PublicConfig,
  RideBooking,
  RideEstimate,
  RideStatus,
  RideVehicleType,
  User,
} from '../types';
import { RazorpaySandboxOrderSession, RazorpayTestModal } from './RazorpayTestModal';
import { SimulatedMapCanvas, SimulatedMapPin } from './SimulatedMapCanvas';

let rideRazorpayPromise: Promise<boolean> | null = null;
function loadRideRazorpaySdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (rideRazorpayPromise) return rideRazorpayPromise;
  rideRazorpayPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => {
        rideRazorpayPromise = null;
        resolve(false);
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      rideRazorpayPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return rideRazorpayPromise;
}

interface RideViewProps {
  lang: string;
  user: User | null;
  config?: PublicConfig | null;
  location: LocationSelection;
  addresses: AddressItem[];
  rides: RideBooking[];
  onRefresh: () => void;
  onRequireAuth: () => void;
  onNavigate?: (tab: string) => void;
}

const VEHICLE_META: Record<
  RideVehicleType,
  {
    titleEn: string;
    titleHi: string;
    descEn: string;
    descHi: string;
    seats: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  bike: {
    titleEn: 'Bike Ride',
    titleHi: 'बाइक राइड',
    descEn: 'Fast solo ride in traffic',
    descHi: 'तेज़ व किफ़ायती सवारी',
    seats: '1 Seat',
    Icon: Bike,
  },
  auto: {
    titleEn: 'Auto Rickshaw',
    titleHi: 'ऑटो रिक्शा',
    descEn: 'Doorstep daily travel',
    descHi: 'आसान लोकल सफ़र',
    seats: '3 Seats',
    Icon: CarFront,
  },
  cab: {
    titleEn: 'Cab / Car',
    titleHi: 'कैब / कार',
    descEn: 'AC family & outstation',
    descHi: 'आरामदायक परिवार सफ़र',
    seats: '4 Seats',
    Icon: Car,
  },
  pickup_tempo: {
    titleEn: 'Pickup / Tempo',
    titleHi: 'पिकअप / टेम्पो',
    descEn: 'Luggage & goods shifting',
    descHi: 'सामान व लोडिंग शिफ़्टिंग',
    seats: 'Goods',
    Icon: Truck,
  },
};

const QUICK_DISTANCE_PRESETS = [2, 5, 10, 20, 40];

const RIDE_STEPS: RideStatus[] = ['Requested', 'Accepted', 'Arriving', 'In Progress', 'Completed'];

export function RideView({
  lang,
  user,
  config,
  location,
  addresses,
  rides,
  onRefresh,
  onRequireAuth,
  onNavigate,
}: RideViewProps) {
  const isHi = lang === 'hi';

  const [vehicleType, setVehicleType] = useState<RideVehicleType>('auto');
  const [tripType, setTripType] = useState<'now' | 'scheduled'>('now');
  const [scheduledTime, setScheduledTime] = useState('');
  const [pickupAddress, setPickupAddress] = useState(() => {
    const def = addresses.find((a) => a.is_default) || addresses[0];
    if (def) return `${def.full_address}, ${def.district}`;
    if (location.district || location.state) {
      return [location.village, location.district, location.state].filter(Boolean).join(', ');
    }
    return '';
  });
  const [dropAddress, setDropAddress] = useState('');
  const [pickupCoords, setPickupCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: location.lat,
    lng: location.lng,
  });
  const [distanceKm, setDistanceKm] = useState<number>(5);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'razorpay'>('cash');
  const [contactMobile, setContactMobile] = useState(user?.mobile || '');
  const [notes, setNotes] = useState('');

  const [vehicleEstimates, setVehicleEstimates] = useState<RideEstimate[]>([]);
  const [selectedEstimate, setSelectedEstimate] = useState<RideEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [nearbyDrivers, setNearbyDrivers] = useState<NearbyDriver[]>([]);
  const [ratingInputs, setRatingInputs] = useState<Record<string, number>>({});
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  const [gpsConsentOpen, setGpsConsentOpen] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyRideId, setBusyRideId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [sandboxPaySession, setSandboxPaySession] = useState<RazorpaySandboxOrderSession | null>(null);

  useEffect(() => {
    if (user?.mobile && !contactMobile) {
      setContactMobile(user.mobile);
    }
  }, [user?.mobile, contactMobile]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (pickupCoords.lat !== null && pickupCoords.lng !== null) {
      params.set('lat', String(pickupCoords.lat));
      params.set('lng', String(pickupCoords.lng));
    }
    apiRequest<{ drivers: NearbyDriver[] }>(`/api/rides/nearby-drivers?${params.toString()}`)
      .then((res) => setNearbyDrivers(res.drivers || []))
      .catch(() => {});
  }, [pickupCoords.lat, pickupCoords.lng]);

  const handleSubmitRideRating = async (rideId: string) => {
    const rating = ratingInputs[rideId] || 5;
    setBusyRideId(rideId);
    setFeedback(null);
    try {
      await apiRequest(`/api/rides/${rideId}/review`, {
        method: 'POST',
        body: { rating, comment: (commentInputs[rideId] || '').trim() },
      });
      setFeedback({
        kind: 'info',
        text: isHi ? 'ड्राइवर को आपकी रेटिंग सेव कर दी गई है!' : 'Thank you! Driver rating saved.',
      });
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to save rating.' });
    } finally {
      setBusyRideId(null);
    }
  };

  const fetchEstimate = useCallback(async () => {
    setEstimating(true);
    try {
      const res = await apiRequest<{ estimate: RideEstimate; vehicles: RideEstimate[] }>('/api/rides/estimate', {
        method: 'POST',
        body: {
          vehicleType,
          distanceKm,
          pickupLat: pickupCoords.lat,
          pickupLng: pickupCoords.lng,
          couponCode: appliedCoupon || undefined,
        },
      });
      setSelectedEstimate(res.estimate);
      setVehicleEstimates(res.vehicles || []);
    } catch {
      // keep previous estimate visible if network fluctuates
    } finally {
      setEstimating(false);
    }
  }, [vehicleType, distanceKm, pickupCoords.lat, pickupCoords.lng, appliedCoupon]);

  useEffect(() => {
    fetchEstimate();
  }, [fetchEstimate]);

  const handleConfirmGps = () => {
    setGpsConsentOpen(false);
    if (!navigator.geolocation) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'आपके फ़ोन में GPS उपलब्ध नहीं है।' : 'GPS is not supported on this device.',
      });
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setPickupCoords({ lat, lng });
        setPickupAddress((prev) =>
          prev && !prev.startsWith('GPS')
            ? prev
            : `GPS Location (${lat}, ${lng})${location.district ? `, ${location.district}` : ''}`
        );
        setGpsLoading(false);
        setFeedback({
          kind: 'info',
          text: isHi ? 'पिकअप लोकेशन GPS से भर दी गई है।' : 'Pickup location updated from your GPS.',
        });
      },
      () => {
        setGpsLoading(false);
        setFeedback({
          kind: 'error',
          text: isHi
            ? 'GPS लोकेशन नहीं मिल सकी। कृपया पिकअप पता लिखें।'
            : 'Unable to fetch GPS location. Please type your pickup location.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleApplyCoupon = () => {
    const clean = couponInput.trim().toUpperCase();
    setAppliedCoupon(clean);
    if (!clean) {
      setFeedback(null);
      return;
    }
    setFeedback({
      kind: 'info',
      text: isHi ? `कूपन "${clean}" किराए में जाँचा जा रहा है।` : `Checking coupon "${clean}" on your fare.`,
    });
  };

  const handleBookRide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (pickupAddress.trim().length < 4) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'कृपया सही पिकअप पता लिखें।' : 'Please enter a valid pickup location.',
      });
      return;
    }
    if (dropAddress.trim().length < 4) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'कृपया सही ड्रॉप (मंज़िल) पता लिखें।' : 'Please enter a valid drop destination.',
      });
      return;
    }
    if (tripType === 'scheduled' && !scheduledTime.trim()) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'कृपया राइड का समय चुनें।' : 'Please choose a pickup time for your scheduled ride.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ride: RideBooking }>('/api/rides', {
        method: 'POST',
        body: {
          vehicleType,
          tripType,
          pickupAddress: pickupAddress.trim(),
          dropAddress: dropAddress.trim(),
          pickupLat: pickupCoords.lat,
          pickupLng: pickupCoords.lng,
          distanceKm,
          paymentMethod,
          couponCode: appliedCoupon || undefined,
          contactMobile: contactMobile.trim() || user.mobile,
          scheduledTime: tripType === 'scheduled' ? scheduledTime : '',
          notes: notes.trim(),
          state: location.state,
          district: location.district,
          pinCode: location.pinCode,
        },
      });
      setDropAddress('');
      setNotes('');
      setFeedback({
        kind: 'info',
        text: isHi
          ? `राइड बुक हो गई! कोड: ${res.ride.ride_code} · स्टार्ट OTP: ${res.ride.ride_otp}`
          : `Ride booked! Code: ${res.ride.ride_code} · Share Start OTP ${res.ride.ride_otp} with your driver.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to book ride right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRide = async (rideId: string) => {
    setBusyRideId(rideId);
    setFeedback(null);
    try {
      await apiRequest(`/api/rides/${rideId}/status`, {
        method: 'PATCH',
        body: { status: 'Cancelled' },
      });
      setFeedback({
        kind: 'info',
        text: isHi ? 'राइड रद्द कर दी गई है।' : 'Ride booking has been cancelled.',
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not cancel ride.',
      });
    } finally {
      setBusyRideId(null);
    }
  };

  const handlePayRideOnline = async (ride: RideBooking, preferredMethod: 'upi' | 'razorpay') => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setBusyRideId(ride.id);
    setFeedback(null);
    try {
      const rzpOrder = await apiRequest<{
        orderId: string;
        amount: number;
        currency: string;
        keyId: string;
        sandboxSimulated?: boolean;
      }>(`/api/rides/${ride.id}/razorpay/order`, {
        method: 'POST',
        body: { preferredMethod },
      });
      if (rzpOrder.sandboxSimulated || config?.razorpaySandboxSimulated) {
        setBusyRideId(null);
        setSandboxPaySession({
          kind: 'ride',
          orderId: rzpOrder.orderId,
          amountPaise: rzpOrder.amount,
          keyId: rzpOrder.keyId,
          preferredMethod,
          title: `Ride ${ride.ride_code}`,
          subtitle: `${ride.pickup_address} -> ${ride.drop_address}`,
        });
        return;
      }
      const sdkLoaded = await loadRideRazorpaySdk();
      if (!sdkLoaded || !window.Razorpay) {
        setFeedback({ kind: 'error', text: `Order ${rzpOrder.orderId} created, but Razorpay Checkout SDK failed to load.` });
        setBusyRideId(null);
        return;
      }
      const rzp = new window.Razorpay({
        key: rzpOrder.keyId,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        name: 'BIR',
        description: `Ride ${ride.ride_code}`,
        order_id: rzpOrder.orderId,
        prefill: {
          name: user.full_name || '',
          email: user.email || '',
          contact: user.mobile || ride.contact_mobile || '',
        },
        theme: { color: '#2563EB' },
        modal: {
          ondismiss: async () => {
            await apiRequest(`/api/rides/${ride.id}/razorpay/failed`, {
              method: 'POST',
              body: { orderId: rzpOrder.orderId, reason: 'Payment window closed before completion.' },
            }).catch(() => undefined);
            setBusyRideId(null);
            onRefresh();
          },
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          try {
            await apiRequest(`/api/rides/${ride.id}/razorpay/verify`, {
              method: 'POST',
              body: {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                preferredMethod,
              },
            });
            setFeedback({
              kind: 'info',
              text: isHi ? `राइड ${ride.ride_code} का ऑनलाइन पेमेंट सत्यापित हो गया!` : `Ride ${ride.ride_code} payment verified!`,
            });
            onRefresh();
          } catch (err) {
            setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Payment verification failed.' });
          } finally {
            setBusyRideId(null);
          }
        },
      });
      rzp.on('payment.failed', async (evt: Record<string, unknown>) => {
        const errInfo = (evt.error || {}) as { description?: string; metadata?: { payment_id?: string } };
        await apiRequest(`/api/rides/${ride.id}/razorpay/failed`, {
          method: 'POST',
          body: { orderId: rzpOrder.orderId, paymentId: errInfo.metadata?.payment_id, reason: errInfo.description || 'Payment failed.' },
        }).catch(() => undefined);
        setFeedback({ kind: 'error', text: errInfo.description || 'Ride payment failed. Please retry.' });
        setBusyRideId(null);
        onRefresh();
      });
      rzp.open();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to start Razorpay checkout.' });
      setBusyRideId(null);
    }
  };

  const activeEstimate =
    vehicleEstimates.find((v) => v.vehicleType === vehicleType) || selectedEstimate;

  return (
    <div className="space-y-6">
      {/* Top Hero Header with Local Vehicle Photo */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B132B] via-[#12204A] to-[#172554] text-white p-5 sm:p-6 shadow-md border border-blue-900/40 flex flex-col md:flex-row md:items-center gap-5">
        <div className="w-full md:w-52 h-36 rounded-2xl overflow-hidden border border-white/15 shrink-0 bg-slate-900">
          <img
            src="/src/assets/images/bir_ride_vehicles_1796296787942.jpg"
            alt={isHi ? 'BIR बाइक, ऑटो, कैब और टेम्पो सवारी' : 'BIR Bike, Auto, Cab & Pickup Tempo Rides'}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="flex-1 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-300">
              <ShieldCheck className="w-4 h-4 text-blue-400" />
              <span>
                {isHi
                  ? 'सत्यापित ड्राइवर · OTP सुरक्षित राइड'
                  : 'Verified Drivers · 4-Digit Start OTP Protection'}
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              {isHi ? 'BIR राइड बुकिंग — बाइक, ऑटो और कैब' : 'BIR Ride Booking — Bike, Auto & Cab'}
            </h1>
            <p className="text-sm text-slate-200 max-w-2xl">
              {isHi
                ? 'पिकअप और ड्रॉप चुनें, तुरंत किराया देखें और 1 टैप में सवारी बुक करें।'
                : 'Enter pickup & drop, check clear upfront fare, and book a nearby ride in seconds.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 font-semibold">
              {isHi ? 'Cash या UPI पेमेंट' : 'Cash or UPI Payment'}
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-blue-600/80 border border-blue-400/30 font-semibold">
              {isHi ? 'कोड BIR50 लगाएँ' : 'Use Code: BIR50'}
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('emergency')}
                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold inline-flex items-center gap-1"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>{isHi ? 'गाड़ी खराब? मैकेनिक SOS →' : 'Breakdown? Emergency Mechanic →'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {nearbyDrivers.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {isHi
                ? `पास में ${nearbyDrivers.length} सत्यापित ड्राइवर उपलब्ध (~${nearbyDrivers[0].etaMinutes} मिनट में)`
                : `${nearbyDrivers.length} verified drivers nearby (~${nearbyDrivers[0].etaMinutes} min pickup ETA)`}
            </span>
          </div>
          <div className="flex flex-wrap gap-3 text-slate-600 dark:text-slate-300 tabular-nums">
            {nearbyDrivers.slice(0, 3).map((d) => (
              <span key={d.workerProfileId}>
                {d.fullName.split(' ')[0]} · {d.vehicleType} ({d.distanceKm} km)
              </span>
            ))}
          </div>
        </section>
      )}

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

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Booking Form Card */}
        <form
          onSubmit={handleBookRide}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Navigation className="w-5 h-5 text-blue-600" />
              <span>{isHi ? '1. कहाँ से कहाँ जाना है?' : '1. Pickup & Drop Route'}</span>
            </h2>
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setTripType('now')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  tripType === 'now'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {isHi ? 'अभी जाएँ' : 'Ride Now'}
              </button>
              <button
                type="button"
                onClick={() => setTripType('scheduled')}
                className={`px-3 py-1.5 rounded-lg transition-colors ${
                  tripType === 'scheduled'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {isHi ? 'समय चुनें' : 'Schedule'}
              </button>
            </div>
          </div>

          {/* Pickup */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'पिकअप लोकेशन *' : 'Pickup Location *'}
              </label>
              <button
                type="button"
                disabled={gpsLoading}
                onClick={() => setGpsConsentOpen(true)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1 hover:bg-blue-100"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{gpsLoading ? (isHi ? 'खोज रहा है...' : 'Locating...') : t('useGpsHere', lang)}</span>
              </button>
            </div>

            <div className="relative">
              <MapPin className="w-4 h-4 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                placeholder={isHi ? 'जैसे: रेलवे स्टेशन, मेन बाज़ार, गाँव का नाम' : 'e.g. Main Bazaar, Railway Station, Home Gate'}
                className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {addresses.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {addresses.slice(0, 3).map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => setPickupAddress(`${addr.full_address}, ${addr.district}`)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:border-blue-600"
                  >
                    {addr.label}: {addr.full_address.slice(0, 28)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Explicit GPS Consent Card */}
          {gpsConsentOpen && (
            <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-2.5">
              <div className="text-xs font-bold text-blue-950 dark:text-blue-200">
                {t('gpsConsentTitle', lang)}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                {t('gpsConsentDesc', lang)}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleConfirmGps}
                  className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  {t('allowGps', lang)}
                </button>
                <button
                  type="button"
                  onClick={() => setGpsConsentOpen(false)}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  {isHi ? 'खुद लिखें' : 'Enter Manually'}
                </button>
              </div>
            </div>
          )}

          {/* Drop */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {isHi ? 'ड्रॉप लोकेशन (कहाँ जाना है) *' : 'Drop Destination *'}
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-red-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                value={dropAddress}
                onChange={(e) => setDropAddress(e.target.value)}
                placeholder={isHi ? 'जैसे: बस स्टैंड, हॉस्पिटल, कॉलेज रोड' : 'e.g. Bus Stand, City Hospital, Tech Park'}
                className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {tripType === 'scheduled' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'पिकअप का समय *' : 'Scheduled Pickup Time *'}
              </label>
              <input
                type="datetime-local"
                required
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          )}

          {/* Distance Selector */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-700 dark:text-slate-300">
                {isHi ? 'अनुमानित दूरी (किमी)' : 'Estimated Trip Distance'}
              </span>
              <span className="font-mono-num text-blue-700 dark:text-blue-400 text-sm">
                {distanceKm} km
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              step={1}
              value={distanceKm}
              onChange={(e) => setDistanceKm(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
            <div className="flex flex-wrap gap-2">
              {QUICK_DISTANCE_PRESETS.map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => setDistanceKm(km)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold border transition-colors ${
                    distanceKm === km
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {km} km
                </button>
              ))}
            </div>
          </div>

          {/* Vehicle Selection */}
          <div className="space-y-2.5">
            <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {isHi ? '2. सवारी चुनें' : '2. Choose Vehicle'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(Object.keys(VEHICLE_META) as RideVehicleType[]).map((vKey) => {
                const meta = VEHICLE_META[vKey];
                const Icon = meta.Icon;
                const est = vehicleEstimates.find((item) => item.vehicleType === vKey);
                const selected = vehicleType === vKey;
                return (
                  <button
                    key={vKey}
                    type="button"
                    onClick={() => setVehicleType(vKey)}
                    className={`bir-press text-left p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                      selected
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/50 ring-2 ring-blue-600/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-blue-400'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-blue-600 text-white'
                            : 'bg-blue-50 dark:bg-slate-800 text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {isHi ? meta.titleHi : meta.titleEn}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {isHi ? meta.descHi : meta.descEn} · {meta.seats}
                        </div>
                        {est && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                            ~{est.etaMinutes} min ETA
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-display font-extrabold text-base font-mono-num text-slate-900 dark:text-white">
                        {est ? `₹${est.finalFare}` : '—'}
                      </div>
                      {est && est.couponDiscount > 0 && (
                        <div className="text-[11px] line-through text-slate-400 font-mono-num">
                          ₹{est.estimatedFare}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Coupon, Payment & Contact */}
          <div className="grid sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('couponCodeLabel', lang)}
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="BIR50"
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold uppercase"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyCoupon}
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold"
                >
                  {t('applyCoupon', lang)}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCouponInput('BIR50');
                  setAppliedCoupon('BIR50');
                }}
                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
              >
                {isHi ? '1 टैप में BIR50 (₹50 छूट) लगाएँ' : 'Tap to apply BIR50 (₹50 off)'}
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'संपर्क मोबाइल नंबर' : 'Passenger Contact Number'}
              </label>
              <input
                type="tel"
                value={contactMobile}
                onChange={(e) => setContactMobile(e.target.value)}
                placeholder={isHi ? '10 अंकों का मोबाइल नंबर' : '10-digit mobile number'}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
          </div>

          {/* Payment Method */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {isHi ? 'पेमेंट का तरीका' : 'Payment Method'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['cash', isHi ? 'Cash (ड्रॉप पर)' : 'Cash on Drop'],
                  ['upi', 'UPI'],
                  ['razorpay', isHi ? 'ऑनलाइन' : 'Online Pay'],
                ] as const
              ).map(([method, label]) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold transition-colors ${
                    paymentMethod === method
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {isHi ? 'ड्राइवर के लिए नोट (वैकल्पिक)' : 'Note for Driver (optional)'}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isHi ? 'जैसे: मेन गेट के बाहर खड़ा हूँ, 2 बैग हैं' : 'e.g. Waiting near main gate, 2 bags'}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          {/* Fare Summary & Submit */}
          <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {isHi ? 'अनुमानित कुल किराया' : 'Estimated Ride Fare'} · {activeEstimate?.distanceKm || distanceKm} km
              </div>
              <div className="font-display text-2xl font-extrabold font-mono-num text-blue-900 dark:text-white flex items-center gap-1">
                <IndianRupee className="w-5 h-5" />
                <span>{estimating && !activeEstimate ? '...' : activeEstimate?.finalFare ?? '—'}</span>
                {activeEstimate && activeEstimate.couponDiscount > 0 && (
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 ml-1">
                    (Saved ₹{activeEstimate.couponDiscount})
                  </span>
                )}
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="bir-press min-h-[50px] px-6 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-extrabold shadow-md shadow-blue-600/20 whitespace-nowrap"
            >
              {submitting
                ? isHi
                  ? 'बुक हो रहा है...'
                  : 'Booking Ride...'
                : user
                  ? isHi
                    ? 'अभी राइड बुक करें'
                    : 'Confirm Ride Booking'
                  : isHi
                    ? 'बुक करने के लिए साइन इन करें'
                    : 'Sign In to Book Ride'}
            </button>
          </div>
        </form>

        {/* Live Rides & Tracking Panel */}
        <div className="lg:col-span-5 space-y-4">
          {config?.simulatedMapsActive && (() => {
            const activeRide = rides.find((x) => !['Completed', 'Cancelled'].includes(x.status)) || rides[0];
            const pins: SimulatedMapPin[] = nearbyDrivers
              .filter((d) => d.lat != null && d.lng != null)
              .map((d) => ({
                id: d.workerProfileId,
                kind: 'driver',
                label: d.fullName,
                subtitle: `${d.vehicleType} (${d.vehicleNumber || 'Chandauli'})`,
                lat: d.lat!,
                lng: d.lng!,
                etaMinutes: d.etaMinutes,
              }));
            if (activeRide?.pickup_lat != null && activeRide?.pickup_lng != null) {
              pins.push({
                id: `p-${activeRide.id}`,
                kind: 'pickup',
                label: 'Pickup',
                subtitle: activeRide.pickup_address,
                lat: activeRide.pickup_lat,
                lng: activeRide.pickup_lng,
              });
            }
            if (activeRide?.drop_lat != null && activeRide?.drop_lng != null) {
              pins.push({
                id: `d-${activeRide.id}`,
                kind: 'drop',
                label: 'Drop',
                subtitle: activeRide.drop_address,
                lat: activeRide.drop_lat,
                lng: activeRide.drop_lng,
              });
            }
            return (
              <SimulatedMapCanvas
                title={activeRide ? `Live Ride Radar · ${activeRide.ride_code}` : 'Nearby Mock Drivers Radar'}
                centerLat={pickupCoords.lat ?? 25.2602}
                centerLng={pickupCoords.lng ?? 83.2683}
                isTestMode={Boolean(config?.sandboxEnabled)}
                statusLabel={activeRide ? activeRide.status : `${nearbyDrivers.length} drivers nearby`}
                pins={pins}
                routeStart={
                  activeRide?.pickup_lat != null && activeRide?.pickup_lng != null
                    ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng }
                    : null
                }
                routeEnd={
                  activeRide?.drop_lat != null && activeRide?.drop_lng != null
                    ? { lat: activeRide.drop_lat, lng: activeRide.drop_lng }
                    : null
                }
                trackerLatLng={
                  activeRide?.current_lat != null && activeRide?.current_lng != null
                    ? { lat: activeRide.current_lat, lng: activeRide.current_lng }
                    : null
                }
                onSimulateMove={
                  config?.sandboxEnabled
                    ? async () => {
                        if (activeRide && !['Completed', 'Cancelled'].includes(activeRide.status)) {
                          await apiRequest('/api/sandbox/simulate/ride', {
                            method: 'POST',
                            body: { action: 'advance', rideId: activeRide.id },
                          });
                        } else {
                          await apiRequest('/api/sandbox/simulate/mock-drivers', {
                            method: 'POST',
                            body: { lat: pickupCoords.lat ?? 25.2602, lng: pickupCoords.lng ?? 83.2683 },
                          });
                        }
                        const params = new URLSearchParams();
                        if (pickupCoords.lat !== null && pickupCoords.lng !== null) {
                          params.set('lat', String(pickupCoords.lat));
                          params.set('lng', String(pickupCoords.lng));
                        }
                        const drvRes = await apiRequest<{ drivers: NearbyDriver[] }>(`/api/rides/nearby-drivers?${params.toString()}`);
                        setNearbyDrivers(drvRes.drivers || []);
                        onRefresh();
                      }
                    : undefined
                }
                simulateMoveLabel={
                  activeRide && !['Completed', 'Cancelled'].includes(activeRide.status)
                    ? 'Step Driver Progress'
                    : 'Move Mock Drivers'
                }
              />
            );
          })()}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                {isHi ? 'मेरी राइड्स और लाइव ट्रैकिंग' : 'My Rides & Live Tracking'}
              </h2>
              <button
                type="button"
                onClick={onRefresh}
                className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="w-3.5 h-3.5" /> {isHi ? 'ताज़ा करें' : 'Refresh'}
              </button>
            </div>

            {!user ? (
              <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <CarFront className="w-9 h-9 text-blue-600 mx-auto" />
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  {isHi
                    ? 'अपनी राइड्स, ड्राइवर का नाम और स्टार्ट OTP देखने के लिए मोबाइल नंबर से लॉगिन करें।'
                    : 'Sign in with your mobile number to track active rides, driver details, and your Start Ride OTP.'}
                </p>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="min-h-[42px] px-5 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  {t('signIn', lang)}
                </button>
              </div>
            ) : rides.length === 0 ? (
              <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-1.5">
                <Clock className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  {isHi ? 'अभी कोई राइड बुक नहीं है' : 'No rides booked yet'}
                </div>
                <p className="text-xs text-slate-500">
                  {isHi
                    ? 'बाईं ओर से पिकअप व ड्रॉप चुनकर अपनी पहली बाइक, ऑटो या कैब राइड बुक करें।'
                    : 'Choose your pickup, drop, and vehicle on the left to book your first ride.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                {rides.map((r) => {
                  const meta = VEHICLE_META[r.vehicle_type] || VEHICLE_META.auto;
                  const VIcon = meta.Icon;
                  const currentStepIdx = RIDE_STEPS.indexOf(r.status);
                  const canCancel = ['Requested', 'Accepted', 'Arriving'].includes(r.status);
                  return (
                    <div
                      key={r.id}
                      className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                            <VIcon className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-mono-num text-slate-500">
                              {r.ride_code} · {r.distance_km} km
                            </div>
                            <div className="font-display text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {isHi ? meta.titleHi : meta.titleEn}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-num font-extrabold text-sm text-slate-900 dark:text-white">
                            ₹{r.final_fare}
                          </div>
                          <span
                            className={`inline-block mt-0.5 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              r.status === 'Completed'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : r.status === 'Cancelled'
                                  ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                                  : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                            }`}
                          >
                            {r.status}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs space-y-1 text-slate-700 dark:text-slate-300">
                        <div className="flex items-start gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                          <span className="line-clamp-1">{r.pickup_address}</span>
                        </div>
                        <div className="flex items-start gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-red-500 mt-1.5 shrink-0" />
                          <span className="line-clamp-1">{r.drop_address}</span>
                        </div>
                      </div>

                      {/* 4-Digit Start Ride OTP */}
                      {r.ride_otp && r.ride_otp !== '****' && ['Requested', 'Accepted', 'Arriving'].includes(r.status) && (
                        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                            <KeyRound className="w-4 h-4 shrink-0" />
                            <span>{isHi ? 'ड्राइवर को स्टार्ट OTP बताएं:' : 'Share Start Ride OTP:'}</span>
                          </div>
                          <span className="font-mono-num font-extrabold text-base tracking-widest px-2.5 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-slate-900 dark:text-white">
                            {r.ride_otp}
                          </span>
                        </div>
                      )}

                      {/* Live 5-Step Progress */}
                      {r.status !== 'Cancelled' && (
                        <div className="grid grid-cols-5 gap-1 pt-1">
                          {RIDE_STEPS.map((step, idx) => {
                            const reached = currentStepIdx >= idx;
                            return (
                              <div key={step} className="space-y-1">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    reached ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-800'
                                  }`}
                                />
                                <div
                                  className={`text-[10px] text-center truncate font-semibold ${
                                    reached ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400'
                                  }`}
                                >
                                  {step === 'In Progress' ? 'On Trip' : step}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {r.driver_name ? (
                          <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>
                              {isHi ? 'ड्राइवर:' : 'Driver:'} <strong>{r.driver_name}</strong>
                            </span>
                            {r.driver_mobile && !r.driver_mobile.includes('*') && (
                              <a
                                href={`tel:${r.driver_mobile}`}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                              >
                                <Phone className="w-3 h-3" /> {t('callNow', lang)}
                              </a>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            {r.status === 'Requested'
                              ? isHi
                                ? 'नजदीकी सत्यापित ड्राइवर खोजे जा रहे हैं...'
                                : 'Searching nearby verified drivers...'
                              : ''}
                          </span>
                        )}

                        {r.status !== 'Cancelled' && r.payment_status !== 'verified_paid' && r.payment_method !== 'cash' && (
                          <div className="w-full pt-1 flex flex-wrap items-center gap-2">
                            {config?.razorpayConfigured ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyRideId === r.id}
                                  onClick={() => handlePayRideOnline(r, 'upi')}
                                  className="min-h-[38px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                                >
                                  <Smartphone className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'UPI से पे करें' : 'Pay via UPI'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busyRideId === r.id}
                                  onClick={() => handlePayRideOnline(r, 'razorpay')}
                                  className="min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'Razorpay से पे करें' : 'Pay via Razorpay'}</span>
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-amber-700 dark:text-amber-300">
                                {isHi
                                  ? 'ऑनलाइन पेमेंट के लिए सर्वर में RAZORPAY कुंजी आवश्यक है (आप ड्राइवर को Cash दे सकते हैं)।'
                                  : 'Online checkout awaits RAZORPAY_KEY_ID configuration on server; pay driver in Cash or ask partner.'}
                              </span>
                            )}
                          </div>
                        )}

                        {r.payment_status === 'verified_paid' && (
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Paid Online ({r.receipt_number || 'Verified'})
                          </div>
                        )}

                        {canCancel && (
                          <button
                            type="button"
                            disabled={busyRideId === r.id}
                            onClick={() => handleCancelRide(r.id)}
                            className="min-h-[34px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-bold inline-flex items-center gap-1 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>{isHi ? 'रद्द करें' : 'Cancel Ride'}</span>
                          </button>
                        )}
                      </div>

                      {r.status === 'Completed' && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                          {r.rating ? (
                            <div className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                              <span>
                                {isHi ? `आपकी रेटिंग: ${r.rating}/5` : `Your Driver Rating: ${r.rating}/5`}
                                {r.review_comment ? ` — "${r.review_comment}"` : ''}
                              </span>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-slate-700 dark:text-slate-200">
                                  {isHi ? 'ड्राइवर को रेटिंग दें:' : 'Rate your driver:'}
                                </span>
                                <div className="flex items-center gap-1">
                                  {[1, 2, 3, 4, 5].map((st) => (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => setRatingInputs((prev) => ({ ...prev, [r.id]: st }))}
                                      aria-label={`Rate ${st} stars`}
                                      className="p-1"
                                    >
                                      <Star
                                        className={`w-4 h-4 ${
                                          (ratingInputs[r.id] || 5) >= st
                                            ? 'fill-amber-400 text-amber-500'
                                            : 'text-slate-300 dark:text-slate-700'
                                        }`}
                                      />
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={commentInputs[r.id] || ''}
                                  onChange={(e) => setCommentInputs((prev) => ({ ...prev, [r.id]: e.target.value }))}
                                  placeholder={isHi ? 'अनुभव लिखें (वैकल्पिक)' : 'Short feedback (optional)'}
                                  className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={busyRideId === r.id}
                                  onClick={() => handleSubmitRideRating(r.id)}
                                  className="min-h-[36px] px-3 rounded-lg bg-blue-600 text-white text-xs font-bold"
                                >
                                  {isHi ? 'भेजें' : 'Submit'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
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
          onRefresh();
        }}
        onFailed={(msg) => {
          setFeedback({ kind: 'error', text: msg });
          onRefresh();
        }}
      />
    </div>
  );
}
