import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Play,
  FileCheck2,
  Upload,
  Star,
  IndianRupee,
  Clock,
  ShieldCheck,
  Banknote,
  Save,
  Phone,
  MessageSquare,
  AlertTriangle,
  FileText,
  Image as ImageIcon,
  Video,
  X,
  CarFront,
  KeyRound,
  Navigation,
  Package,
} from 'lucide-react';
import { apiRequest, fetchProtectedFileObjectUrl, uploadFileAsBase64 } from '../lib/api';
import { Booking, DeliveryJob, IndiaStateNode, RideBooking, User } from '../types';
import { BookingChatModal } from './BookingChatModal';
import { PartnerPayoutSection } from './PartnerPayoutSection';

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
];

interface WorkerProfileRow {
  id: string;
  user_id: string;
  full_name: string;
  worker_category?: string;
  bio: string;
  skills_json: string;
  experience_years: number;
  service_area: string;
  radius_km: number;
  state: string;
  district: string;
  village: string;
  pin_code: string;
  hourly_rate: number;
  daily_rate: number;
  languages_json: string;
  available_dates_json: string;
  is_available: number;
  verification_status: string;
  rating_avg: number;
  review_count: number;
  completed_jobs: number;
  vehicle_type?: string;
  vehicle_number?: string;
  payout_upi?: string;
  emergency_ready?: number;
}

interface DocumentRow {
  id: string;
  doc_type: string;
  doc_number_masked: string;
  file_url: string;
  status: string;
  admin_notes: string;
  created_at: string;
}

interface ReviewRow {
  id: string;
  rating: number;
  comment: string;
  reviewer_name: string;
  created_at: string;
}

interface WorkerDashboardProps {
  user: User | null;
  indiaLocations: IndiaStateNode[];
  onRequireAuth: () => void;
  onRefreshCatalog: () => void;
}

