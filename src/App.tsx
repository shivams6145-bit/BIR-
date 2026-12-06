import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  FlaskConical,
  Globe2,
  Home,
  LayoutGrid,
  MapPin,
  Moon,
  PackageCheck,
  Search,
  ShoppingBag,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { apiRequest, BirEnvMode, buildEventsUrl, getEnvMode, setEnvMode } from './lib/api';
import { BIR_CART_EVENT, countCartItems, readStoredCart } from './lib/cart';
import { SUPPORTED_LANGUAGES, t } from './i18n/translations';
import {
  AddressItem,
  Advertisement,
  Booking,
  Category,
  IndiaStateNode,
  LocationSelection,
  MachineListing,
  NotificationItem,
  PublicConfig,
  ReferralSummary,
  RideBooking,
  ServiceItem,
  ShopOrder,
  ShopProduct,
  User,
  WorkerListing,
} from './types';
import { HorizontalLogo } from './components/BrandLogo';
import { SplashScreen, WelcomeScreenModal } from './components/SplashAndWelcome';
import { HomeCategoryId, HomeView, RecentlyViewedItem } from './components/HomeView';
import type { QuickCategoryItem } from './components/CategoriesView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import type { SignupRole } from './components/AuthModal';

const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const CategoriesView = lazy(() => import('./components/CategoriesView').then((m) => ({ default: m.CategoriesView })));
const RideView = lazy(() => import('./components/RideView').then((m) => ({ default: m.RideView })));
const WishlistView = lazy(() => import('./components/WishlistView').then((m) => ({ default: m.WishlistView })));
const WorkersView = lazy(() => import('./components/WorkersView').then((m) => ({ default: m.WorkersView })));
const MachinesView = lazy(() => import('./components/MachinesView').then((m) => ({ default: m.MachinesView })));
const LocationMapView = lazy(() => import('./components/LocationMapView').then((m) => ({ default: m.LocationMapView })));
const BookingModal = lazy(() => import('./components/BookingModal').then((m) => ({ default: m.BookingModal })));
const BookingsView = lazy(() => import('./components/BookingsView').then((m) => ({ default: m.BookingsView })));
const NotificationsDrawer = lazy(() =>
  import('./components/NotificationsDrawer').then((m) => ({ default: m.NotificationsDrawer }))
);
const WorkerDashboard = lazy(() => import('./components/WorkerDashboard').then((m) => ({ default: m.WorkerDashboard })));
const SellerDashboard = lazy(() => import('./components/SellerDashboard').then((m) => ({ default: m.SellerDashboard })));
const OwnerDashboard = lazy(() => import('./components/OwnerDashboard').then((m) => ({ default: m.OwnerDashboard })));
const AdminPanel = lazy(() => import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })));
const StaffPortalView = lazy(() => import('./components/StaffPortalView').then((m) => ({ default: m.StaffPortalView })));
const AccountView = lazy(() => import('./components/AccountView').then((m) => ({ default: m.AccountView })));
const SupportView = lazy(() => import('./components/SupportView').then((m) => ({ default: m.SupportView })));
const ShopView = lazy(() => import('./components/ShopView').then((m) => ({ default: m.ShopView })));
const LocalMarketView = lazy(() => import('./components/LocalMarketView').then((m) => ({ default: m.LocalMarketView })));
const OneTrackingView = lazy(() => import('./components/OneTrackingView').then((m) => ({ default: m.OneTrackingView })));
const SuperFeaturesView = lazy(() => import('./components/SuperFeaturesView').then((m) => ({ default: m.SuperFeaturesView })));
const DeliveryView = lazy(() => import('./components/DeliveryView').then((m) => ({ default: m.DeliveryView })));
const ResaleView = lazy(() => import('./components/ResaleView').then((m) => ({ default: m.ResaleView })));
const EmergencyMechanicView = lazy(() =>
  import('./components/EmergencyMechanicView').then((m) => ({ default: m.EmergencyMechanicView }))
);
const SandboxConsole = lazy(() =>
  import('./components/SandboxConsole').then((m) => ({ default: m.SandboxConsole }))
);

