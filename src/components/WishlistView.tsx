import React from 'react';
import {
  Heart,
  MapPin,
  ShieldCheck,
  Star,
  Tractor,
  UserCheck,
  Wrench,
  ArrowRight,
  LogIn,
} from 'lucide-react';
import { MachineListing, ServiceItem, User, WorkerListing } from '../types';

import { t } from '../i18n/translations';

interface WishlistViewProps {
  lang?: string;
  user: User | null;
  services: ServiceItem[];
  workers: WorkerListing[];
  machines: MachineListing[];
  savedServiceIds: string[];
  savedWorkerIds: string[];
  savedMachineIds: string[];
  onToggleSave: (kind: 'worker' | 'machine' | 'service', targetId: string) => void;
  onBookWorker: (worker: WorkerListing, serviceTitle?: string) => void;
  onBookMachine: (machine: MachineListing) => void;
  onBookService: (service: ServiceItem) => void;
  onNavigate: (tab: string) => void;
  onRequireAuth: () => void;
}

export function WishlistView({
  lang = 'en',
  user,
  services,
  workers,
  machines,
  savedServiceIds,
  savedWorkerIds,
  savedMachineIds,
  onToggleSave,
  onBookWorker,
  onBookMachine,
  onBookService,
  onNavigate,
  onRequireAuth,
}: WishlistViewProps) {
  const isHi = lang === 'hi';
  const savedServices = services.filter((s) => savedServiceIds.includes(s.id));
  const savedWorkers = workers.filter((w) => savedWorkerIds.includes(w.id));
  const savedMachines = machines.filter((m) => savedMachineIds.includes(m.id));
  const totalSaved = savedServices.length + savedWorkers.length + savedMachines.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
            {t('savedWishlistTitle', lang)}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t('savedWishlistSub', lang)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="bir-press min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold hover:border-blue-600"
          >
            {t('home', lang)}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('workers')}
            className="bir-press min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold"
          >
            {t('browseWorkersBtn', lang)}
          </button>
        </div>
      </div>

      {!user ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center mx-auto">
            <Heart className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {isHi ? 'पसंदीदा लिस्ट देखने के लिए लॉग इन करें' : 'Sign in to view your Saved Items'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {isHi
                ? 'अपने पसंदीदा कारीगरों, सेवाओं और मशीनों को सेव करें ताकि अगली बार 1 टैप में बुक कर सकें।'
                : 'Save verified workers, repair services, and machinery for 1-tap booking anytime.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="bir-press min-h-[46px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center gap-2"
          >
            <LogIn className="w-4 h-4" /> {isHi ? 'लॉग इन / नया खाता' : 'Sign In / Create Account'}
          </button>
        </div>
      ) : totalSaved === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-400 flex items-center justify-center mx-auto">
            <Heart className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {isHi ? 'आपकी पसंदीदा लिस्ट खाली है' : 'Your saved list is empty'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {isHi
                ? 'किसी भी सेवा, कामगार या मशीन कार्ड पर दिल (Heart) बटन दबाकर उसे यहाँ सेव करें।'
                : 'Tap the heart icon on any service, worker, or machine to save it here for later.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="bir-press min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center gap-1.5"
            >
              {t('exploreServicesCta', lang)} <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('machines')}
              className="bir-press min-h-[44px] px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <Tractor className="w-4 h-4 text-blue-700" /> {t('machines', lang)}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-7">
          {savedServices.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Wrench className="w-4 h-4 text-blue-700" /> Saved Services ({savedServices.length})
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {savedServices.map((svc) => (
                  <div
                    key={svc.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative h-36 bg-slate-100 dark:bg-slate-800">
                        <img
                          src={svc.image_url || '/src/assets/images/brand_hero_marketplace_1795840803226.jpg'}
                          alt={svc.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => onToggleSave('service', svc.id)}
                          aria-label="Remove from wishlist"
                          className="absolute top-2.5 right-2.5 w-10 h-10 rounded-full bg-white/95 text-rose-600 flex items-center justify-center shadow-sm"
                        >
                          <Heart className="w-4 h-4 fill-rose-600" />
                        </button>
                      </div>
                      <div className="p-4 space-y-1.5">
                        <div className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                          {svc.category_name}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">{svc.name}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {svc.top_provider_name || 'BIR Verified Network'}
                        </p>
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                          ₹{svc.base_price_min} – ₹{svc.base_price_max}{' '}
                          <span className="text-xs font-normal text-slate-500">{svc.unit_label}</span>
                        </div>
                      </div>
                    </div>
                    <div className="px-4 pb-4">
                      <button
                        type="button"
                        onClick={() => onBookService(svc)}
                        className="bir-press w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
                      >
                        {t('bookNow', lang)}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {savedWorkers.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-blue-700" /> Saved Workers ({savedWorkers.length})
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {savedWorkers.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={w.avatarUrl}
                            alt={w.fullName}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {w.fullName}
                              </h3>
                              {w.verificationStatus === 'verified' && (
                                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {w.skills.slice(0, 3).join(' · ') || 'Skilled Service Provider'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleSave('worker', w.id)}
                          aria-label="Remove worker from wishlist"
                          className="w-9 h-9 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center shrink-0"
                        >
                          <Heart className="w-4 h-4 fill-rose-600" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                          <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                          {w.reviewCount > 0 ? `${w.ratingAvg.toFixed(1)} (${w.reviewCount})` : 'New · 0 reviews'}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-blue-700" />
                          {w.distanceKm !== null ? `${w.distanceKm} km` : `${w.district}, ${w.state}`}
                        </span>
                      </div>

                      <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                        ₹{w.hourlyRate}/hr · ₹{w.dailyRate}/day
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onBookWorker(w)}
                      className="w-full min-h-[42px] rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold"
                    >
                      Book Now
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {savedMachines.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Tractor className="w-4 h-4 text-blue-700" /> Saved Machinery ({savedMachines.length})
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {savedMachines.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative h-36 bg-slate-100 dark:bg-slate-800">
                        <img
                          src={m.photos[0] || '/src/assets/images/cat_machinery_jcb_1795840804918.jpg'}
                          alt={m.machineName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => onToggleSave('machine', m.id)}
                          aria-label="Remove machine from wishlist"
                          className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-white/95 text-rose-600 flex items-center justify-center shadow-sm"
                        >
                          <Heart className="w-4 h-4 fill-rose-600" />
                        </button>
                      </div>
                      <div className="p-4 space-y-1.5">
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          <span>{m.machineType}</span>
                          {m.ownerVerified === 'verified' && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{m.machineName}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {m.businessName || m.ownerName}
                        </p>
                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                            {m.reviewCount > 0 ? `${m.ratingAvg.toFixed(1)} (${m.reviewCount})` : 'New · 0 reviews'}
                          </span>
                          <span>·</span>
                          <span>{m.distanceKm !== null ? `${m.distanceKm} km` : `${m.district}, ${m.state}`}</span>
                        </div>
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                          ₹{m.hourlyRate}/hr · ₹{m.dailyRate}/day
                        </div>
                      </div>
                    </div>
                    <div className="px-4 pb-4">
                      <button
                        type="button"
                        onClick={() => onBookMachine(m)}
                        className="w-full min-h-[42px] rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold"
                      >
                        Book Now
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
