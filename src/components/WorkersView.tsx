import React, { useState } from 'react';
import {
  Search,
  ShieldCheck,
  Star,
  MapPin,
  Heart,
  Scale,
  X,
  CheckCircle2,
  Languages,
  Briefcase,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { IndiaStateNode, LocationSelection, WorkerListing } from '../types';
import { t } from '../i18n/translations';

interface WorkersViewProps {
  lang: string;
  workers: WorkerListing[];
  savedWorkerIds: string[];
  indiaLocations: IndiaStateNode[];
  location: LocationSelection;
  initialSearch?: string;
  onBookWorker: (w: WorkerListing) => void;
  onToggleSave: (kind: 'worker' | 'machine' | 'service', id: string) => void;
}

export function WorkersView({
  lang,
  workers,
  savedWorkerIds,
  indiaLocations,
  initialSearch = '',
  onBookWorker,
  onToggleSave,
}: WorkersViewProps) {
  const [query, setQuery] = useState(initialSearch);
  const [skillFilter, setSkillFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [sortBy, setSortBy] = useState<'nearest' | 'price_low' | 'rating'>('nearest');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [selectedWorker, setSelectedWorker] = useState<WorkerListing | null>(null);
  const [workerReviews, setWorkerReviews] = useState<Array<{ id: string; rating: number; comment: string; reviewer_name: string; created_at: string }>>([]);

  const allSkills = Array.from(new Set(workers.flatMap((w) => w.skills))).sort();

  const filtered = workers
    .filter((w) => {
      if (query.trim()) {
        const hay = `${w.fullName} ${w.bio} ${w.skills.join(' ')} ${w.village} ${w.district} ${w.state}`.toLowerCase();
        if (!hay.includes(query.trim().toLowerCase())) return false;
      }
      if (skillFilter && !w.skills.includes(skillFilter)) return false;
      if (stateFilter && w.state !== stateFilter) return false;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'price_low') return a.dailyRate - b.dailyRate;
      if (sortBy === 'rating') return b.ratingAvg - a.ratingAvg || b.completedJobs - a.completedJobs;
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      return 0;
    });

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : [...prev.slice(1), id]
    );
  };

  const openProfile = async (w: WorkerListing) => {
    setSelectedWorker(w);
    try {
      const res = await apiRequest<{ reviews: Array<{ id: string; rating: number; comment: string; reviewer_name: string; created_at: string }> }>(
        `/api/reviews/target/worker/${w.id}`
      );
      setWorkerReviews(res.reviews || []);
    } catch {
      setWorkerReviews([]);
    }
  };

  const isHi = lang === 'hi';
  const compareList = workers.filter((w) => compareIds.includes(w.id));

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {isHi ? 'सत्यापित कामगार व कारीगर' : 'Verified Service Workers'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {isHi
                ? 'नाम, काम या राज्य से खोजें और 1 टैप में बुक करें।'
                : 'Search by skill, state, or price and book in 1 tap.'}
            </p>
          </div>
          {compareIds.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCompare(true)}
              className="bir-press min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2"
            >
              <Scale className="w-4 h-4" />
              <span>{t('compareTitle', lang)} ({compareIds.length})</span>
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isHi ? 'नाम, काम, गाँव खोजें...' : 'Search name, skill, village...'}
              className="w-full min-h-[46px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <select
            value={skillFilter}
            onChange={(e) => setSkillFilter(e.target.value)}
            className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">{isHi ? 'सभी काम / कौशल' : 'All Skills'}</option>
            {allSkills.map((sk) => (
              <option key={sk} value={sk}>
                {sk}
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

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'nearest' | 'price_low' | 'rating')}
            className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="nearest">{isHi ? 'पास वाले पहले' : 'Sort: Nearest First'}</option>
            <option value="price_low">{isHi ? 'कम रेट पहले' : 'Sort: Lowest Rate'}</option>
            <option value="rating">{isHi ? 'सबसे अच्छी रेटिंग' : 'Sort: Highest Rating'}</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 sm:p-10 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {isHi ? 'कोई कामगार नहीं मिला। फ़िल्टर हटाकर फिर देखें।' : 'No workers matched your filters.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSkillFilter('');
              setStateFilter('');
            }}
            className="bir-press min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
          >
            {isHi ? 'सभी कामगार दिखाएँ' : 'Show All Workers'}
          </button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((w) => {
            const isSaved = savedWorkerIds.includes(w.id);
            const isCompared = compareIds.includes(w.id);
            return (
              <div
                key={w.id}
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={w.avatarUrl}
                        alt={w.fullName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-14 h-14 rounded-2xl object-cover shrink-0"
                      />
                      <div>
                        <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">{w.fullName}</h3>
                        <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{w.verificationStatus === 'verified' ? 'Verified Worker' : 'KYC Pending'}</span>
                          <span aria-hidden="true">·</span>
                          <span className={w.isAvailable ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}>
                            {w.isAvailable ? 'Available' : 'Busy'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleSave('worker', w.id)}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                      aria-label="Save worker"
                    >
                      <Heart className={`w-4 h-4 ${isSaved ? 'fill-red-500 text-red-500' : 'text-slate-400'}`} />
                    </button>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{w.bio || 'Skilled professional available for local service requests.'}</p>

                  <div className="text-xs font-medium text-blue-800 dark:text-blue-400">
                    {w.skills.join(' · ')}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> {w.village}, {w.district}, {w.state}
                    </span>
                    {w.distanceKm !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{w.distanceKm} km away</span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1 font-mono-num">
                      <Briefcase className="w-3.5 h-3.5 text-slate-400" /> {w.experienceYears} yrs · {w.completedJobs} jobs
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono-num">
                      <Languages className="w-3.5 h-3.5 text-slate-400" /> {w.languages.join(', ')}
                    </span>
                    {w.reviewCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-600 font-semibold font-mono-num">
                        <Star className="w-3.5 h-3.5 fill-amber-500" /> {w.ratingAvg} ({w.reviewCount})
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-base font-bold font-mono-num text-slate-900 dark:text-white">₹{w.hourlyRate}</span>
                      <span className="text-xs text-slate-500">/hr</span>
                      <span className="mx-1.5 text-slate-300">|</span>
                      <span className="text-sm font-semibold font-mono-num text-slate-800 dark:text-slate-200">₹{w.dailyRate}</span>
                      <span className="text-xs text-slate-500">/day</span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono-num">{w.contactMasked}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openProfile(w)}
                      className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {t('viewProfile', lang)}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCompare(w.id)}
                      className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold ${
                        isCompared
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {isCompared ? 'Compared' : t('compare', lang)}
                    </button>
                    <button
                      type="button"
                      onClick={() => onBookWorker(w)}
                      className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold"
                    >
                      {t('bookNow', lang)}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Worker Profile Modal */}
      {selectedWorker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={selectedWorker.avatarUrl}
                  alt={selectedWorker.fullName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover"
                />
                <div>
                  <h2 className="font-display font-bold text-lg">{selectedWorker.fullName}</h2>
                  <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{selectedWorker.verificationStatus === 'verified' ? 'Document Verified Provider' : 'Pending Verification'}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedWorker.serviceArea} · Phone hidden until booking accepted
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWorker(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300">{selectedWorker.bio}</p>

            <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center">
              <div>
                <div className="text-xs text-slate-500">Hourly</div>
                <div className="font-bold font-mono-num">₹{selectedWorker.hourlyRate}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Daily</div>
                <div className="font-bold font-mono-num">₹{selectedWorker.dailyRate}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Completed</div>
                <div className="font-bold font-mono-num">{selectedWorker.completedJobs}</div>
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <div><strong>Skills:</strong> {selectedWorker.skills.join(', ')}</div>
              <div><strong>Languages:</strong> {selectedWorker.languages.join(', ')}</div>
              <div><strong>Location:</strong> {selectedWorker.village}, {selectedWorker.district}, {selectedWorker.state} ({selectedWorker.pinCode})</div>
            </div>

            <div className="space-y-2">
              <h3 className="font-display font-bold text-sm">Customer Reviews ({workerReviews.length})</h3>
              {workerReviews.length === 0 ? (
                <p className="text-xs text-slate-500">No reviews submitted yet. Complete a booking to leave the first review.</p>
              ) : (
                <div className="space-y-2">
                  {workerReviews.map((rev) => (
                    <div key={rev.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{rev.reviewer_name}</span>
                        <span className="text-amber-600 font-mono-num">{rev.rating} ★</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 mt-1">{rev.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const w = selectedWorker;
                setSelectedWorker(null);
                onBookWorker(w);
              }}
              className="w-full min-h-[48px] rounded-xl bg-blue-800 hover:bg-blue-900 text-white font-semibold text-sm"
            >
              Send Booking Request
            </button>
          </div>
        </div>
      )}

      {/* Compare Modal */}
      {showCompare && compareList.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-3xl max-h-[85vh] overflow-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg">Worker Price & Skill Comparison</h2>
              <button
                type="button"
                onClick={() => setShowCompare(false)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3 text-slate-500">Attribute</th>
                  {compareList.map((w) => (
                    <th key={w.id} className="py-2 px-3 font-bold text-sm">
                      {w.fullName}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                <tr>
                  <td className="py-2.5 pr-3 text-slate-500">Hourly Rate</td>
                  {compareList.map((w) => (
                    <td key={w.id} className="py-2.5 px-3 font-bold font-mono-num">₹{w.hourlyRate}</td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-slate-500">Daily Rate</td>
                  {compareList.map((w) => (
                    <td key={w.id} className="py-2.5 px-3 font-bold font-mono-num">₹{w.dailyRate}</td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-slate-500">Experience</td>
                  {compareList.map((w) => (
                    <td key={w.id} className="py-2.5 px-3 font-mono-num">{w.experienceYears} years</td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-slate-500">Skills</td>
                  {compareList.map((w) => (
                    <td key={w.id} className="py-2.5 px-3">{w.skills.join(', ')}</td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-slate-500">Location</td>
                  {compareList.map((w) => (
                    <td key={w.id} className="py-2.5 px-3">{w.village}, {w.district}</td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2.5 pr-3 text-slate-500">Action</td>
                  {compareList.map((w) => (
                    <td key={w.id} className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => {
                          setShowCompare(false);
                          onBookWorker(w);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-blue-800 text-white font-semibold"
                      >
                        Book
                      </button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