type AppTab =
  | 'home'
  | 'ride'
  | 'delivery'
  | 'resale'
  | 'emergency'
  | 'categories'
  | 'local_market'
  | 'workers'
  | 'machines'
  | 'shop'
  | 'one_track'
  | 'super_hub'
  | 'map'
  | 'bookings'
  | 'wishlist'
  | 'account'
  | 'support'
  | 'worker_dashboard'
  | 'seller_dashboard'
  | 'owner_dashboard'
  | 'staff_portal'
  | 'admin';

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [showWelcome, setShowWelcome] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('bir_theme') || localStorage.getItem('aism_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [lang, setLang] = useState<string>(
    () => localStorage.getItem('bir_lang') || localStorage.getItem('aism_lang') || 'en'
  );
  const [uiMode, setUiMode] = useState<'simple' | 'smart'>(() => {
    const saved = localStorage.getItem('bir_ui_mode');
    return saved === 'simple' ? 'simple' : 'smart';
  });
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (typeof window === 'undefined') return 'home';
    const raw = new URLSearchParams(window.location.search).get('tab');
    if (!raw) return 'home';
    if (raw === 'services') return 'categories';
    const allowed: AppTab[] = [
      'home', 'ride', 'delivery', 'resale', 'emergency', 'categories', 'local_market',
      'workers', 'machines', 'shop', 'one_track', 'super_hub', 'bookings',
    ];
    return allowed.includes(raw as AppTab) ? (raw as AppTab) : 'home';
  });
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Core Data State
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [indiaLocations, setIndiaLocations] = useState<IndiaStateNode[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [workers, setWorkers] = useState<WorkerListing[]>([]);
  const [machines, setMachines] = useState<MachineListing[]>([]);
  const [offers, setOffers] = useState<Advertisement[]>([]);
  const [shopProducts, setShopProducts] = useState<ShopProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // User Specific State
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [shopOrders, setShopOrders] = useState<ShopOrder[]>([]);
  const [rides, setRides] = useState<RideBooking[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [savedServiceIds, setSavedServiceIds] = useState<string[]>([]);
  const [savedWorkerIds, setSavedWorkerIds] = useState<string[]>([]);
  const [savedMachineIds, setSavedMachineIds] = useState<string[]>([]);
  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedItem[]>(() => {
    try {
      const raw = localStorage.getItem('bir_recently_viewed') || localStorage.getItem('aism_recently_viewed');
      return raw ? (JSON.parse(raw) as RecentlyViewedItem[]) : [];
    } catch {
      return [];
    }
  });
  const [referralSummary, setReferralSummary] = useState<ReferralSummary | null>(null);
  const [pendingRefCode, setPendingRefCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const refParam = new URLSearchParams(window.location.search).get('ref');
    if (refParam && refParam.trim()) {
      const clean = refParam.trim().toUpperCase();
      sessionStorage.setItem('bir_ref_code', clean);
      return clean;
    }
    return sessionStorage.getItem('bir_ref_code') || sessionStorage.getItem('aism_ref_code') || '';
  });

  // Filters & Location
  const [searchQuery, setSearchQuery] = useState('');
  const [shopPreset, setShopPreset] = useState<{
    subTab?: 'catalog' | 'custom' | 'orders';
    category?: string;
    search?: string;
    customTitle?: string;
    nonce: number;
  }>({ nonce: 0 });
  const [location, setLocation] = useState<LocationSelection>({
    label: 'All India',
    state: '',
    district: '',
    village: '',
    pinCode: '',
    lat: null,
    lng: null,
    radiusKm: 0,
  });

  // Modals & Drawers
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    mode: 'login' | 'register' | 'admin';
    role?: SignupRole;
  }>({ open: false, mode: 'login' });
  const [bookingTarget, setBookingTarget] = useState<
    | { kind: 'worker'; worker: WorkerListing; serviceTitle?: string }
    | { kind: 'machine'; machine: MachineListing }
    | null
  >(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [moreNavOpen, setMoreNavOpen] = useState(false);
  const [envMode, setEnvModeState] = useState<BirEnvMode>(() => getEnvMode());
  const [sandboxConsoleOpen, setSandboxConsoleOpen] = useState(false);
  const [cartCount, setCartCount] = useState<number>(() => countCartItems(readStoredCart(null)));

  useEffect(() => {
    const syncCartCount = () => {
      setCartCount(countCartItems(readStoredCart(user?.id)));
    };
    syncCartCount();
    window.addEventListener(BIR_CART_EVENT, syncCartCount);
    window.addEventListener('storage', syncCartCount);
    return () => {
      window.removeEventListener(BIR_CART_EVENT, syncCartCount);
      window.removeEventListener('storage', syncCartCount);
    };
  }, [user?.id]);

  // Sync theme, UI mode & RTL language attribute
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('bir_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('bir_ui_mode', uiMode);
  }, [uiMode]);

  useEffect(() => {
    localStorage.setItem('bir_lang', lang);
    const opt = SUPPORTED_LANGUAGES.find((l) => l.code === lang);
    document.documentElement.dir = opt?.dir === 'rtl' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  // Google Maps Platform Quota Exceeded Listener (Case A)
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  const loadCatalog = useCallback(async (loc?: LocationSelection) => {
    const activeLoc = loc || location;
    const params = new URLSearchParams();
    if (activeLoc.state) params.set('state', activeLoc.state);
    if (activeLoc.district) params.set('district', activeLoc.district);
    if (activeLoc.pinCode) params.set('pin', activeLoc.pinCode);
    if (activeLoc.lat !== null && activeLoc.lng !== null) {
      params.set('lat', String(activeLoc.lat));
      params.set('lng', String(activeLoc.lng));
    }
    const qs = params.toString() ? `?${params.toString()}` : '';

    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const [cfgRes, locRes, catRes, svcRes, wrkRes, mchRes, offRes, shopRes] = await Promise.all([
        apiRequest<PublicConfig>('/api/config/public'),
        apiRequest<{ states: IndiaStateNode[] }>('/api/locations/india'),
        apiRequest<{ categories: Category[] }>('/api/categories'),
        apiRequest<{ services: ServiceItem[] }>(`/api/services${qs}`),
        apiRequest<{ workers: WorkerListing[] }>(`/api/workers${qs}`),
        apiRequest<{ machines: MachineListing[] }>(`/api/machines${qs}`),
        apiRequest<{ offers: Advertisement[] }>('/api/offers'),
        apiRequest<{ products: ShopProduct[] }>('/api/shop/products').catch(() => ({ products: [] })),
      ]);
      setConfig(cfgRes);
      setIndiaLocations(locRes.states || []);
      setCategories(catRes.categories || []);
      setServices(svcRes.services || []);
      setWorkers(wrkRes.workers || []);
      setMachines(mchRes.machines || []);
      setOffers(offRes.offers || []);
      setShopProducts(shopRes.products || []);
    } catch {
      setCatalogError('Unable to reach marketplace server right now. Check your connection and retry.');
    } finally {
      setCatalogLoading(false);
    }
  }, [location]);

  const loadUserData = useCallback(async () => {
    try {
      const me = await apiRequest<{
        user: User;
        saved: { workerIds: string[]; machineIds: string[]; serviceIds: string[] };
      }>('/api/auth/me');
      setUser(me.user);
      if (me.user.preferred_language) {
        setLang(me.user.preferred_language);
      }
      setSavedWorkerIds(me.saved.workerIds || []);
      setSavedMachineIds(me.saved.machineIds || []);
      setSavedServiceIds(me.saved.serviceIds || []);

      const [bkRes, shpOrdRes, ridesRes, ntfRes, addrRes, refRes] = await Promise.all([
        apiRequest<{ bookings: Booking[] }>('/api/bookings'),
        apiRequest<{ orders: ShopOrder[] }>('/api/shop/orders').catch(() => ({ orders: [] })),
        apiRequest<{ rides: RideBooking[] }>('/api/rides').catch(() => ({ rides: [] })),
        apiRequest<{ notifications: NotificationItem[] }>('/api/notifications'),
        apiRequest<{ addresses: AddressItem[] }>('/api/addresses'),
        apiRequest<ReferralSummary>('/api/referrals/me').catch(() => null),
      ]);
      setBookings(bkRes.bookings || []);
      setShopOrders(shpOrdRes.orders || []);
      setRides(ridesRes.rides || []);
      setNotifications(ntfRes.notifications || []);
      setAddresses(addrRes.addresses || []);
      setReferralSummary(refRes);
    } catch {
      setUser(null);
      setBookings([]);
      setShopOrders([]);
      setRides([]);
      setNotifications([]);
      setAddresses([]);
      setSavedServiceIds([]);
      setReferralSummary(null);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    loadUserData();
  }, []); // initial mount

  const handleSwitchEnvMode = useCallback(async (nextMode: BirEnvMode) => {
    setEnvMode(nextMode);
    setEnvModeState(nextMode);
    setUser(null);
    setBookings([]);
    setShopOrders([]);
    setRides([]);
    setNotifications([]);
    setAddresses([]);
    setReferralSummary(null);
    await Promise.all([loadCatalog(), loadUserData()]);
  }, [loadCatalog, loadUserData]);

  // Real-time SSE updates when signed in (uses single-use ticket for iframe/cookie-restricted sessions)
  useEffect(() => {
    if (!user) return;
    let active = true;
    let es: EventSource | null = null;
    const refreshAll = () => {
      loadUserData();
    };

    (async () => {
      try {
        const { ticket } = await apiRequest<{ ticket: string }>('/api/events/ticket', { method: 'POST' });
        if (!active || !ticket) return;
        es = new EventSource(buildEventsUrl(ticket));
      } catch {
        if (!active) return;
        es = new EventSource(buildEventsUrl());
      }
      if (!active || !es) {
        es?.close();
        return;
      }
      es.addEventListener('notification', refreshAll);
      es.addEventListener('booking_created', refreshAll);
      es.addEventListener('booking_updated', refreshAll);
      es.addEventListener('booking_message', (ev) => {
        try {
          const detail = JSON.parse((ev as MessageEvent).data);
          window.dispatchEvent(new CustomEvent('bir-booking-message', { detail }));
        } catch {
          // ignore
        }
        loadUserData();
      });
      es.addEventListener('payment_updated', refreshAll);
      es.addEventListener('shop_order_updated', refreshAll);
      es.addEventListener('ride_updated', refreshAll);
      es.addEventListener('delivery_updated', refreshAll);
      es.addEventListener('mock_drivers_moved', () => {
        loadCatalog();
      });
      es.addEventListener('sandbox_reset', () => {
        loadCatalog();
        loadUserData();
      });
      es.addEventListener('announcement', refreshAll);
    })();

    return () => {
      active = false;
      es?.close();
    };
  }, [user, envMode, loadUserData, loadCatalog]);

  const handleChangeLocation = (next: LocationSelection) => {
    setLocation(next);
    loadCatalog(next);
  };

  const handleLanguageChange = async (code: string) => {
    setLang(code);
    if (user) {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: { preferredLanguage: code },
      }).catch(() => {});
    }
  };

  const handleToggleSave = async (kind: 'worker' | 'machine' | 'service', targetId: string) => {
    if (!user) {
      setAuthModal({ open: true, mode: 'login' });
      return;
    }
    try {
      const res = await apiRequest<{
        saved: { workerIds: string[]; machineIds: string[]; serviceIds: string[] };
      }>('/api/saved/toggle', {
        method: 'POST',
        body: { kind, targetId },
      });
      setSavedWorkerIds(res.saved.workerIds || []);
      setSavedMachineIds(res.saved.machineIds || []);
      setSavedServiceIds(res.saved.serviceIds || []);
    } catch {
      // ignore error
    }
  };

  const handleTrackViewed = useCallback((item: RecentlyViewedItem) => {
    setRecentlyViewed((prev) => {
      const next = [item, ...prev.filter((x) => !(x.kind === item.kind && x.id === item.id))].slice(0, 8);
      try {
        localStorage.setItem('bir_recently_viewed', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleClearRecentlyViewed = useCallback(() => {
    setRecentlyViewed([]);
    try {
      localStorage.removeItem('bir_recently_viewed');
      localStorage.removeItem('aism_recently_viewed');
    } catch {
      // ignore
    }
  }, []);

  const handleBookService = (svc: ServiceItem) => {
    if (svc.top_provider_id && svc.top_provider_kind === 'worker') {
      const found = workers.find((w) => w.id === svc.top_provider_id);
      if (found) {
        setBookingTarget({ kind: 'worker', worker: found, serviceTitle: svc.name });
        return;
      }
    }
    if (svc.top_provider_id && svc.top_provider_kind === 'machine') {
      const found = machines.find((m) => m.id === svc.top_provider_id);
      if (found) {
        setBookingTarget({ kind: 'machine', machine: found });
        return;
      }
    }
    setSearchQuery(svc.name);
    if (svc.group_name === 'AGRICULTURE SERVICES') {
      setActiveTab('machines');
    } else {
      setActiveTab('workers');
    }
  };

  const handleSelectCategory = (cat: Category) => {
    setSearchQuery(cat.name);
    if (cat.group_name === 'AGRICULTURE SERVICES') {
      setActiveTab('machines');
    } else {
      setActiveTab('workers');
    }
  };

  const handleOpenShopPreset = useCallback(
    (opts: { subTab?: 'catalog' | 'custom' | 'orders'; category?: string; search?: string; customTitle?: string }) => {
      setShopPreset((prev) => ({ ...opts, nonce: prev.nonce + 1 }));
      setActiveTab('shop');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleQuickCategoryClick = (item: QuickCategoryItem) => {
    setSearchQuery(item.query);
    if (item.targetTab === 'ride') {
      setActiveTab('ride');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (item.targetTab === 'shop') {
      handleOpenShopPreset({ subTab: 'catalog', category: 'All', search: item.query });
    } else if (item.targetTab === 'machines') {
      setActiveTab('machines');
    } else if (item.targetTab === 'workers') {
      setActiveTab('workers');
    } else {
      setActiveTab('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectHomeCategory = useCallback(
    (catId: HomeCategoryId) => {
      switch (catId) {
        case 'ride':
        case 'travel':
          setActiveTab('ride');
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        case 'shopping':
          handleOpenShopPreset({ subTab: 'catalog', category: 'All', search: '' });
          return;
        case 'grocery':
          handleOpenShopPreset({ subTab: 'catalog', category: 'Kirana & Groceries', search: '' });
          return;
        case 'food':
          handleOpenShopPreset({ subTab: 'catalog', category: 'Food & Tiffin', search: '' });
          return;
        case 'fashion':
          handleOpenShopPreset({ subTab: 'catalog', category: 'Fashion & Apparel', search: '' });
          return;
        case 'electronics':
          handleOpenShopPreset({ subTab: 'catalog', category: 'Electrical & Tools', search: '' });
          return;
        case 'home_services':
          setActiveTab('categories');
          return;
        case 'beauty':
          handleOpenShopPreset({
            subTab: 'custom',
            customTitle: 'Home Salon, Grooming & Beauty Care',
          });
          return;
        case 'education':
          handleOpenShopPreset({
            subTab: 'custom',
            customTitle: 'Books, Stationery & Study Essentials',
          });
          return;
        case 'all_services':
        default:
          setActiveTab('categories');
      }
    },
    [handleOpenShopPreset]
  );

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <AnimatePresence>
        {showSplash && <SplashScreen key="bir-splash" onDone={() => setShowSplash(false)} />}
      </AnimatePresence>

      <WelcomeScreenModal
        open={!showSplash && showWelcome}
        lang={lang}
        theme={theme}
        onChangeLang={handleLanguageChange}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onExplore={() => {
          localStorage.setItem('bir_welcome_seen', '1');
          setShowWelcome(false);
        }}
        onOpenAuth={(mode, role) => {
          localStorage.setItem('bir_welcome_seen', '1');
          setShowWelcome(false);
          setAuthModal({ open: true, mode, role });
        }}
      />

      {/* Google Maps Platform Case A Quota Exceeded Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Sandbox TEST MODE Banner (non-dismissible whenever TEST environment is active) */}
      {(config?.appMode ?? envMode) === 'test' && (
        <div className="bg-gradient-to-r from-amber-400 via-amber-300 to-orange-400 text-slate-950 border-b border-amber-500 px-3 sm:px-6 py-1.5 text-xs z-40">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                <FlaskConical className="w-3 h-3" />
                <span>TEST MODE</span>
              </span>
              <span className="font-bold truncate">
                Sandbox Environment ({config?.dbLabel || 'marketplace_test.db'}) · No Real Payments or Live Bookings
              </span>
              {user && (
                <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-md bg-white/75 text-slate-900 text-[11px] font-bold">
                  Role: {user.role}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSandboxConsoleOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 text-amber-300 text-[11px] font-extrabold inline-flex items-center gap-1 shadow-xs"
              >
                <FlaskConical className="w-3 h-3" />
                <span>Sandbox Console</span>
              </button>
              {config?.allowEnvSwitch && (
                <button
                  type="button"
                  onClick={() => handleSwitchEnvMode('live')}
                  className="px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white text-slate-900 text-[11px] font-bold border border-amber-600/30"
                >
                  LIVE
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Top Header Bar: Clean Blue + White BIR Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B132B]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2.5 sm:gap-4">
          {/* Left Zone: BIR Brand Logo + Location Selector */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className="bir-press text-left shrink-0 focus:outline-none"
              aria-label="Go to Home"
            >
              <HorizontalLogo compact />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('map')}
              className="bir-press inline-flex min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-blue-100 dark:border-slate-700 bg-blue-50/70 dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 items-center gap-1 whitespace-nowrap shrink-0 hover:border-blue-600"
              aria-label="Select Location"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="max-w-[92px] sm:max-w-[130px] truncate">{location.label || t('allIndia', lang)}</span>
            </button>
          </div>

          {/* Center Zone: Integrated Desktop Search Bar */}
          <div className="hidden md:flex flex-1 max-w-md relative items-center">
            <Search className="w-4 h-4 text-blue-700 dark:text-blue-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (activeTab !== 'home' && activeTab !== 'workers' && activeTab !== 'machines') {
                  setActiveTab('home');
                }
              }}
              placeholder={t('searchPlaceholder', lang)}
              aria-label={t('searchPlaceholder', lang)}
              className="w-full min-h-[40px] pl-9 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Right Zone: Clean Easy/Full Toggle, 1-Tap Hindi/EN, Notifications, Theme, Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setUiMode((prev) => (prev === 'simple' ? 'smart' : 'simple'))}
              className={`bir-press inline-flex min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                uiMode === 'simple'
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500'
              }`}
              aria-label={uiMode === 'simple' ? t('smartMode', lang) : t('simpleMode', lang)}
              title={t('uiModeHint', lang)}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{uiMode === 'simple' ? t('simpleMode', lang) : t('smartMode', lang)}</span>
              <span className="sm:hidden">{uiMode === 'simple' ? (lang === 'hi' ? 'आसान' : 'Easy') : lang === 'hi' ? 'पूरा' : 'Full'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleLanguageChange(lang === 'hi' ? 'en' : 'hi')}
              className="bir-press min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:border-blue-500"
              aria-label="Switch between Hindi and English"
              title="Switch between Hindi and English"
            >
              <Globe2 className="w-3.5 h-3.5 shrink-0" />
              <span>{lang === 'hi' ? 'EN' : 'हिन्दी'}</span>
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              className="relative min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4 text-slate-700 dark:text-slate-200" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[11px] font-bold font-mono-num flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="hidden sm:inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle Theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-blue-800" />}
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => setActiveTab('account')}
                className="bir-press min-h-[40px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline max-w-[96px] truncate">{user.full_name.split(' ')[0]}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModal({ open: true, mode: 'login' })}
                className="bir-press min-h-[40px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                {t('signIn', lang)}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Desktop Sub-Navigation Bar: Clean Typography + Underline Active State */}
      <nav
        aria-label="Primary Navigation"
        className="hidden lg:block border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
      >
        <div className="max-w-7xl mx-auto px-6 h-12 flex items-center justify-between gap-4">
          <div className="flex items-center gap-5 min-w-0">
            <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
              {(
                [
                  ['home', t('home', lang)],
                  ['shop', t('shop', lang)],
                  ['ride', t('rideTab', lang)],
                  ['delivery', lang === 'hi' ? 'पार्सल' : 'Parcel'],
                  ['categories', t('servicesTab', lang)],
                  ['workers', t('workers', lang)],
                  ['machines', t('machines', lang)],
                  ['bookings', t('orders', lang)],
                  ['support', t('support', lang)],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setMoreNavOpen(false);
                    setActiveTab(key);
                  }}
                  className={`relative h-12 text-xs sm:text-[13px] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    activeTab === key
                      ? 'border-blue-600 text-blue-700 dark:text-blue-400 font-bold'
                      : 'border-transparent text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{label}</span>
                  {key === 'shop' && cartCount > 0 && (
                    <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                      ({cartCount})
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Clean More Menu for Secondary Sections */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMoreNavOpen((o) => !o)}
                aria-expanded={moreNavOpen}
                className={`h-12 text-xs sm:text-[13px] whitespace-nowrap inline-flex items-center gap-1 border-b-2 transition-colors ${
                  ['local_market', 'resale', 'emergency', 'one_track', 'super_hub'].includes(activeTab)
                    ? 'border-blue-600 text-blue-700 dark:text-blue-400 font-bold'
                    : 'border-transparent text-slate-600 dark:text-slate-300 font-medium hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{lang === 'hi' ? 'और सेवाएँ' : 'More'}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${moreNavOpen ? 'rotate-180' : ''}`} />
              </button>

              {moreNavOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setMoreNavOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute left-0 top-[calc(100%+4px)] z-30 w-56 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5">
                    {(
                      [
                        ['emergency', lang === 'hi' ? 'मैकेनिक SOS (बाइक/कार)' : 'Emergency Mechanic SOS'],
                        ['local_market', lang === 'hi' ? 'स्थानीय दुकानें' : 'Local Shops'],
                        ['resale', lang === 'hi' ? 'पुराना सामान (रीसेल)' : 'Buy & Sell Used'],
                        ['one_track', lang === 'hi' ? 'लाइव ऑर्डर ट्रैक' : 'Track Orders'],
                        ['super_hub', lang === 'hi' ? 'खर्च अनुमान व रिवॉर्ड्स' : 'Estimates & Rewards'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setActiveTab(key);
                          setMoreNavOpen(false);
                        }}
                        className={`w-full text-left px-4 py-2.5 text-xs font-semibold transition-colors ${
                          activeTab === key
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(user?.role === 'worker' || user?.role === 'service_provider' || user?.role === 'technician' || user?.role === 'delivery_partner') && (
              <button
                type="button"
                onClick={() => setActiveTab('worker_dashboard')}
                className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  activeTab === 'worker_dashboard' ? 'bg-emerald-600 text-white' : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800'
                }`}
              >
                {user.role === 'delivery_partner'
                  ? 'Delivery Partner'
                  : user.role === 'technician'
                  ? 'Technician Desk'
                  : t('workerDashboard', lang)}
              </button>
            )}
            {user?.role === 'seller' && (
              <button
                type="button"
                onClick={() => setActiveTab('seller_dashboard')}
                className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  activeTab === 'seller_dashboard' ? 'bg-blue-700 text-white' : 'text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800'
                }`}
              >
                {t('sellerDashboard', lang)}
              </button>
            )}
            {user?.role === 'machine_owner' && (
              <button
                type="button"
                onClick={() => setActiveTab('owner_dashboard')}
                className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  activeTab === 'owner_dashboard' ? 'bg-emerald-600 text-white' : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-slate-800'
                }`}
              >
                {t('ownerDashboard', lang)}
              </button>
            )}
            {(user?.role === 'manager' || user?.role === 'employee' || user?.role === 'support') && (
              <button
                type="button"
                onClick={() => setActiveTab('staff_portal')}
                className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  activeTab === 'staff_portal' ? 'bg-blue-800 text-white' : 'text-blue-800 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800'
                }`}
              >
                {user.role === 'manager' ? 'Manager Portal' : user.role === 'support' ? 'Support Desk' : 'Staff Portal'}
              </button>
            )}
            {(user?.role === 'admin' || user?.role === 'super_admin') && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className={`min-h-[38px] px-3 py-1 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  activeTab === 'admin' ? 'bg-blue-800 text-white' : 'text-blue-800 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800'
                }`}
              >
                {t('adminPanel', lang)}
              </button>
            )}
          </div>
        </div>
      </nav>

      {/* Consistent Back-to-Home Navigation Bar on Secondary Screens */}
      {activeTab !== 'home' && (
        <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveTab('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="bir-press min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('backToHome', lang)}</span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {cartCount > 0 && activeTab !== 'shop' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('shop')}
                  className="bir-press min-h-[38px] px-3 py-1 rounded-xl bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>
                    {t('shop', lang)} ({cartCount})
                  </span>
                </button>
              )}
              {(user?.role === 'worker' || user?.role === 'service_provider' || user?.role === 'technician' || user?.role === 'delivery_partner') && activeTab !== 'worker_dashboard' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('worker_dashboard')}
                  className="lg:hidden min-h-[38px] px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  {t('workerDashboard', lang)}
                </button>
              )}
              {user?.role === 'seller' && activeTab !== 'seller_dashboard' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('seller_dashboard')}
                  className="lg:hidden min-h-[38px] px-3 py-1 rounded-xl bg-blue-700 text-white text-xs font-bold"
                >
                  {t('sellerDashboard', lang)}
                </button>
              )}
              {user?.role === 'machine_owner' && activeTab !== 'owner_dashboard' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('owner_dashboard')}
                  className="lg:hidden min-h-[38px] px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  {t('ownerDashboard', lang)}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-7 pb-24 lg:pb-10">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense
              fallback={
                <div className="p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
                  Loading section...
                </div>
              }
            >
        {activeTab === 'home' && (
          <HomeView
            lang={lang}
            uiMode={uiMode}
            onToggleUiMode={() => setUiMode((prev) => (prev === 'simple' ? 'smart' : 'simple'))}
            user={user}
            location={location}
            categories={categories}
            services={services}
            workers={workers}
            machines={machines}
            offers={offers}
            shopProducts={shopProducts}
            recentBookings={bookings}
            savedServiceIds={savedServiceIds}
            savedWorkerIds={savedWorkerIds}
            savedMachineIds={savedMachineIds}
            recentlyViewed={recentlyViewed}
            catalogLoading={catalogLoading}
            catalogError={catalogError}
            onRetryCatalog={() => loadCatalog()}
            referralDiscountDefault={config?.referralDiscountAmount ?? 100}
            availableReferralDiscountCount={referralSummary?.availableRewards?.length ?? 0}
            searchQuery={searchQuery}
            onSearchChange={(q) => {
              setSearchQuery(q);
            }}
            onOpenLocationMap={() => setActiveTab('map')}
            onSelectHomeCategory={handleSelectHomeCategory}
            onOpenShopPreset={handleOpenShopPreset}
            onBookWorker={(w, serviceTitle) => setBookingTarget({ kind: 'worker', worker: w, serviceTitle })}
            onBookMachine={(m) => setBookingTarget({ kind: 'machine', machine: m })}
            onBookService={handleBookService}
            onToggleSave={handleToggleSave}
            onTrackViewed={handleTrackViewed}
            onClearRecentlyViewed={handleClearRecentlyViewed}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
            onOpenReferralSignup={() => setAuthModal({ open: true, mode: 'register', role: 'customer' })}
          />
        )}

        {activeTab === 'categories' && (
          <CategoriesView
            lang={lang}
            categories={categories}
            services={services}
            onSelectCategory={handleSelectCategory}
            onQuickCategoryClick={handleQuickCategoryClick}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
          />
        )}

        {activeTab === 'wishlist' && (
          <WishlistView
            lang={lang}
            user={user}
            services={services}
            workers={workers}
            machines={machines}
            savedServiceIds={savedServiceIds}
            savedWorkerIds={savedWorkerIds}
            savedMachineIds={savedMachineIds}
            onToggleSave={handleToggleSave}
            onBookWorker={(w, serviceTitle) => setBookingTarget({ kind: 'worker', worker: w, serviceTitle })}
            onBookMachine={(m) => setBookingTarget({ kind: 'machine', machine: m })}
            onBookService={handleBookService}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
          />
        )}

        {activeTab === 'workers' && (
          <WorkersView
            lang={lang}
            workers={workers}
            savedWorkerIds={savedWorkerIds}
            indiaLocations={indiaLocations}
            location={location}
            initialSearch={searchQuery}
            onBookWorker={(w) => setBookingTarget({ kind: 'worker', worker: w })}
            onToggleSave={handleToggleSave}
          />
        )}

        {activeTab === 'machines' && (
          <MachinesView
            lang={lang}
            machines={machines}
            savedMachineIds={savedMachineIds}
            indiaLocations={indiaLocations}
            initialSearch={searchQuery}
            onBookMachine={(m) => setBookingTarget({ kind: 'machine', machine: m })}
            onToggleSave={handleToggleSave}
          />
        )}

        {activeTab === 'ride' && (
          <RideView
            lang={lang}
            user={user}
            config={config}
            location={location}
            addresses={addresses}
            rides={rides}
            onRefresh={loadUserData}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
          />
        )}

        {activeTab === 'delivery' && (
          <DeliveryView
            lang={lang}
            user={user}
            config={config}
            location={location}
            addresses={addresses}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
          />
        )}

        {activeTab === 'emergency' && (
          <EmergencyMechanicView
            lang={lang}
            user={user}
            config={config}
            location={location}
            addresses={addresses}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
            onBookingCreated={loadUserData}
          />
        )}

        {activeTab === 'resale' && (
          <ResaleView
            lang={lang}
            user={user}
            location={location}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
          />
        )}

        {activeTab === 'shop' && (
          <ShopView
            lang={lang}
            user={user}
            config={config}
            location={location}
            addresses={addresses}
            products={shopProducts}
            orders={shopOrders}
            presetSubTab={shopPreset.subTab}
            presetCategory={shopPreset.category}
            presetSearch={shopPreset.search}
            presetCustomTitle={shopPreset.customTitle}
            presetNonce={shopPreset.nonce}
            onRefresh={loadUserData}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
          />
        )}

        {activeTab === 'local_market' && (
          <LocalMarketView
            lang={lang}
            user={user}
            location={location}
            onOpenShopPreset={handleOpenShopPreset}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
          />
        )}

        {activeTab === 'one_track' && (
          <OneTrackingView
            lang={lang}
            user={user}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
          />
        )}

        {activeTab === 'super_hub' && (
          <SuperFeaturesView
            lang={lang}
            user={user}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
          />
        )}

        {activeTab === 'map' && (
          <LocationMapView
            lang={lang}
            config={config}
            indiaLocations={indiaLocations}
            location={location}
            onChangeLocation={handleChangeLocation}
            workers={workers}
            machines={machines}
            onBookWorker={(w) => setBookingTarget({ kind: 'worker', worker: w })}
            onBookMachine={(m) => setBookingTarget({ kind: 'machine', machine: m })}
            onRefreshCatalog={() => loadCatalog()}
            theme={theme}
          />
        )}

        {activeTab === 'bookings' && (
          <BookingsView
            lang={lang}
            user={user}
            config={config}
            bookings={bookings}
            shopOrders={shopOrders}
            onOpenShop={() => handleOpenShopPreset({ subTab: 'orders' })}
            onRefresh={loadUserData}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
          />
        )}

        {activeTab === 'worker_dashboard' && (
          <WorkerDashboard
            user={user}
            indiaLocations={indiaLocations}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'register', role: 'worker' })}
            onRefreshCatalog={() => loadCatalog()}
          />
        )}

        {activeTab === 'seller_dashboard' && (
          <SellerDashboard
            user={user}
            indiaLocations={indiaLocations}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'register', role: 'seller' })}
            onRefreshCatalog={() => loadCatalog()}
          />
        )}

        {activeTab === 'owner_dashboard' && (
          <OwnerDashboard
            user={user}
            indiaLocations={indiaLocations}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'register', role: 'machine_owner' })}
            onRefreshCatalog={() => loadCatalog()}
          />
        )}

        {activeTab === 'staff_portal' && (
          <StaffPortalView
            user={user}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
          />
        )}

        {activeTab === 'admin' && (
          <AdminPanel
            user={user}
            config={config}
            onOpenAdminAuth={() => setAuthModal({ open: true, mode: 'admin' })}
            onRefreshCatalog={() => loadCatalog()}
          />
        )}

        {activeTab === 'account' && (
          <AccountView
            user={user}
            lang={lang}
            theme={theme}
            uiMode={uiMode}
            onToggleUiMode={() => setUiMode((prev) => (prev === 'simple' ? 'smart' : 'simple'))}
            indiaLocations={indiaLocations}
            addresses={addresses}
            workers={workers}
            machines={machines}
            savedWorkerIds={savedWorkerIds}
            savedMachineIds={savedMachineIds}
            referralSummary={referralSummary}
            referralDiscountDefault={config?.referralDiscountAmount ?? 100}
            onChangeLang={handleLanguageChange}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            onRequireAuth={(mode = 'login') => setAuthModal({ open: true, mode })}
            onUserUpdated={(nextUser) => {
              setUser(nextUser);
              if (nextUser) loadUserData();
              else {
                setBookings([]);
                setShopOrders([]);
                setRides([]);
                setNotifications([]);
                setAddresses([]);
                setSavedWorkerIds([]);
                setSavedMachineIds([]);
                setSavedServiceIds([]);
                setReferralSummary(null);
              }
            }}
            onRefreshAddresses={loadUserData}
            onNavigate={(tab) => setActiveTab(tab as AppTab)}
            onBookWorker={(w) => setBookingTarget({ kind: 'worker', worker: w })}
            onBookMachine={(m) => setBookingTarget({ kind: 'machine', machine: m })}
          />
        )}

        {activeTab === 'support' && (
          <SupportView
            lang={lang}
            user={user}
            config={config}
            bookings={bookings}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
          />
        )}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Desktop Footer */}
      <footer className="hidden lg:block border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <HorizontalLogo compact />
            <span>·</span>
            <span>{t('tagline', lang)}</span>
          </div>
          <div className="flex items-center gap-4">
            {config?.allowEnvSwitch && (config?.appMode ?? envMode) === 'live' && (
              <button
                type="button"
                onClick={() => handleSwitchEnvMode('test')}
                className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold inline-flex items-center gap-1"
              >
                <FlaskConical className="w-3 h-3" /> Enter Test Sandbox
              </button>
            )}
            <button type="button" onClick={() => setShowWelcome(true)} className="hover:text-blue-600 font-semibold">
              Welcome & Language
            </button>
            <button type="button" onClick={() => setActiveTab('support')} className="hover:text-blue-600 font-semibold">
              {t('customerSupport', lang)}
            </button>
            <button type="button" onClick={() => setActiveTab('admin')} className="hover:text-blue-600 font-semibold">
              {t('adminPanel', lang)}
            </button>
          </div>
        </div>
      </footer>

      {/* Fixed Mobile Bottom Navigation: Home, Shop, Services, Orders, Account */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#0B132B]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {(
            [
              ['home', t('home', lang), Home],
              ['shop', t('shop', lang), ShoppingBag],
              ['categories', t('servicesTab', lang), LayoutGrid],
              ['bookings', t('orders', lang), PackageCheck],
              ['account', t('account', lang), UserIcon],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = activeTab === key;
            const badgeCount =
              key === 'bookings' ? bookings.length + shopOrders.length : key === 'shop' ? cartCount : 0;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`bir-press relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
                  active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="bir-mobile-tab-indicator"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute top-0 w-9 h-0.5 rounded-full bg-blue-600 dark:bg-blue-400"
                  />
                )}
                <div className="relative">
                  <Icon className={`w-5 h-5 transition-transform duration-150 ${active ? 'scale-110' : 'scale-100'}`} />
                  {badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {badgeCount}
                    </span>
                  )}
                </div>
                <span className="truncate max-w-[68px]">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Drawers */}
      <Suspense fallback={null}>
        {authModal.open && (
          <AuthModal
            key={`${authModal.mode}-${authModal.role || 'customer'}-${pendingRefCode}`}
            open={authModal.open}
            initialMode={authModal.mode}
            initialRole={authModal.role}
            initialReferralCode={pendingRefCode}
            lang={lang}
            config={config}
            indiaLocations={indiaLocations}
            onClose={() => setAuthModal({ ...authModal, open: false })}
            onSuccess={(signedInUser) => {
              setUser(signedInUser);
              setPendingRefCode('');
              sessionStorage.removeItem('bir_ref_code');
              sessionStorage.removeItem('aism_ref_code');
              setAuthModal({ ...authModal, open: false });
              loadUserData();
              loadCatalog();
              if (signedInUser.role === 'worker' || signedInUser.role === 'service_provider' || signedInUser.role === 'technician' || signedInUser.role === 'delivery_partner') setActiveTab('worker_dashboard');
              else if (signedInUser.role === 'seller') setActiveTab('seller_dashboard');
              else if (signedInUser.role === 'machine_owner') setActiveTab('owner_dashboard');
              else if (signedInUser.role === 'manager' || signedInUser.role === 'employee' || signedInUser.role === 'support') setActiveTab('staff_portal');
              else if (signedInUser.role === 'admin' || signedInUser.role === 'super_admin') setActiveTab('admin');
            }}
          />
        )}

        {bookingTarget && (
          <BookingModal
            key={bookingTarget.kind === 'worker' ? `w-${bookingTarget.worker.id}` : `m-${bookingTarget.machine.id}`}
            open={Boolean(bookingTarget)}
            lang={lang}
            user={user}
            target={bookingTarget}
            addresses={addresses}
            indiaLocations={indiaLocations}
            location={location}
            commissionRatePct={config?.commissionRatePct ?? 10}
            availableRewards={referralSummary?.availableRewards || []}
            maxReferralDiscountPct={referralSummary?.maxDiscountPct ?? config?.referralMaxDiscountPct ?? 50}
            onClose={() => setBookingTarget(null)}
            onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
            onCreated={() => {
              setBookingTarget(null);
              loadUserData();
              setActiveTab('bookings');
            }}
          />
        )}

        {notifOpen && (
          <NotificationsDrawer
            open={notifOpen}
            notifications={notifications}
            onClose={() => setNotifOpen(false)}
            onMarkAllRead={async () => {
              await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
              setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
            }}
            onNavigateTab={(tab) => setActiveTab(tab as AppTab)}
          />
        )}

        {sandboxConsoleOpen && (
          <SandboxConsole
            open={sandboxConsoleOpen}
            onClose={() => setSandboxConsoleOpen(false)}
            config={config}
            user={user}
            envMode={envMode}
            onSwitchEnvMode={handleSwitchEnvMode}
            onUserSwitched={(switchedUser) => {
              setUser(switchedUser);
              loadUserData();
              loadCatalog();
            }}
            onRefreshData={async () => {
              await Promise.all([loadCatalog(), loadUserData()]);
            }}
            onNavigateTab={(tab) => setActiveTab(tab as AppTab)}
          />
        )}
      </Suspense>

      <OfflineIndicator />
    </div>
    </MotionConfig>
  );
}
