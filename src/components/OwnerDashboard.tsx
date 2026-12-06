import React, { useCallback, useEffect, useState } from 'react';
import {
  Tractor,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  Play,
  Banknote,
  Upload,
  IndianRupee,
  ShieldCheck,
  FileCheck2,
} from 'lucide-react';
import { apiRequest, uploadFileAsBase64 } from '../lib/api';
import { Booking, IndiaStateNode, User } from '../types';
import { PartnerPayoutSection } from './PartnerPayoutSection';

interface OwnerMachineRow {
  id: string;
  machine_type: string;
  machine_name: string;
  description: string;
  photos_json: string;
  video_url: string;
  state: string;
  district: string;
  village: string;
  pin_code: string;
  hourly_rate: number;
  daily_rate: number;
  per_acre_rate: number;
  operator_included: number;
  operator_name: string;
  delivery_charge: number;
  booking_status: 'available' | 'booked' | 'maintenance';
  approval_status: 'pending' | 'approved' | 'rejected';
  rating_avg: number;
  review_count: number;
}

interface OwnerDashboardProps {
  user: User | null;
  indiaLocations: IndiaStateNode[];
  onRequireAuth: () => void;
  onRefreshCatalog: () => void;
}

const MACHINE_TYPES = [
  'Tractor',
  'JCB',
  'Combine Harvester',
  'Rotavator',
  'Thresher',
  'Excavator',
  'Crane',
  'Trolley',
  'Seed Drilling Machine',
  'Spraying Machine',
  'Agricultural Equipment',
  'Construction Equipment',
];

