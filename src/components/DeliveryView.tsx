import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Crosshair,
  IndianRupee,
  KeyRound,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Star,
  Truck,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { t } from '../i18n/translations';
import { AddressItem, DeliveryJob, LocationSelection, PublicConfig, User } from '../types';
import { RazorpaySandboxOrderSession, RazorpayTestModal } from './RazorpayTestModal';
import { SimulatedMapCanvas, SimulatedMapPin } from './SimulatedMapCanvas';

interface DeliveryViewProps {
  lang: string;
  user: User | null;
  config?: PublicConfig | null;
  location: LocationSelection;
  addresses: AddressItem[];
  onRequireAuth: () => void;
  onNavigate: (tab: string) => void;
}

const PARCEL_CATEGORIES = [
  { id: 'Documents & Packages', en: 'Documents & Keys', hi: 'कागज़ात व चाबी' },
  { id: 'Food & Tiffin', en: 'Home Food / Tiffin', hi: 'घर का खाना / टिफिन' },
  { id: 'Groceries & Medicine', en: 'Kirana & Medicine', hi: 'किराना व दवाइयाँ' },
  { id: 'Electronics & Repair', en: 'Mobile / Repair Item', hi: 'मोबाइल / रिपेयर सामान' },
  { id: 'Heavy / Shop Goods', en: 'Heavy / Shop Box', hi: 'भारी / दुकान सामान' },
];

const DELIVERY_STEPS = ['Requested', 'Assigned', 'Picked Up', 'In Transit', 'Delivered'] as const;