function parseList(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

export function WorkerDashboard({
  user,
  indiaLocations,
  onRequireAuth,
  onRefreshCatalog,
}: WorkerDashboardProps) {
  const [profile, setProfile] = useState<WorkerProfileRow | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [rides, setRides] = useState<RideBooking[]>([]);
  const [rideOtps, setRideOtps] = useState<Record<string, string>>({});
  const [deliveries, setDeliveries] = useState<DeliveryJob[]>([]);
  const [deliveryOtps, setDeliveryOtps] = useState<Record<string, string>>({});
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [totalEarned, setTotalEarned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Editable Profile Form
  const [fullName, setFullName] = useState('');
  const [workerCategory, setWorkerCategory] = useState('Independent Professionals');
  const [bio, setBio] = useState('');
  const [skillsCsv, setSkillsCsv] = useState('');
  const [experienceYears, setExperienceYears] = useState(2);
  const [serviceArea, setServiceArea] = useState('');
  const [radiusKm, setRadiusKm] = useState(25);
  const [hourlyRate, setHourlyRate] = useState(300);
  const [dailyRate, setDailyRate] = useState(1200);
  const [languagesCsv, setLanguagesCsv] = useState('Hindi, English');
  const [availableDatesCsv, setAvailableDatesCsv] = useState('');
  const [isAvailable, setIsAvailable] = useState(true);
  const [stateName, setStateName] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [villageName, setVillageName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [payoutUpi, setPayoutUpi] = useState('');
  const [emergencyReady, setEmergencyReady] = useState(false);

  // KYC Document Form
  const [docType, setDocType] = useState('aadhaar_masked');
  const [docNumberMasked, setDocNumberMasked] = useState('');
  const [docFileUrl, setDocFileUrl] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Chat, Media & Quotation Modal State
  const [chatBooking, setChatBooking] = useState<Booking | null>(null);
  const [quoteBookingId, setQuoteBookingId] = useState<string | null>(null);
  const [quoteAmount, setQuoteAmount] = useState('');
  const [quoteNotes, setQuoteNotes] = useState('');
  const [mediaViewer, setMediaViewer] = useState<{ title: string; objectUrl: string; isVideo: boolean } | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);

  const isPartnerRole =
    user &&
    ['worker', 'service_provider', 'technician', 'delivery_partner', 'admin'].includes(user.role);

  const loadDashboard = useCallback(async () => {
    if (!isPartnerRole) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [dash, docsRes, ridesRes, delRes] = await Promise.all([
        apiRequest<{
          profile: WorkerProfileRow | null;
          bookings: Booking[];
          reviews: ReviewRow[];
          totalEarned: number;
        }>('/api/worker/dashboard'),
        apiRequest<{ documents: DocumentRow[] }>('/api/documents'),
        apiRequest<{ rides: RideBooking[] }>('/api/rides').catch(() => ({ rides: [] })),
        apiRequest<{ deliveries: DeliveryJob[] }>('/api/deliveries').catch(() => ({ deliveries: [] })),
      ]);
      setProfile(dash.profile);
      setBookings(dash.bookings || []);
      setRides(ridesRes.rides || []);
      setDeliveries(delRes.deliveries || []);
      setReviews(dash.reviews || []);
      setTotalEarned(dash.totalEarned || 0);
      setDocuments(docsRes.documents || []);

      if (dash.profile) {
        const p = dash.profile;
        setFullName(p.full_name);
        setWorkerCategory(p.worker_category || 'Independent Professionals');
        setBio(p.bio || '');
        setSkillsCsv(parseList(p.skills_json).join(', '));
        setExperienceYears(p.experience_years || 0);
        setServiceArea(p.service_area || '');
        setRadiusKm(p.radius_km || 25);
        setHourlyRate(p.hourly_rate || 300);
        setDailyRate(p.daily_rate || 1200);
        setLanguagesCsv(parseList(p.languages_json).join(', '));
        setAvailableDatesCsv(parseList(p.available_dates_json).join(', '));
        setIsAvailable(Boolean(p.is_available));
        setStateName(p.state || '');
        setDistrictName(p.district || '');
        setVillageName(p.village || '');
        setPinCode(p.pin_code || '');
        setVehicleType(p.vehicle_type || '');
        setVehicleNumber(p.vehicle_number || '');
        setPayoutUpi(p.payout_upi || '');
        setEmergencyReady(Boolean(p.emergency_ready));
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to load worker dashboard.' });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (!user) {
    return (
      <div className="p-10 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
        <ShieldCheck className="w-10 h-10 text-blue-700 mx-auto" />
        <h2 className="font-display font-bold text-xl">Worker Partner Dashboard</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          Sign in with your Service Worker account to manage job requests, availability, KYC verification, and payouts.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-blue-800 text-white text-sm font-semibold"
        >
          Sign In / Register as Worker
        </button>
      </div>
    );
  }

  if (!isPartnerRole) {
    return (
      <div className="p-8 rounded-3xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200">
        Your current role is <strong>{user.role}</strong>. To access the Worker / Technician / Delivery Dashboard, submit a verified Role Switch Request from your Account tab.
      </div>
    );
  }

  const handleToggleAvailability = async () => {
    const next = !isAvailable;
    setIsAvailable(next);
    try {
      await apiRequest('/api/worker/profile', { method: 'PUT', body: { isAvailable: next } });
      setFeedback({ kind: 'info', text: `Availability updated to ${next ? 'Available for Bookings' : 'Offline'}.` });
      onRefreshCatalog();
    } catch (err) {
      setIsAvailable(!next);
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not update availability.' });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('profile');
    setFeedback(null);
    try {
      await apiRequest('/api/worker/profile', {
        method: 'PUT',
        body: {
          fullName,
          workerCategory,
          bio,
          skills: skillsCsv.split(',').map((s) => s.trim()).filter(Boolean),
          experienceYears: Number(experienceYears) || 0,
          serviceArea,
          radiusKm: Number(radiusKm) || 25,
          hourlyRate: Number(hourlyRate) || 300,
          dailyRate: Number(dailyRate) || 1200,
          languages: languagesCsv.split(',').map((s) => s.trim()).filter(Boolean),
          availableDates: availableDatesCsv.split(',').map((s) => s.trim()).filter(Boolean),
          isAvailable,
          state: stateName,
          district: districtName,
          village: villageName,
          pinCode,
          vehicleType: vehicleType.trim(),
          vehicleNumber: vehicleNumber.trim().toUpperCase(),
          payoutUpi: payoutUpi.trim(),
          emergencyReady,
        },
      });
      setFeedback({ kind: 'info', text: 'Worker profile, charges, and service area updated.' });
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadDocFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    try {
      const url = await uploadFileAsBase64(file, 'kyc');
      setDocFileUrl(url);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmitDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('doc');
    setFeedback(null);
    try {
      await apiRequest('/api/documents', {
        method: 'POST',
        body: { docType, docNumberMasked, fileUrl: docFileUrl },
      });
      setDocNumberMasked('');
      setDocFileUrl('');
      setFeedback({ kind: 'info', text: 'Document submitted for Admin KYC verification.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not submit document.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleBookingAction = async (bookingId: string, status: string, reason?: string) => {
    setBusyId(bookingId);
    setFeedback(null);
    try {
      await apiRequest(`/api/bookings/${bookingId}/status`, {
        method: 'PATCH',
        body: { status, reason },
      });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Status update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRideAction = async (
    rideId: string,
    status: 'Accepted' | 'Arriving' | 'In Progress' | 'Completed'
  ) => {
    const otp = (rideOtps[rideId] || '').trim();
    if (status === 'In Progress' && otp.length !== 4) {
      setFeedback({ kind: 'error', text: 'Enter the 4-digit Start Ride OTP from the passenger first.' });
      return;
    }
    setBusyId(rideId);
    setFeedback(null);
    try {
      await apiRequest(`/api/rides/${rideId}/status`, {
        method: 'PATCH',
        body: { status, ...(status === 'In Progress' ? { otp } : {}) },
      });
      setFeedback({ kind: 'info', text: `Ride status updated to ${status}.` });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Ride update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeliveryAction = async (
    deliveryId: string,
    status: 'Assigned' | 'Picked Up' | 'In Transit' | 'Delivered'
  ) => {
    const otp = (deliveryOtps[deliveryId] || '').trim();
    if (status === 'Delivered' && otp.length !== 4) {
      setFeedback({ kind: 'error', text: 'Ask the recipient for the 4-digit Delivery OTP first.' });
      return;
    }
    setBusyId(deliveryId);
    setFeedback(null);
    try {
      await apiRequest(`/api/deliveries/${deliveryId}/status`, {
        method: 'PATCH',
        body: { status, ...(status === 'Delivered' ? { otp } : {}) },
      });
      setFeedback({ kind: 'info', text: `Parcel delivery updated to ${status}.` });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Delivery update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteBookingId) return;
    const amt = Number(quoteAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setBusyId(quoteBookingId);
    setFeedback(null);
    try {
      await apiRequest(`/api/bookings/${quoteBookingId}/quote`, {
        method: 'POST',
        body: { quotedAmount: amt, quoteNotes: quoteNotes.trim() },
      });
      setFeedback({ kind: 'info', text: `Final quotation ₹${amt} sent to customer for approval.` });
      setQuoteBookingId(null);
      setQuoteAmount('');
      setQuoteNotes('');
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to send quotation.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenMedia = async (url: string, title: string, isVideo: boolean) => {
    setMediaLoading(true);
    setFeedback(null);
    try {
      if (mediaViewer?.objectUrl) URL.revokeObjectURL(mediaViewer.objectUrl);
      const { objectUrl, mimeType } = await fetchProtectedFileObjectUrl(url);
      setMediaViewer({ title, objectUrl, isVideo: isVideo || mimeType.startsWith('video/') });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load attachment.' });
    } finally {
      setMediaLoading(false);
    }
  };

  const handleConfirmPayment = async (paymentId: string) => {
    setBusyId(paymentId);
    setFeedback(null);
    try {
      await apiRequest(`/api/payments/${paymentId}/confirm`, { method: 'POST' });
      setFeedback({ kind: 'info', text: 'Payment receipt confirmed and digital invoice issued to customer.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Confirmation failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const districts = indiaLocations.find((s) => s.state === stateName)?.districts || [];

  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
    if (!nextState) {
      setDistrictName('');
      return;
    }
    const nextDistricts = indiaLocations.find((s) => s.state === nextState)?.districts || [];
    setDistrictName(nextDistricts[0]?.district || '');
  };

  return (
    <div className="space-y-6">
      {/* Header & KPIs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>KYC Status: {profile?.verification_status || 'pending'}</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
              {user.role === 'technician'
                ? 'Technician & Repair Desk'
                : user.role === 'delivery_partner'
                  ? 'Delivery Partner Desk'
                  : user.role === 'service_provider'
                    ? 'Service Provider Dashboard'
                    : 'Service Worker Dashboard'}
            </h1>
          </div>
          <button
            type="button"
            onClick={handleToggleAvailability}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
              isAvailable
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {isAvailable ? 'Status: Available for Work' : 'Status: Offline'}
          </button>
        </div>

        {profile && profile.verification_status !== 'verified' && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <strong>KYC Verification Required:</strong> Upload your ID / Skill Certificate below. Admin KYC verification is required before you can accept incoming customer jobs.
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Verified Earnings</div>
            <div className="font-display font-bold text-xl font-mono-num text-emerald-700 dark:text-emerald-400 mt-1 flex items-center">
              <IndianRupee className="w-4 h-4" />
              <span>{totalEarned}</span>
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Job Requests</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1">{bookings.length}</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Completed Jobs</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1">{profile?.completed_jobs || 0}</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Average Rating</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1 flex items-center gap-1">
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
              <span>{profile?.rating_avg || 0}</span>
              <span className="text-xs font-normal text-slate-500">({profile?.review_count || 0})</span>
            </div>
          </div>
        </div>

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
      </div>

      {/* Unified Earnings Ledger & UPI/Bank Payouts */}
      <PartnerPayoutSection user={user} />

      {/* Incoming Booking Requests */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <h2 className="font-display font-bold text-lg">Job Requests & Active Bookings</h2>
        {loading ? (
          <div className="text-xs text-slate-500 py-4">Loading job requests...</div>
        ) : bookings.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 space-y-1">
            <Clock className="w-7 h-7 mx-auto text-slate-300 dark:text-slate-700" />
            <p>No customer job requests assigned to your profile yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {bookings.map((b) => (
              <div
                key={b.id}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-num">
                      <span>{b.booking_code} · {b.status} · {b.scheduled_date} {b.scheduled_time}</span>
                      {b.urgency === 'emergency' && (
                        <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 font-bold uppercase">
                          URGENT SOS{b.eta_minutes ? ` (~${b.eta_minutes}m ETA)` : ''}
                        </span>
                      )}
                      {b.pickup_drop_required === 1 && (
                        <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 font-semibold">
                          Pickup &amp; Drop Requested
                        </span>
                      )}
                    </div>
                    <h3 className="font-display font-bold text-sm mt-0.5">{b.service_title}</h3>
                    {b.emergency_vehicle && (
                      <div className="text-xs font-semibold text-red-700 dark:text-red-300 mt-0.5">
                        Vehicle: {b.emergency_vehicle}
                        {b.emergency_issue ? ` · Issue: ${b.emergency_issue}` : ''}
                      </div>
                    )}
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{b.job_details}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Customer: <strong>{b.customer_name}</strong> ({b.customer_mobile}) · {b.service_address}, {b.district}
                    </p>
                    {b.quote_status && b.quote_status !== 'none' && (
                      <div className="mt-1.5 text-xs font-semibold text-blue-800 dark:text-blue-300">
                        Final Quote: ₹{b.quoted_amount} ({b.quote_status.replace('_', ' ')})
                        {b.quote_notes ? ` — ${b.quote_notes}` : ''}
                      </div>
                    )}
                    {(b.photos?.length > 0 || b.video_url) && (
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {b.photos?.map((photoUrl, idx) => (
                          <button
                            key={`${b.id}-ph-${idx}`}
                            type="button"
                            disabled={mediaLoading}
                            onClick={() => handleOpenMedia(photoUrl, `${b.booking_code} · Problem Photo #${idx + 1}`, false)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <ImageIcon className="w-3.5 h-3.5 text-blue-700" /> Problem Photo {idx + 1}
                          </button>
                        ))}
                        {b.video_url && (
                          <button
                            type="button"
                            disabled={mediaLoading}
                            onClick={() => handleOpenMedia(b.video_url!, `${b.booking_code} · Problem Video`, true)}
                            className="px-2.5 py-1 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Video className="w-3.5 h-3.5" /> Watch Problem Video
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="font-bold font-mono-num text-sm">₹{b.provider_earnings} payout</div>
                    <div className="text-[11px] text-slate-500 font-mono-num">Total: ₹{b.total_amount}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {b.status === 'Pending' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === b.id || (profile?.verification_status !== 'verified' && user.role !== 'admin')}
                        onClick={() => handleBookingAction(b.id, 'Accepted')}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Accept Job
                      </button>
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => handleBookingAction(b.id, 'Rejected', 'Unavailable on selected date')}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <XCircle className="w-4 h-4" /> Reject
                      </button>
                    </>
                  )}
                  {(b.status === 'Accepted' || b.status === 'Confirmed') && (
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => handleBookingAction(b.id, 'In Progress')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-4 h-4" /> Start Job
                    </button>
                  )}
                  {b.status === 'In Progress' && (
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => handleBookingAction(b.id, 'Completed')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Mark Completed
                    </button>
                  )}
                  {['Accepted', 'Confirmed', 'In Progress'].includes(b.status) && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuoteBookingId(b.id);
                        setQuoteAmount(String(b.quoted_amount || b.total_amount));
                        setQuoteNotes(b.quote_notes || '');
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-blue-300 dark:border-blue-800 text-blue-800 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-4 h-4" /> Send Final Quote
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setChatBooking(b)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-4 h-4 text-blue-700" /> Chat
                  </button>
                  {b.customer_mobile && !b.customer_mobile.includes('*') && (
                    <a
                      href={`tel:${b.customer_mobile}`}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-4 h-4" /> Call Customer
                    </a>
                  )}
                  {b.payment_id &&
                    b.payment_method === 'cash' &&
                    b.payment_status === 'cash_pending_confirmation' && (
                      <button
                        type="button"
                        disabled={busyId === b.payment_id}
                        onClick={() => handleConfirmPayment(b.payment_id!)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Banknote className="w-4 h-4" />
                        <span>Confirm Cash Received</span>
                      </button>
                    )}
                </div>

                {quoteBookingId === b.id && (
                  <form
                    onSubmit={handleSendQuote}
                    className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900 grid sm:grid-cols-4 gap-2 text-xs items-end"
                  >
                    <div>
                      <label className="block font-semibold mb-1">Final Amount (₹) *</label>
                      <input
                        type="number"
                        min={50}
                        required
                        value={quoteAmount}
                        onChange={(e) => setQuoteAmount(e.target.value)}
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold mb-1">Parts / Repair Inspection Note</label>
                      <input
                        type="text"
                        value={quoteNotes}
                        onChange={(e) => setQuoteNotes(e.target.value)}
                        placeholder="e.g. Display replacement + labor included"
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="submit"
                        disabled={busyId === b.id}
                        className="flex-1 min-h-[38px] px-3 rounded-lg bg-blue-700 text-white font-semibold"
                      >
                        Send
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuoteBookingId(null)}
                        className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Nearby Ride Requests & Driver Trips */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-bold text-lg flex items-center gap-2">
            <CarFront className="w-5 h-5 text-blue-600" />
            <span>Nearby Ride Requests &amp; Active Trips</span>
          </h2>
          <span className="text-xs font-semibold text-slate-500">{rides.length} rides</span>
        </div>

        {rides.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            No nearby Bike, Auto, Cab, or Pickup Tempo ride requests right now.
          </div>
        ) : (
          <div className="space-y-3">
            {rides.map((r) => (
              <div
                key={r.id}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-num">
                      <span>{r.ride_code}</span>
                      <span>·</span>
                      <span className="uppercase font-bold text-blue-700 dark:text-blue-400">
                        {r.vehicle_type.replace('_', ' ')}
                      </span>
                      <span>·</span>
                      <span>{r.distance_km} km</span>
                      <span>·</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">{r.status}</span>
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Navigation className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        <strong>Pickup:</strong> {r.pickup_address}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Navigation className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      <span>
                        <strong>Drop:</strong> {r.drop_address}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Passenger: <strong>{r.customer_name || 'Customer'}</strong> ({r.customer_mobile || r.contact_mobile}) ·{' '}
                      {r.payment_method.toUpperCase()}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-display font-extrabold text-base font-mono-num text-emerald-700 dark:text-emerald-400">
                      ₹{r.final_fare}
                    </div>
                    <div className="text-[11px] text-slate-500">Fare</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {r.status === 'Requested' && (
                    <button
                      type="button"
                      disabled={busyId === r.id || (profile?.verification_status !== 'verified' && user.role !== 'admin')}
                      onClick={() => handleRideAction(r.id, 'Accepted')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Accept Ride
                    </button>
                  )}

                  {r.status === 'Accepted' && r.driver_user_id === user.id && (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => handleRideAction(r.id, 'Arriving')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      Mark Arriving at Pickup
                    </button>
                  )}

                  {(r.status === 'Accepted' || r.status === 'Arriving') && r.driver_user_id === user.id && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="relative">
                        <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={rideOtps[r.id] || ''}
                          onChange={(e) =>
                            setRideOtps((prev) => ({
                              ...prev,
                              [r.id]: e.target.value.replace(/\D/g, '').slice(0, 4),
                            }))
                          }
                          placeholder="4-digit OTP"
                          className="w-28 min-h-[40px] pl-8 pr-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono-num"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => handleRideAction(r.id, 'In Progress')}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-4 h-4" /> Start Trip
                      </button>
                    </div>
                  )}

                  {r.status === 'In Progress' && r.driver_user_id === user.id && (
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => handleRideAction(r.id, 'Completed')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Complete Trip
                    </button>
                  )}

                  {r.customer_mobile && !r.customer_mobile.includes('*') && r.driver_user_id === user.id && (
                    <a
                      href={`tel:${r.customer_mobile}`}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-4 h-4" /> Call Passenger
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Nearby Parcel Delivery Jobs */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-bold text-lg flex items-center gap-2">
            <Package className="w-5 h-5 text-blue-600" />
            <span>Nearby Parcel Delivery Jobs</span>
          </h2>
          <span className="text-xs font-semibold text-slate-500">{deliveries.length} parcels</span>
        </div>

        {deliveries.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            No nearby parcel pickup &amp; drop requests right now.
          </div>
        ) : (
          <div className="space-y-3">
            {deliveries.map((d) => (
              <div
                key={d.id}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 font-mono-num">
                      {d.tracking_code} · {d.weight_kg} kg · {d.distance_km} km · <strong className="text-slate-800 dark:text-slate-200">{d.status}</strong>
                    </div>
                    <div className="font-display font-bold text-sm">{d.parcel_title}</div>
                    <div className="text-xs text-slate-600 dark:text-slate-300"><strong>From:</strong> {d.pickup_address}</div>
                    <div className="text-xs text-slate-600 dark:text-slate-300"><strong>To:</strong> {d.drop_address}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-display font-extrabold text-base font-mono-num text-emerald-700 dark:text-emerald-400">
                      ₹{d.fee}
                    </div>
                    <div className="text-[11px] text-slate-500">{d.payment_method.toUpperCase()}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {d.status === 'Requested' && (
                    <button
                      type="button"
                      disabled={busyId === d.id || (profile?.verification_status !== 'verified' && user.role !== 'admin')}
                      onClick={() => handleDeliveryAction(d.id, 'Assigned')}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Accept Parcel Job
                    </button>
                  )}
                  {d.status === 'Assigned' && d.partner_user_id === user.id && (
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => handleDeliveryAction(d.id, 'Picked Up')}
                      className="min-h-[40px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                    >
                      Mark Picked Up
                    </button>
                  )}
                  {d.status === 'Picked Up' && d.partner_user_id === user.id && (
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => handleDeliveryAction(d.id, 'In Transit')}
                      className="min-h-[40px] px-3.5 rounded-xl bg-blue-700 text-white text-xs font-semibold"
                    >
                      Mark In Transit
                    </button>
                  )}
                  {(d.status === 'Picked Up' || d.status === 'In Transit') && d.partner_user_id === user.id && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={deliveryOtps[d.id] || ''}
                        onChange={(e) =>
                          setDeliveryOtps((prev) => ({
                            ...prev,
                            [d.id]: e.target.value.replace(/\D/g, '').slice(0, 4),
                          }))
                        }
                        placeholder="Recipient OTP"
                        className="w-28 min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono-num"
                      />
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => handleDeliveryAction(d.id, 'Delivered')}
                        className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Complete Delivery
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Profile Editor & KYC Document Upload */}
      <div className="grid lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
        >
          <h2 className="font-display font-bold text-lg">Worker Profile, Skills & Rates</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Experience (Years)</label>
              <input
                type="number"
                min={0}
                max={60}
                value={experienceYears}
                onChange={(e) => setExperienceYears(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Worker Category *</label>
            <select
              value={workerCategory}
              onChange={(e) => setWorkerCategory(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {WORKER_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Skills (comma separated)</label>
            <input
              type="text"
              value={skillsCsv}
              onChange={(e) => setSkillsCsv(e.target.value)}
              placeholder="Electricians, Plumbing repair, AC repair"
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Bio & Work Summary</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Hourly Rate (₹)</label>
              <input
                type="number"
                min={50}
                value={hourlyRate}
                onChange={(e) => setHourlyRate(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Daily Rate (₹)</label>
              <input
                type="number"
                min={100}
                value={dailyRate}
                onChange={(e) => setDailyRate(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Radius (km)</label>
              <input
                type="number"
                min={5}
                max={250}
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Languages Spoken</label>
              <input
                type="text"
                value={languagesCsv}
                onChange={(e) => setLanguagesCsv(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Service Area Label</label>
              <input
                type="text"
                value={serviceArea}
                onChange={(e) => setServiceArea(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <select
              value={stateName}
              onChange={(e) => handleStateChange(e.target.value)}
              className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">State</option>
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
              <option value="">District</option>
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
              placeholder="Village / Town"
              className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <input
              type="text"
              value={pinCode}
              onChange={(e) => setPinCode(e.target.value)}
              placeholder="PIN Code"
              className="min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Available Dates (YYYY-MM-DD, comma separated)</label>
            <input
              type="text"
              value={availableDatesCsv}
              onChange={(e) => setAvailableDatesCsv(e.target.value)}
              placeholder="2026-12-01, 2026-12-02"
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
            />
          </div>

          <div className="grid sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block text-xs font-semibold mb-1">Payout UPI ID</label>
              <input
                type="text"
                value={payoutUpi}
                onChange={(e) => setPayoutUpi(e.target.value)}
                placeholder="name@okaxis"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Vehicle Type (if any)</label>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">None / On Foot</option>
                <option value="Bike">Bike</option>
                <option value="Auto">Auto</option>
                <option value="Cab">Cab / Car</option>
                <option value="Pickup Van">Utility / Pickup Van</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Vehicle Registration No.</label>
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                placeholder="e.g. MH12AB1234"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num uppercase"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={emergencyReady}
              onChange={(e) => setEmergencyReady(e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Available for 24x7 Emergency Mechanic SOS Breakdown Dispatch</span>
          </label>

          <button
            type="submit"
            disabled={busyId === 'profile'}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold inline-flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            <span>{busyId === 'profile' ? 'Saving...' : 'Save Worker Profile'}</span>
          </button>
        </form>

        <div className="lg:col-span-5 space-y-6">
          <form
            onSubmit={handleSubmitDoc}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-emerald-600" />
              <h2 className="font-display font-bold text-lg">Identity & Skill Verification</h2>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Document Type</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="aadhaar_masked">Masked Aadhaar Card</option>
                <option value="pan">PAN Card</option>
                <option value="driving_license">Driving License</option>
                <option value="skill_certificate">ITI / Skill Certificate</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Document Number (Masked) *</label>
              <input
                type="text"
                required
                value={docNumberMasked}
                onChange={(e) => setDocNumberMasked(e.target.value)}
                placeholder="e.g. XXXX-XXXX-4821"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
            <div className="flex items-center gap-3">
              <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{uploadingDoc ? 'Uploading...' : docFileUrl ? 'File Attached' : 'Upload ID Photo / PDF'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleUploadDocFile}
                  className="hidden"
                />
              </label>
              <button
                type="submit"
                disabled={!docFileUrl || busyId === 'doc'}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Submit for Review
              </button>
            </div>

            {documents.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                {documents.map((d) => (
                  <div key={d.id} className="flex items-center justify-between">
                    <span className="font-mono-num">
                      {d.doc_type} ({d.doc_number_masked})
                    </span>
                    <span className="font-semibold capitalize">{d.status}</span>
                  </div>
                ))}
              </div>
            )}
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="font-display font-bold text-base">Recent Customer Reviews</h2>
            {reviews.length === 0 ? (
              <p className="text-xs text-slate-500">Customer ratings will appear after completed bookings.</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {reviews.map((r) => (
                  <div key={r.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
                    <div className="flex justify-between font-semibold">
                      <span>{r.reviewer_name}</span>
                      <span className="text-amber-600 font-mono-num">{r.rating}★</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 mt-1">{r.comment}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <BookingChatModal
        open={Boolean(chatBooking)}
        booking={chatBooking}
        currentUserId={user.id}
        onClose={() => setChatBooking(null)}
      />

      {mediaViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="text-xs font-bold truncate pr-3">{mediaViewer.title}</div>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(mediaViewer.objectUrl);
                  setMediaViewer(null);
                }}
                aria-label="Close attachment"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex items-center justify-center min-h-[260px]">
              {mediaViewer.isVideo ? (
                <video src={mediaViewer.objectUrl} controls className="max-w-full max-h-[65vh] rounded-lg" />
              ) : (
                <img src={mediaViewer.objectUrl} alt={mediaViewer.title} className="max-w-full max-h-[65vh] rounded-lg object-contain" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