export function OwnerDashboard({
  user,
  indiaLocations,
  onRequireAuth,
  onRefreshCatalog,
}: OwnerDashboardProps) {
  const [ownerInfo, setOwnerInfo] = useState<{
    business_name: string;
    owner_name?: string;
    payout_upi?: string;
    verification_status: string;
    completed_bookings: number;
  } | null>(null);
  const [ownerBusinessName, setOwnerBusinessName] = useState('');
  const [ownerPayoutUpi, setOwnerPayoutUpi] = useState('');
  const [machines, setMachines] = useState<OwnerMachineRow[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [totalEarned, setTotalEarned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Add Machine Form
  const [showAddForm, setShowAddForm] = useState(false);
  const [machineType, setMachineType] = useState('Tractor');
  const [machineName, setMachineName] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [hourlyRate, setHourlyRate] = useState(900);
  const [dailyRate, setDailyRate] = useState(6500);
  const [perAcreRate, setPerAcreRate] = useState(1400);
  const [operatorIncluded, setOperatorIncluded] = useState(true);
  const [operatorName, setOperatorName] = useState('');
  const [deliveryCharge, setDeliveryCharge] = useState(400);
  const [stateName, setStateName] = useState(user?.state || 'Maharashtra');
  const [districtName, setDistrictName] = useState(user?.district || 'Pune');
  const [villageName, setVillageName] = useState(user?.village || '');
  const [pinCode, setPinCode] = useState(user?.pin_code || '');
  const [availabilityCsv, setAvailabilityCsv] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // RC / KYC Document upload
  const [docNumberMasked, setDocNumberMasked] = useState('');
  const [docFileUrl, setDocFileUrl] = useState('');

  const loadDashboard = useCallback(async () => {
    if (!user || (user.role !== 'machine_owner' && user.role !== 'admin')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        owner: {
          business_name: string;
          owner_name?: string;
          payout_upi?: string;
          verification_status: string;
          completed_bookings: number;
        } | null;
        machines: OwnerMachineRow[];
        bookings: Booking[];
        totalEarned: number;
      }>('/api/owner/dashboard');
      setOwnerInfo(res.owner);
      if (res.owner) {
        setOwnerBusinessName(res.owner.business_name || '');
        setOwnerPayoutUpi(res.owner.payout_upi || '');
      }
      setMachines(res.machines || []);
      setBookings(res.bookings || []);
      setTotalEarned(res.totalEarned || 0);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to load owner dashboard.' });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const districts = indiaLocations.find((s) => s.state === stateName)?.districts || [];

  useEffect(() => {
    if (districts.length > 0 && !districts.some((d) => d.district === districtName)) {
      setDistrictName(districts[0].district);
    }
  }, [districts, districtName]);

  if (!user) {
    return (
      <div className="p-10 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
        <Tractor className="w-10 h-10 text-emerald-600 mx-auto" />
        <h2 className="font-display font-bold text-xl">Machine Owner Partner Dashboard</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          Sign in with your Machine Owner account to list Tractors, JCBs, Combine Harvesters, Cranes, manage bookings, and track earnings.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold"
        >
          Sign In / Register as Machine Owner
        </button>
      </div>
    );
  }

  if (user.role !== 'machine_owner' && user.role !== 'admin') {
    return (
      <div className="p-8 rounded-3xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200">
        Your current role is <strong>{user.role}</strong>. Submit a verified Role Switch Request in your Account tab to become a Machine Owner.
      </div>
    );
  }

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadFileAsBase64(file, 'machine');
      setPhotos((prev) => [...prev.slice(0, 4), url]);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Photo upload failed.' });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAddMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('add');
    setFeedback(null);
    try {
      await apiRequest('/api/owner/machines', {
        method: 'POST',
        body: {
          machineType,
          machineName,
          description,
          photos,
          videoUrl,
          state: stateName,
          district: districtName,
          village: villageName,
          pinCode,
          hourlyRate: Number(hourlyRate),
          dailyRate: Number(dailyRate),
          perAcreRate: Number(perAcreRate) || 0,
          operatorIncluded,
          operatorName,
          deliveryCharge: Number(deliveryCharge) || 0,
          availabilityDates: availabilityCsv.split(',').map((s) => s.trim()).filter(Boolean),
        },
      });
      setMachineName('');
      setDescription('');
      setPhotos([]);
      setShowAddForm(false);
      setFeedback({ kind: 'info', text: 'Machine listed and submitted for Admin approval.' });
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to list machine.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusToggle = async (m: OwnerMachineRow, nextStatus: 'available' | 'booked' | 'maintenance') => {
    setBusyId(m.id);
    try {
      await apiRequest(`/api/owner/machines/${m.id}`, {
        method: 'PUT',
        body: { bookingStatus: nextStatus },
      });
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteMachine = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/api/owner/machines/${id}`, { method: 'DELETE' });
      await loadDashboard();
      onRefreshCatalog();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleBookingAction = async (bookingId: string, status: string, reason?: string) => {
    setBusyId(bookingId);
    try {
      await apiRequest(`/api/bookings/${bookingId}/status`, { method: 'PATCH', body: { status, reason } });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPayment = async (paymentId: string) => {
    setBusyId(paymentId);
    try {
      await apiRequest(`/api/payments/${paymentId}/confirm`, { method: 'POST' });
      setFeedback({ kind: 'info', text: 'Payment receipt confirmed and digital invoice issued.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Confirmation failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitRcDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('rc');
    try {
      await apiRequest('/api/documents', {
        method: 'POST',
        body: { docType: 'rc_book', docNumberMasked, fileUrl: docFileUrl },
      });
      setDocNumberMasked('');
      setDocFileUrl('');
      setFeedback({ kind: 'info', text: 'RC Book submitted for Admin verification.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Submission failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveOwnerProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('owner-profile');
    setFeedback(null);
    try {
      await apiRequest('/api/owner/profile', {
        method: 'PUT',
        body: {
          businessName: ownerBusinessName.trim(),
          payoutUpi: ownerPayoutUpi.trim(),
        },
      });
      setFeedback({ kind: 'info', text: 'Business name and payout UPI updated.' });
      await loadDashboard();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to save owner profile.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
    const nextDistricts = indiaLocations.find((s) => s.state === nextState)?.districts || [];
    setDistrictName(nextDistricts[0]?.district || '');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>{ownerInfo?.business_name || 'Machinery Fleet'} · {ownerInfo?.verification_status || 'pending'}</span>
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
              Machine Owner Dashboard
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm(!showAddForm)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>{showAddForm ? 'Close Form' : 'Add Machine Listing'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Total Earnings</div>
            <div className="font-display font-bold text-xl font-mono-num text-emerald-700 dark:text-emerald-400 mt-1 flex items-center">
              <IndianRupee className="w-4 h-4" />
              <span>{totalEarned}</span>
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Listed Machines</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1">{machines.length}</div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">Booking Requests</div>
            <div className="font-display font-bold text-xl font-mono-num mt-1">{bookings.length}</div>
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

        <form onSubmit={handleSaveOwnerProfile} className="grid sm:grid-cols-3 gap-2.5 pt-1 items-end text-xs">
          <div>
            <label className="block font-semibold mb-1">Fleet / Business Name</label>
            <input
              type="text"
              value={ownerBusinessName}
              onChange={(e) => setOwnerBusinessName(e.target.value)}
              placeholder="e.g. Patel Agro Machinery"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Payout UPI ID</label>
            <input
              type="text"
              value={ownerPayoutUpi}
              onChange={(e) => setOwnerPayoutUpi(e.target.value)}
              placeholder="e.g. patelfleet@okaxis"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
            />
          </div>
          <button
            type="submit"
            disabled={busyId === 'owner-profile'}
            className="min-h-[40px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold"
          >
            {busyId === 'owner-profile' ? 'Saving...' : 'Save Fleet UPI'}
          </button>
        </form>
      </div>

      <PartnerPayoutSection user={user} />

      {showAddForm && (
        <form
          onSubmit={handleAddMachine}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
        >
          <h2 className="font-display font-bold text-lg">Add Heavy / Agricultural Machine</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Machine Category *</label>
              <select
                value={machineType}
                onChange={(e) => setMachineType(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {MACHINE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Machine Name & Model *</label>
              <input
                type="text"
                required
                value={machineName}
                onChange={(e) => setMachineName(e.target.value)}
                placeholder="e.g. Mahindra Arjun 605 DI Tractor + Rotavator"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Description & Attachments</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Engine HP, bucket size, suitable crops or construction jobs..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Hourly Rate (₹) *</label>
              <input
                type="number"
                required
                min={100}
                value={hourlyRate}
                onChange={(e) => setHourlyRate(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Daily Rate (₹) *</label>
              <input
                type="number"
                required
                min={500}
                value={dailyRate}
                onChange={(e) => setDailyRate(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Per-Acre Rate (₹)</label>
              <input
                type="number"
                min={0}
                value={perAcreRate}
                onChange={(e) => setPerAcreRate(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Delivery Charge (₹)</label>
              <input
                type="number"
                min={0}
                value={deliveryCharge}
                onChange={(e) => setDeliveryCharge(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 items-end">
            <label className="flex items-center gap-2 text-xs font-semibold min-h-[42px]">
              <input
                type="checkbox"
                checked={operatorIncluded}
                onChange={(e) => setOperatorIncluded(e.target.checked)}
                className="w-4 h-4"
              />
              <span>Trained Operator Included</span>
            </label>
            <input
              type="text"
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              placeholder="Operator name (optional)"
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <input
              type="text"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="Demo video URL (optional)"
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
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

          <div className="flex flex-wrap items-center gap-3">
            <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{uploadingPhoto ? 'Uploading...' : 'Upload Machine Photo'}</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePhotoUpload} className="hidden" />
            </label>
            {photos.map((p, idx) => (
              <img key={idx} src={p} alt="Machine preview" className="w-11 h-11 rounded-lg object-cover border" />
            ))}
            <input
              type="text"
              value={availabilityCsv}
              onChange={(e) => setAvailabilityCsv(e.target.value)}
              placeholder="Available dates (YYYY-MM-DD, ...)"
              className="flex-1 min-w-[200px] min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
            />
          </div>

          <button
            type="submit"
            disabled={busyId === 'add'}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            {busyId === 'add' ? 'Submitting...' : 'Submit Machine Listing'}
          </button>
        </form>
      )}

      {/* My Machines */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <h2 className="font-display font-bold text-lg">My Listed Machinery</h2>
        {loading ? (
          <div className="text-xs text-slate-500">Loading fleet...</div>
        ) : machines.length === 0 ? (
          <p className="text-xs text-slate-500">No machines listed yet. Click "Add Machine Listing" above to publish your first machine.</p>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {machines.map((m) => (
              <div key={m.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {m.machine_type} · Approval: {m.approval_status}
                    </div>
                    <h3 className="font-display font-bold text-sm mt-0.5">{m.machine_name}</h3>
                    <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                      ₹{m.hourly_rate}/hr · ₹{m.daily_rate}/day{m.per_acre_rate > 0 ? ` · ₹${m.per_acre_rate}/acre` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => handleDeleteMachine(m.id)}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    aria-label="Delete machine"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={m.booking_status}
                    onChange={(e) => handleStatusToggle(m, e.target.value as 'available' | 'booked' | 'maintenance')}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                  >
                    <option value="available">Available</option>
                    <option value="booked">Booked</option>
                    <option value="maintenance">Maintenance</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Machine Booking Requests */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <h2 className="font-display font-bold text-lg">Incoming Machinery Bookings</h2>
        {bookings.length === 0 ? (
          <p className="text-xs text-slate-500">No bookings for your machinery yet.</p>
        ) : (
          <div className="space-y-3">
            {bookings.map((b) => (
              <div key={b.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono-num text-slate-500">
                      {b.booking_code} · {b.status} · {b.scheduled_date} {b.scheduled_time}
                    </div>
                    <h3 className="font-display font-bold text-sm">{b.service_title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{b.job_details}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Customer: <strong>{b.customer_name}</strong> ({b.customer_mobile}) · {b.service_address}
                    </p>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="text-sm font-bold">₹{b.provider_earnings} payout</div>
                    <div className="text-[11px] text-slate-500">Total ₹{b.total_amount}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {b.status === 'Pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleBookingAction(b.id, 'Accepted')}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBookingAction(b.id, 'Rejected', 'Machine scheduled elsewhere')}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-red-300 text-red-700 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <XCircle className="w-4 h-4" /> Reject
                      </button>
                    </>
                  )}
                  {(b.status === 'Accepted' || b.status === 'Confirmed') && (
                    <button
                      type="button"
                      onClick={() => handleBookingAction(b.id, 'In Progress')}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Play className="w-4 h-4" /> Dispatch / Start
                    </button>
                  )}
                  {b.status === 'In Progress' && (
                    <button
                      type="button"
                      onClick={() => handleBookingAction(b.id, 'Completed')}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Mark Completed
                    </button>
                  )}
                  {b.payment_id &&
                    b.payment_method === 'cash' &&
                    b.payment_status === 'cash_pending_confirmation' && (
                      <button
                        type="button"
                        onClick={() => handleConfirmPayment(b.payment_id!)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Banknote className="w-4 h-4" /> Confirm Cash Receipt
                      </button>
                    )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* RC Book / Fleet Verification */}
      <form
        onSubmit={handleSubmitRcDoc}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-end gap-3"
      >
        <div className="flex-1 min-w-[200px]">
          <div className="flex items-center gap-1.5 text-sm font-bold mb-1">
            <FileCheck2 className="w-4 h-4 text-emerald-600" />
            <span>Submit Vehicle RC Book / Owner KYC</span>
          </div>
          <input
            type="text"
            required
            value={docNumberMasked}
            onChange={(e) => setDocNumberMasked(e.target.value)}
            placeholder="RC / Registration Number (e.g. MH12-XX-4821)"
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
          />
        </div>
        <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
          <Upload className="w-4 h-4" />
          <span>{docFileUrl ? 'RC File Ready' : 'Upload RC Photo/PDF'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const url = await uploadFileAsBase64(file, 'kyc');
                setDocFileUrl(url);
              } catch (err) {
                setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'RC upload failed.' });
              }
            }}
            className="hidden"
          />
        </label>
        <button
          type="submit"
          disabled={!docFileUrl || busyId === 'rc'}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold"
        >
          Submit RC for Verification
        </button>
      </form>
    </div>
  );
}