export function DeliveryView({
  lang,
  user,
  config,
  location,
  addresses,
  onRequireAuth,
  onNavigate,
}: DeliveryViewProps) {
  const isHi = lang === 'hi';

  const [deliveries, setDeliveries] = useState<DeliveryJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [sandboxPaySession, setSandboxPaySession] = useState<RazorpaySandboxOrderSession | null>(null);

  const [parcelTitle, setParcelTitle] = useState('');
  const [parcelCategory, setParcelCategory] = useState('Documents & Packages');
  const [weightKg, setWeightKg] = useState(1.5);
  const [distanceKm, setDistanceKm] = useState(4);
  const [pickupAddress, setPickupAddress] = useState(() => {
    const def = addresses.find((a) => a.is_default) || addresses[0];
    if (def) return `${def.full_address}, ${def.district}`;
    return [location.village, location.district, location.state].filter(Boolean).join(', ');
  });
  const [dropAddress, setDropAddress] = useState('');
  const [pickupCoords, setPickupCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: location.lat,
    lng: location.lng,
  });
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'razorpay'>('cash');
  const [recipientMobile, setRecipientMobile] = useState('');
  const [notes, setNotes] = useState('');
  const [upiInputs, setUpiInputs] = useState<Record<string, string>>({});
  const [ratingInputs, setRatingInputs] = useState<Record<string, number>>({});
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  const estimatedFee = Math.round(
    35 + Math.max(1, Math.min(200, distanceKm)) * 10 + Math.max(0, Math.max(0.5, weightKg) - 2) * 12
  );

  const loadDeliveries = useCallback(async () => {
    if (!user) {
      setDeliveries([]);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ deliveries: DeliveryJob[] }>('/api/deliveries');
      setDeliveries(res.deliveries || []);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load deliveries.' });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadDeliveries();
  }, [loadDeliveries]);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setFeedback({ kind: 'error', text: isHi ? 'GPS इस डिवाइस पर उपलब्ध नहीं है।' : 'GPS is not supported on this device.' });
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setPickupCoords({ lat, lng });
        setPickupAddress((prev) =>
          prev && prev.length > 6
            ? prev
            : `${[location.district, location.state].filter(Boolean).join(', ') || 'Current Location'} (${lat}, ${lng})`
        );
        setGpsLoading(false);
      },
      () => {
        setGpsLoading(false);
        setFeedback({ kind: 'error', text: isHi ? 'GPS लोकेशन नहीं मिल सकी। कृपया पता लिखें।' : 'Could not fetch GPS location. Please type pickup address.' });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (parcelTitle.trim().length < 2 || pickupAddress.trim().length < 4 || dropAddress.trim().length < 4) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'कृपया पार्सल का नाम, पिकअप और ड्रॉप पता भरें।' : 'Please enter parcel item, pickup address, and drop address.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ delivery: DeliveryJob }>('/api/deliveries', {
        method: 'POST',
        body: {
          parcelTitle: parcelTitle.trim(),
          parcelCategory,
          weightKg,
          distanceKm,
          pickupAddress: pickupAddress.trim(),
          dropAddress: dropAddress.trim(),
          pickupLat: pickupCoords.lat,
          pickupLng: pickupCoords.lng,
          recipientMobile: recipientMobile.trim(),
          paymentMethod,
          notes: notes.trim(),
        },
      });
      setParcelTitle('');
      setDropAddress('');
      setRecipientMobile('');
      setNotes('');
      setFeedback({
        kind: 'info',
        text: isHi
          ? `पार्सल बुक हो गया! कोड: ${res.delivery.tracking_code} · डिलीवरी OTP: ${res.delivery.delivery_otp}`
          : `Parcel booked! Tracking ${res.delivery.tracking_code} · Recipient Delivery OTP: ${res.delivery.delivery_otp}`,
      });
      await loadDeliveries();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not book parcel delivery.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelDelivery = async (id: string) => {
    setBusyId(id);
    setFeedback(null);
    try {
      await apiRequest(`/api/deliveries/${id}/status`, { method: 'PATCH', body: { status: 'Cancelled' } });
      setFeedback({ kind: 'info', text: isHi ? 'पार्सल बुकिंग रद्द कर दी गई।' : 'Parcel delivery cancelled.' });
      await loadDeliveries();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to cancel parcel.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitUpiRef = async (id: string) => {
    const ref = (upiInputs[id] || '').trim().toUpperCase();
    if (ref.length < 8) {
      setFeedback({ kind: 'error', text: isHi ? 'कम से कम 8 अक्षर का UPI / UTR नंबर लिखें।' : 'Enter a valid 8+ character UPI / UTR reference ID.' });
      return;
    }
    setBusyId(id);
    setFeedback(null);
    try {
      await apiRequest(`/api/deliveries/${id}/upi-submit`, { method: 'POST', body: { upiReferenceId: ref } });
      setUpiInputs((prev) => ({ ...prev, [id]: '' }));
      setFeedback({ kind: 'info', text: isHi ? 'UPI रेफरेंस दर्ज हो गया!' : 'UPI payment reference submitted.' });
      await loadDeliveries();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to submit UPI reference.' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePayDeliveryOnline = async (del: DeliveryJob, preferredMethod: 'upi' | 'razorpay') => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setBusyId(del.id);
    setFeedback(null);
    try {
      const orderRes = await apiRequest<{
        orderId: string;
        amount: number;
        currency: string;
        keyId: string;
        sandboxSimulated?: boolean;
      }>(`/api/deliveries/${del.id}/razorpay/order`, {
        method: 'POST',
        body: { preferredMethod },
      });
      if (orderRes.sandboxSimulated || config?.razorpaySandboxSimulated) {
        setBusyId(null);
        setSandboxPaySession({
          kind: 'delivery',
          orderId: orderRes.orderId,
          amountPaise: orderRes.amount,
          keyId: orderRes.keyId,
          preferredMethod,
          title: `Parcel ${del.tracking_code}`,
          subtitle: del.parcel_title,
        });
        return;
      }
      setFeedback({
        kind: 'info',
        text: `Order ${orderRes.orderId} created. Complete payment in Razorpay or Sandbox Test Mode.`,
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to start delivery payment.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitDeliveryReview = async (id: string) => {
    const rating = ratingInputs[id] || 5;
    setBusyId(id);
    setFeedback(null);
    try {
      await apiRequest(`/api/deliveries/${id}/review`, {
        method: 'POST',
        body: { rating, comment: (commentInputs[id] || '').trim() },
      });
      setFeedback({ kind: 'info', text: isHi ? 'डिलीवरी पार्टनर की रेटिंग सेव हो गई!' : 'Delivery partner rating saved!' });
      await loadDeliveries();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to submit rating.' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Photo Hero Banner */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B132B] via-[#12204A] to-[#1D4ED8] text-white p-5 sm:p-6 shadow-md border border-blue-900/40 flex flex-col md:flex-row items-center gap-5">
        <div className="w-full md:w-52 h-36 rounded-2xl overflow-hidden border border-white/15 shrink-0 bg-slate-900">
          <img
            src="/src/assets/images/bir_parcel_delivery_1796296789892.jpg"
            alt={isHi ? 'BIR लोकल पार्सल व डिलीवरी' : 'BIR Local Parcel & Courier Delivery'}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="flex-1 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-200">
            <ShieldCheck className="w-4 h-4" />
            <span>{isHi ? '4-अंकों का डिलीवरी OTP सुरक्षित' : '4-Digit Recipient OTP Protected Delivery'}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
            {isHi ? 'BIR तेज़ पार्सल और लोकल डिलीवरी' : 'BIR Express Parcel & Courier Delivery'}
          </h1>
          <p className="text-xs sm:text-sm text-blue-100 max-w-2xl">
            {isHi
              ? 'चाबी, कागज़ात, टिफ़िन, दवा या दुकान का सामान शहर या गाँव में कहीं भी मिनटों में भेजें।'
              : 'Send documents, home tiffin, medicines, tools, or shop boxes anywhere across your town & nearby villages.'}
          </p>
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

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Book Parcel Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Package className="w-5 h-5 text-blue-600" />
              <span>{isHi ? 'नया पार्सल भेजें' : 'Book Instant Parcel Pickup'}</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('one_track')}
              className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
            >
              {isHi ? 'वन ट्रैकिंग देखें →' : 'Open One Tracking →'}
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'पार्सल में क्या है? *' : 'What are you sending? *'}
              </label>
              <input
                type="text"
                required
                value={parcelTitle}
                onChange={(e) => setParcelTitle(e.target.value)}
                placeholder={isHi ? 'जैसे: घर की चाबी, टिफिन, दवा का पैकेट' : 'e.g. House keys, Lunch tiffin, Inverter part'}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'सामान की श्रेणी' : 'Parcel Category'}
              </label>
              <select
                value={parcelCategory}
                onChange={(e) => setParcelCategory(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {PARCEL_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {isHi ? c.hi : c.en}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Pickup Address */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'पिकअप पता (जहाँ से उठाना है) *' : 'Pickup Address *'}
              </label>
              <button
                type="button"
                onClick={handleUseGps}
                disabled={gpsLoading}
                className="text-xs font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 hover:underline"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{gpsLoading ? '...' : isHi ? 'मेरी लोकेशन' : 'Use My GPS'}</span>
              </button>
            </div>
            <div className="relative">
              <MapPin className="w-4 h-4 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                placeholder={isHi ? 'पूरा पिकअप पता लिखें' : 'House / Shop no., street, landmark'}
                className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            {addresses.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {addresses.slice(0, 3).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setPickupAddress(`${a.full_address}, ${a.district}`)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold"
                  >
                    {a.label}: {a.full_address.slice(0, 24)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Drop Address */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {isHi ? 'ड्रॉप पता (जहाँ पहुँचाना है) *' : 'Drop Address & Receiver Landmark *'}
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-red-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                value={dropAddress}
                onChange={(e) => setDropAddress(e.target.value)}
                placeholder={isHi ? 'प्राप्तकर्ता का पता व नाम' : 'Recipient name, shop / flat, landmark'}
                className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          {/* Distance & Weight Sliders */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>{isHi ? 'अनुमानित दूरी' : 'Distance'}</span>
                <span className="tabular-nums text-blue-700 dark:text-blue-400">{distanceKm} km</span>
              </div>
              <input
                type="range"
                min={1}
                max={60}
                value={distanceKm}
                onChange={(e) => setDistanceKm(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
              <div className="flex gap-1.5 flex-wrap">
                {[2, 4, 8, 15, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDistanceKm(d)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      distanceKm === d
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {d} km
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>{isHi ? 'अनुमानित वज़न' : 'Parcel Weight'}</span>
                <span className="tabular-nums text-blue-700 dark:text-blue-400">{weightKg} kg</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={50}
                step={0.5}
                value={weightKg}
                onChange={(e) => setWeightKg(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
              <div className="flex gap-1.5 flex-wrap">
                {[1, 2, 5, 10, 20].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWeightKg(w)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      weightKg === w
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {w} kg
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'पेमेंट विकल्प' : 'Payment Method'}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['cash', 'upi', 'razorpay'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold ${
                      paymentMethod === m
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {m === 'cash' ? 'Cash' : m === 'upi' ? 'UPI' : 'Online'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                {isHi ? 'प्राप्तकर्ता का मोबाइल नंबर' : 'Recipient Mobile (Optional)'}
              </label>
              <input
                type="tel"
                maxLength={10}
                value={recipientMobile}
                onChange={(e) => setRecipientMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder={isHi ? '10 अंकों का मोबाइल नंबर' : '10-digit receiver mobile'}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {isHi ? 'विशेष निर्देश (वैकल्पिक)' : 'Delivery Note (Optional)'}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isHi ? 'जैसे: गेट पर कॉल करें, नाज़ुक सामान' : 'e.g. Call receiver on arrival, fragile box'}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                {isHi ? 'निश्चित डिलीवरी शुल्क' : 'Upfront Delivery Charge'} · {distanceKm} km · {weightKg} kg
              </div>
              <div className="font-display text-2xl font-extrabold tabular-nums text-blue-900 dark:text-white flex items-center gap-0.5">
                <IndianRupee className="w-5 h-5" />
                <span>{estimatedFee}</span>
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="bir-press min-h-[48px] px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-extrabold shadow-md shadow-blue-600/20"
            >
              {submitting
                ? isHi
                  ? 'बुक हो रहा है...'
                  : 'Booking Parcel...'
                : user
                  ? isHi
                    ? 'पार्सल बुक करें'
                    : 'Confirm Parcel Pickup'
                  : isHi
                    ? 'साइन इन कर बुक करें'
                    : 'Sign In to Send Parcel'}
            </button>
          </div>
        </form>

        {/* Live Deliveries Panel */}
        <div className="lg:col-span-5 space-y-4">
          {config?.simulatedMapsActive && deliveries.length > 0 && (() => {
            const activeDel = deliveries.find((x) => !['Delivered', 'Cancelled'].includes(x.status)) || deliveries[0];
            const pins: SimulatedMapPin[] = [];
            if (activeDel.pickup_lat != null && activeDel.pickup_lng != null) {
              pins.push({
                id: `del-p-${activeDel.id}`,
                kind: 'pickup',
                label: 'Pickup',
                subtitle: activeDel.pickup_address,
                lat: activeDel.pickup_lat,
                lng: activeDel.pickup_lng,
              });
            }
            if (activeDel.drop_lat != null && activeDel.drop_lng != null) {
              pins.push({
                id: `del-d-${activeDel.id}`,
                kind: 'drop',
                label: 'Drop',
                subtitle: activeDel.drop_address,
                lat: activeDel.drop_lat,
                lng: activeDel.drop_lng,
              });
            }
            return (
              <SimulatedMapCanvas
                title={`Simulated Parcel Tracking · ${activeDel.tracking_code}`}
                centerLat={activeDel.current_lat ?? activeDel.pickup_lat ?? 25.2618}
                centerLng={activeDel.current_lng ?? activeDel.pickup_lng ?? 83.2669}
                isTestMode={Boolean(config?.sandboxEnabled)}
                statusLabel={activeDel.status}
                etaMinutes={activeDel.eta_minutes}
                pins={pins}
                routeStart={
                  activeDel.pickup_lat != null && activeDel.pickup_lng != null
                    ? { lat: activeDel.pickup_lat, lng: activeDel.pickup_lng }
                    : null
                }
                routeEnd={
                  activeDel.drop_lat != null && activeDel.drop_lng != null
                    ? { lat: activeDel.drop_lat, lng: activeDel.drop_lng }
                    : null
                }
                trackerLatLng={
                  activeDel.current_lat != null && activeDel.current_lng != null
                    ? { lat: activeDel.current_lat, lng: activeDel.current_lng }
                    : null
                }
                onSimulateMove={
                  config?.sandboxEnabled && !['Delivered', 'Cancelled'].includes(activeDel.status)
                    ? async () => {
                        await apiRequest('/api/sandbox/simulate/delivery', {
                          method: 'POST',
                          body: { action: 'advance', deliveryId: activeDel.id },
                        });
                        await loadDeliveries();
                      }
                    : undefined
                }
                simulateMoveLabel="Step Parcel Location"
              />
            );
          })()}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Truck className="w-5 h-5 text-blue-600" />
              <span>{isHi ? 'मेरे पार्सल और ट्रैकिंग' : 'My Parcels & Tracking'}</span>
            </h2>
            <button
              type="button"
              onClick={loadDeliveries}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {isHi ? 'ताज़ा करें' : 'Refresh'}
            </button>
          </div>

          {!user ? (
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-3">
              <Package className="w-9 h-9 text-blue-600 mx-auto" />
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                {isHi
                  ? 'अपने पार्सल का स्टेटस व डिलीवरी OTP देखने के लिए साइन इन करें।'
                  : 'Sign in with your phone number to track your parcel pickups and 4-digit delivery OTPs.'}
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-xs font-bold"
              >
                {t('signIn', lang)}
              </button>
            </div>
          ) : loading ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {isHi ? 'पार्सल लोड हो रहे हैं...' : 'Loading parcels...'}
            </div>
          ) : deliveries.length === 0 ? (
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <Clock className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {isHi ? 'अभी कोई पार्सल बुक नहीं है' : 'No parcel deliveries yet'}
              </div>
              <p className="text-xs text-slate-500">
                {isHi ? 'पहला पार्सल भेजने के लिए बाईं ओर फ़ॉर्म भरें।' : 'Fill the form to send your first local parcel.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
              {deliveries.map((d) => {
                const stepIdx = DELIVERY_STEPS.indexOf(d.status as (typeof DELIVERY_STEPS)[number]);
                return (
                  <div
                    key={d.id}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] tabular-nums text-slate-500">
                          {d.tracking_code} · {d.weight_kg} kg · {d.distance_km} km
                          {d.eta_minutes ? ` · ~${d.eta_minutes} min ETA` : ''}
                        </div>
                        <div className="font-display font-extrabold text-sm text-slate-900 dark:text-white truncate">
                          {d.parcel_title}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-extrabold text-sm tabular-nums">₹{d.fee}</div>
                        <span
                          className={`inline-block mt-0.5 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            d.status === 'Delivered'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : d.status === 'Cancelled'
                                ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                                : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                          }`}
                        >
                          {d.status}
                        </span>
                      </div>
                    </div>

                    <div className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
                      <div className="line-clamp-1"><strong>From:</strong> {d.pickup_address}</div>
                      <div className="line-clamp-1"><strong>To:</strong> {d.drop_address}</div>
                      {d.recipient_mobile && (
                        <div className="tabular-nums text-[11px] text-slate-500">
                          <strong>{isHi ? 'प्राप्तकर्ता फ़ोन:' : 'Receiver:'}</strong> {d.recipient_mobile}
                        </div>
                      )}
                    </div>

                    {d.delivery_otp && d.delivery_otp !== '****' && d.status !== 'Delivered' && d.status !== 'Cancelled' && (
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                          <KeyRound className="w-4 h-4 shrink-0" />
                          <span>{isHi ? 'डिलीवरी OTP:' : 'Delivery Completion OTP:'}</span>
                        </div>
                        <span className="tabular-nums font-extrabold text-base tracking-widest px-2.5 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700">
                          {d.delivery_otp}
                        </span>
                      </div>
                    )}

                    {d.status !== 'Cancelled' && (
                      <div className="grid grid-cols-5 gap-1 pt-0.5">
                        {DELIVERY_STEPS.map((st, idx) => (
                          <div key={st} className="space-y-1">
                            <div className={`h-1.5 rounded-full ${stepIdx >= idx ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-800'}`} />
                            <div className={`text-[10px] text-center truncate font-semibold ${stepIdx >= idx ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400'}`}>
                              {st}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {d.payment_method === 'upi' &&
                      d.status !== 'Cancelled' &&
                      !['verified_paid', 'upi_reference_submitted'].includes(d.payment_status) && (
                        <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-2">
                          <div className="text-[11px] font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>{isHi ? 'UPI भुगतान के बाद UTR नंबर दर्ज करें' : 'Enter UPI / UTR Reference after paying ₹' + d.fee}</span>
                          </div>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={upiInputs[d.id] || ''}
                              onChange={(e) => setUpiInputs((prev) => ({ ...prev, [d.id]: e.target.value.toUpperCase() }))}
                              placeholder="UTR / UPI Ref ID"
                              className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-mono uppercase"
                            />
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => handleSubmitUpiRef(d.id)}
                              className="min-h-[36px] px-3 rounded-lg bg-blue-700 text-white text-xs font-bold"
                            >
                              {isHi ? 'सहेजें' : 'Submit'}
                            </button>
                          </div>
                        </div>
                      )}

                    {d.upi_reference_id && (
                      <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 font-mono-num">
                        UPI Ref: {d.upi_reference_id} ({d.payment_status.replace(/_/g, ' ')})
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {d.partner_name ? (
                        <div className="text-xs flex items-center gap-2 text-slate-700 dark:text-slate-300">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span><strong>{d.partner_name}</strong></span>
                          {d.partner_mobile && !d.partner_mobile.includes('*') && (
                            <a
                              href={`tel:${d.partner_mobile}`}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                            >
                              <Phone className="w-3 h-3" /> {t('callNow', lang)}
                            </a>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {d.status === 'Requested' ? (isHi ? 'नजदीकी डिलीवरी पार्टनर खोजे जा रहे हैं...' : 'Assigning nearby verified partner...') : ''}
                        </span>
                      )}

                      {d.status !== 'Cancelled' &&
                        d.payment_status !== 'verified_paid' &&
                        d.payment_method !== 'cash' &&
                        config?.razorpayConfigured && (
                          <div className="w-full pt-1 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => handlePayDeliveryOnline(d, 'upi')}
                              className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <Smartphone className="w-3.5 h-3.5" />
                              <span>{isHi ? 'UPI से पे करें' : 'Pay via UPI'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === d.id}
                              onClick={() => handlePayDeliveryOnline(d, 'razorpay')}
                              className="min-h-[36px] px-3 rounded-xl bg-slate-900 dark:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{isHi ? 'Razorpay टेस्ट पे' : 'Pay via Razorpay'}</span>
                            </button>
                          </div>
                        )}

                      {d.payment_status === 'verified_paid' && (
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Paid ({d.receipt_number || 'Verified'})
                        </div>
                      )}

                      {d.status === 'Requested' && (
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => handleCancelDelivery(d.id)}
                          className="min-h-[36px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> {isHi ? 'रद्द करें' : 'Cancel'}
                        </button>
                      )}
                    </div>

                    {d.status === 'Delivered' && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                        {d.rating ? (
                          <div className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                            <span>
                              {isHi ? `आपकी रेटिंग: ${d.rating}/5` : `Your Rating: ${d.rating}/5`}
                              {d.review_comment ? ` — "${d.review_comment}"` : ''}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-slate-700 dark:text-slate-200">
                                {isHi ? 'डिलीवरी पार्टनर को रेटिंग दें:' : 'Rate delivery partner:'}
                              </span>
                              <div className="flex items-center gap-1">
                                {[1, 2, 3, 4, 5].map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => setRatingInputs((prev) => ({ ...prev, [d.id]: st }))}
                                    aria-label={`Rate ${st} stars`}
                                    className="p-1"
                                  >
                                    <Star
                                      className={`w-4 h-4 ${
                                        (ratingInputs[d.id] || 5) >= st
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
                                value={commentInputs[d.id] || ''}
                                onChange={(e) => setCommentInputs((prev) => ({ ...prev, [d.id]: e.target.value }))}
                                placeholder={isHi ? 'टिप्पणी (वैकल्पिक)' : 'Short feedback (optional)'}
                                className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                              />
                              <button
                                type="button"
                                disabled={busyId === d.id}
                                onClick={() => handleSubmitDeliveryReview(d.id)}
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
        onSuccess={async (msg) => {
          setFeedback({ kind: 'info', text: msg });
          await loadDeliveries();
        }}
        onFailed={async (msg) => {
          setFeedback({ kind: 'error', text: msg });
          await loadDeliveries();
        }}
      />
    </div>
  );
}
