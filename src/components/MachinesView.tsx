import React, { useState } from 'react';
import {
  Search,
  MapPin,
  Heart,
  ShieldCheck,
  Star,
  UserCheck,
  Truck,
  X,
  Calendar,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { IndiaStateNode, MachineListing } from '../types';
import { t } from '../i18n/translations';

const MACHINE_TYPES = [
  'Tractor',
  'JCB',
  'Combine Harvester',
  'Rotavator',
  'Thresher',
  'Excavator',
  'Crane',
  'Trolley',
  'Agricultural Equipment',
  'Construction Equipment',
];

interface MachinesViewProps {
  lang: string;
  machines: MachineListing[];
  savedMachineIds: string[];
  indiaLocations: IndiaStateNode[];
  initialSearch?: string;
  onBookMachine: (m: MachineListing) => void;
  onToggleSave: (kind: 'worker' | 'machine' | 'service', id: string) => void;
}

export function MachinesView({
  lang,
  machines,
  savedMachineIds,
  indiaLocations,
  initialSearch = '',
  onBookMachine,
  onToggleSave,
}: MachinesViewProps) {
  const [query, setQuery] = useState(initialSearch);
  const [typeFilter, setTypeFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [operatorOnly, setOperatorOnly] = useState(false);
  const [selectedMachine, setSelectedMachine] = useState<MachineListing | null>(null);
  const [machineReviews, setMachineReviews] = useState<Array<{ id: string; rating: number; comment: string; reviewer_name: string }>>([]);

  const filtered = machines.filter((m) => {
    if (query.trim()) {
      const hay = `${m.machineName} ${m.machineType} ${m.description} ${m.businessName} ${m.village} ${m.district}`.toLowerCase();
      if (!hay.includes(query.trim().toLowerCase())) return false;
    }
    if (typeFilter && m.machineType.toLowerCase() !== typeFilter.toLowerCase()) return false;
    if (stateFilter && m.state !== stateFilter) return false;
    if (operatorOnly && !m.operatorIncluded) return false;
    return true;
  });

  const openDetails = async (m: MachineListing) => {
    setSelectedMachine(m);
    try {
      const res = await apiRequest<{ reviews: Array<{ id: string; rating: number; comment: string; reviewer_name: string }> }>(
        `/api/reviews/target/machine/${m.id}`
      );
      setMachineReviews(res.reviews || []);
    } catch {
      setMachineReviews([]);
    }
  };

  const isHi = lang === 'hi';

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {isHi ? 'ट्रैक्टर और मशीन किराया' : 'Machinery Booking Marketplace'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {isHi
              ? 'ट्रैक्टर, JCB, हार्वेस्टर, रोटावेटर और थ्रेशर पास के मालिकों से सीधे बुक करें'
              : 'Tractors, JCBs, Combine Harvesters, Rotavators, Threshers, Excavators & Cranes'}
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isHi ? 'ट्रैक्टर, JCB, हार्वेस्टर खोजें...' : 'Search Tractor, JCB, Harvester...'}
              className="w-full min-h-[46px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">{isHi ? 'सभी प्रकार की मशीनें' : 'All Machine Types'}</option>
            {MACHINE_TYPES.map((mt) => (
              <option key={mt} value={mt}>
                {mt}
              </option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">{t('allIndia', lang)}</option>
            {indiaLocations.map((s) => (
              <option key={s.state} value={s.state}>
                {s.state}
              </option>
            ))}
          </select>

          <label className="min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={operatorOnly}
              onChange={(e) => setOperatorOnly(e.target.checked)}
              className="rounded text-emerald-600"
            />
            <span>{t('operatorIncluded', lang)}</span>
          </label>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 sm:p-10 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {isHi ? 'इस खोज से कोई मशीन नहीं मिली।' : 'No machines matched your filters.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setTypeFilter('');
              setStateFilter('');
              setOperatorOnly(false);
            }}
            className="bir-press min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
          >
            {isHi ? 'सभी मशीनें दिखाएँ' : 'Show All Machines'}
          </button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((m) => {
            const isSaved = savedMachineIds.includes(m.id);
            return (
              <div
                key={m.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
              >
                <div className="h-44 relative bg-slate-100 dark:bg-slate-800">
                  <img
                    src={m.photos[0]}
                    alt={m.machineName}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => onToggleSave('machine', m.id)}
                    className="absolute top-3 right-3 w-9 h-9 rounded-xl bg-white/90 dark:bg-slate-900/90 flex items-center justify-center shadow"
                    aria-label="Save machine"
                  >
                    <Heart className={`w-4 h-4 ${isSaved ? 'fill-red-500 text-red-500' : 'text-slate-600 dark:text-slate-300'}`} />
                  </button>
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                      <span>{m.machineType}</span>
                      <span aria-hidden="true">·</span>
                      <span>{m.bookingStatus === 'available' ? 'Ready to Book' : m.bookingStatus}</span>
                      {m.reviewCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-600 font-mono-num">
                            <Star className="w-3.5 h-3.5 fill-amber-500" /> {m.ratingAvg}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">{m.machineName}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{m.description}</p>

                    <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1 pt-1">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{m.businessName} ({m.ownerName})</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-blue-600" />
                        <span>
                          {m.village}, {m.district}, {m.state}
                          {m.distanceKm !== null ? ` · ${m.distanceKm} km` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5" />
                          {m.operatorIncluded ? `Operator: ${m.operatorName || 'Included'}` : 'Operator not included'}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Truck className="w-3.5 h-3.5" /> Delivery: ₹{m.deliveryCharge}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    <div className="grid grid-cols-3 gap-2 text-center p-2 rounded-xl bg-slate-50 dark:bg-slate-950">
                      <div>
                        <div className="text-[11px] text-slate-500">Hourly</div>
                        <div className="text-xs font-bold font-mono-num">₹{m.hourlyRate}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Daily</div>
                        <div className="text-xs font-bold font-mono-num">₹{m.dailyRate}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Per Acre</div>
                        <div className="text-xs font-bold font-mono-num">{m.perAcreRate > 0 ? `₹${m.perAcreRate}` : '—'}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openDetails(m)}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        Details & Calendar
                      </button>
                      <button
                        type="button"
                        onClick={() => onBookMachine(m)}
                        className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        {t('bookNow', lang)}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Machine Detail Modal */}
      {selectedMachine && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{selectedMachine.machineType}</div>
                <h2 className="font-display font-bold text-lg">{selectedMachine.machineName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMachine(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <img
              src={selectedMachine.photos[0]}
              alt={selectedMachine.machineName}
              referrerPolicy="no-referrer"
              className="w-full h-48 object-cover rounded-2xl"
            />

            <p className="text-sm text-slate-600 dark:text-slate-300">{selectedMachine.description}</p>

            {selectedMachine.videoUrl && (
              <a
                href={selectedMachine.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                Watch Machine Demonstration Video
              </a>
            )}

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div><strong>Owner:</strong> {selectedMachine.businessName} ({selectedMachine.ownerName})</div>
              <div><strong>Location:</strong> {selectedMachine.village}, {selectedMachine.district}, {selectedMachine.state} ({selectedMachine.pinCode})</div>
              <div><strong>Operator:</strong> {selectedMachine.operatorIncluded ? `Included (${selectedMachine.operatorName || 'Certified Operator'})` : 'Not Included'}</div>
              <div><strong>Delivery Charge:</strong> ₹{selectedMachine.deliveryCharge}</div>
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-700" />
                <span>
                  <strong>Available Dates:</strong>{' '}
                  {selectedMachine.availabilityDates.length > 0
                    ? selectedMachine.availabilityDates.join(', ')
                    : 'Open for daily & advance bookings'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-display font-bold text-sm">Customer Reviews ({machineReviews.length})</h3>
              {machineReviews.length === 0 ? (
                <p className="text-xs text-slate-500">No reviews yet for this machine.</p>
              ) : (
                machineReviews.map((rev) => (
                  <div key={rev.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>{rev.reviewer_name}</span>
                      <span className="text-amber-600">{rev.rating} ★</span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-300">{rev.comment}</p>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const mach = selectedMachine;
                setSelectedMachine(null);
                onBookMachine(mach);
              }}
              className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm"
            >
              Book This Machine
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
