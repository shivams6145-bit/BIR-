import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bike,
  CheckCircle2,
  Clock,
  Package,
  RefreshCw,
  ShoppingBag,
  ShieldCheck,
  Tag,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { OneTrackingItem, User } from '../types';

interface OneTrackingViewProps {
  lang: string;
  user: User | null;
  onRequireAuth: () => void;
  onNavigate: (tab: string) => void;
}

export function OneTrackingView({ lang, user, onRequireAuth, onNavigate }: OneTrackingViewProps) {
  const isHi = lang === 'hi';
  const [items, setItems] = useState<OneTrackingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterKind, setFilterKind] = useState<'all' | OneTrackingItem['kind']>('all');

  const loadFeed = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ items: OneTrackingItem[] }>('/api/tracking/one');
      setItems(res.items || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  const filtered = useMemo(
    () => (filterKind === 'all' ? items : items.filter((i) => i.kind === filterKind)),
    [items, filterKind]
  );

  if (!user) {
    return (
      <div className="p-10 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
        <Clock className="w-10 h-10 text-blue-600 mx-auto" />
        <h2 className="font-display font-bold text-xl">
          {isHi ? 'BIR वन ट्रैकिंग' : 'BIR One Tracking'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {isHi
            ? 'अपने सभी ऑर्डर, सर्विस बुकिंग, राइड, पार्सल डिलीवरी और रीसेल ऑर्डर को एक जगह लाइव ट्रैक करने के लिए साइन इन करें।'
            : 'Sign in to track all your service bookings, shop orders, rides, parcel deliveries, and resale orders on one live timeline.'}
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold"
        >
          {isHi ? 'साइन इन करें' : 'Sign In to Track'}
        </button>
      </div>
    );
  }

  const kindMeta = (kind: OneTrackingItem['kind']) => {
    switch (kind) {
      case 'booking':
        return { label: isHi ? 'सेवा / रिपेयर' : 'Service', Icon: Wrench, targetTab: 'bookings' };
      case 'shop_order':
        return { label: isHi ? 'दुकान ऑर्डर' : 'Shop Order', Icon: ShoppingBag, targetTab: 'bookings' };
      case 'ride':
        return { label: isHi ? 'राइड' : 'Ride', Icon: Bike, targetTab: 'ride' };
      case 'delivery':
        return { label: isHi ? 'पार्सल' : 'Delivery', Icon: Package, targetTab: 'delivery' };
      case 'resale_order':
        return { label: isHi ? 'रीसेल' : 'Resale', Icon: Tag, targetTab: 'resale' };
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-gradient-to-r from-[#0B132B] via-[#12204A] to-[#1D4ED8] text-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200">
              <CheckCircle2 className="w-4 h-4 text-blue-300" />
              <span>{isHi ? 'लाइव सुपर-ऐप ट्रैकर' : 'Live Super-App Tracker'}</span>
            </div>
            <h1 className="font-display text-2xl font-extrabold">
              {isHi ? 'वन ट्रैकिंग — हर ऑर्डर एक जगह' : 'One Tracking — Every Order in One Place'}
            </h1>
            <p className="text-xs sm:text-sm text-blue-100">
              {isHi
                ? 'शॉपिंग, रिपेयर, राइड, पार्सल व रीसेल का ताज़ा स्टेटस और OTP यहाँ देखें।'
                : 'Unified timeline across Bookings, Shop Orders, Rides, Parcel Couriers, and Resale.'}
            </p>
          </div>
          <button
            type="button"
            onClick={loadFeed}
            className="bir-press min-h-[42px] px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{isHi ? 'रिफ्रेश' : 'Refresh'}</span>
          </button>
        </div>
      </section>

      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            ['all', isHi ? 'सभी' : 'All'],
            ['booking', isHi ? 'सेवाएं' : 'Bookings'],
            ['shop_order', isHi ? 'दुकान' : 'Shop'],
            ['ride', isHi ? 'राइड' : 'Rides'],
            ['delivery', isHi ? 'पार्सल' : 'Deliveries'],
            ['resale_order', isHi ? 'रीसेल' : 'Resale'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilterKind(k)}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap ${
              filterKind === k
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
          {isHi ? 'ट्रैकिंग लोड हो रही है...' : 'Loading unified timeline...'}
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
          <Package className="w-10 h-10 text-blue-600 mx-auto" />
          <h2 className="font-display font-bold text-lg">
            {isHi ? 'अभी कोई सक्रिय या पुराना ऑर्डर नहीं है' : 'No Orders or Activity Yet'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            {isHi
              ? 'जैसे ही आप कोई सामान मँगवाएंगे, सर्विस या राइड बुक करेंगे, सब कुछ यहाँ लाइव दिखेगा।'
              : 'As soon as you place a shop order, book a service, take a ride, or send a parcel, live tracking appears here.'}
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="min-h-[42px] px-4 rounded-xl bg-blue-600 text-white text-xs font-bold"
            >
              {isHi ? 'दुकान खोलें' : 'Browse Shop'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ride')}
              className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
            >
              {isHi ? 'राइड बुक करें' : 'Book a Ride'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const meta = kindMeta(item.kind);
            const Icon = meta.Icon;
            return (
              <div
                key={`${item.kind}-${item.id}`}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-blue-700 dark:text-blue-400">{meta.label}</span>
                      <span className="font-mono-num text-slate-500">{item.code}</span>
                      <span className="font-bold text-slate-900 dark:text-white">· {item.status}</span>
                    </div>
                    <h3 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                      {item.title}
                    </h3>
                    {item.subtitle && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 truncate">{item.subtitle}</p>
                    )}
                    {item.otp && (
                      <div className="inline-flex items-center gap-1.5 text-xs font-mono-num font-extrabold text-emerald-700 dark:text-emerald-400 pt-0.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>OTP: {item.otp}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right tabular-nums">
                    <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">₹{item.amount}</div>
                    <div className="text-[11px] text-slate-500 capitalize">{item.paymentStatus.replace('_', ' ')}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(meta.targetTab)}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-blue-600 text-xs font-bold"
                  >
                    {isHi ? 'खोलें' : 'Open'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
