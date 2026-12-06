import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CarFront,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Gift,
  Headphones,
  Heart,
  History,
  MapPin,
  MessageSquareText,
  Mic,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Tractor,
  TrendingUp,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Advertisement,
  Booking,
  Category,
  LocationSelection,
  MachineListing,
  ServiceItem,
  ShopProduct,
  User,
  WorkerListing,
} from '../types';
import { t } from '../i18n/translations';
import { apiRequest } from '../lib/api';
import { BIR_CART_EVENT, countCartItems, readStoredCart, writeStoredCart } from '../lib/cart';

export interface RecentlyViewedItem {
  kind: 'service' | 'worker' | 'machine' | 'product';
  id: string;
  title: string;
  subtitle: string;
  priceLabel: string;
  imageUrl: string;
  viewedAt: string;
}

export type HomeCategoryId =
  | 'shopping'
  | 'grocery'
  | 'food'
  | 'fashion'
  | 'electronics'
  | 'home_services'
  | 'beauty'
  | 'travel'
  | 'ride'
  | 'education'
  | 'all_services';

const SEARCH_SYNONYMS: Record<string, string[]> = {
  bijli: ['electric', 'electrician', 'wiring', 'led', 'bulb'],
  बिजली: ['electric', 'electrician', 'wiring'],
  इलेक्ट्रीशियन: ['electric', 'electrician'],
  nal: ['plumb', 'plumber', 'pipe', 'tap'],
  पानी: ['plumb', 'plumber', 'water', 'borewell', 'ro'],
  प्लंबर: ['plumb', 'plumber'],
  mistri: ['mason', 'construct', 'rajmistri', 'building'],
  मिस्त्री: ['mason', 'construct'],
  kheti: ['tractor', 'harvester', 'rotavator', 'farm', 'agriculture', 'seed'],
  खेती: ['tractor', 'harvester', 'rotavator', 'farm', 'agriculture'],
  ट्रैक्टर: ['tractor'],
  जेसीबी: ['jcb', 'excavator'],
  khudai: ['jcb', 'excavator', 'borewell'],
  एसी: ['ac', 'fridge', 'cooling'],
  ration: ['atta', 'dal', 'oil', 'kirana', 'groceries', 'milk'],
  grocery: ['atta', 'dal', 'oil', 'kirana', 'groceries', 'milk', 'bread'],
  food: ['biryani', 'tiffin', 'thali', 'curry', 'meal', 'food'],
  khana: ['biryani', 'tiffin', 'thali', 'curry', 'meal', 'food'],
  biryani: ['biryani', 'tiffin', 'thali', 'food'],
  fashion: ['shirt', 'denim', 'kurti', 'sneakers', 'apparel', 'fashion'],
  kapde: ['shirt', 'denim', 'kurti', 'apparel', 'fashion'],
  clothes: ['shirt', 'denim', 'kurti', 'apparel', 'fashion'],
  shoes: ['sneakers', 'footwear', 'fashion'],
};

interface HeroSlide {
  id: string;
  kickerEn: string;
  kickerHi: string;
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  image: string;
  imageAlt: string;
  primaryEn: string;
  primaryHi: string;
  primaryTarget: 'shop' | 'categories' | 'machines' | 'ride';
  secondaryEn: string;
  secondaryHi: string;
  secondaryTarget: 'categories' | 'workers' | 'shop' | 'ride';
}

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 'bir_shop_all',
    kickerEn: 'Fast Doorstep Delivery',
    kickerHi: 'तेज़ होम डिलीवरी',
    titleEn: 'Groceries, Food, Fashion & Tools in 1 Tap',
    titleHi: 'राशन, ताज़ा खाना, कपड़े और टूल्स — सिर्फ़ 1 टैप में',
    subtitleEn: 'Pay easily with Cash on Delivery or UPI when your order reaches your door.',
    subtitleHi: 'सामान घर पहुँचने पर Cash या UPI से आसानी से भुगतान करें।',
    image: '/src/assets/images/brand_hero_marketplace_1795840803226.jpg',
    imageAlt: 'BIR shopping and doorstep delivery',
    primaryEn: 'Open Shop',
    primaryHi: 'दुकान खोलें',
    primaryTarget: 'shop',
    secondaryEn: 'Book a Ride',
    secondaryHi: 'राइड बुक करें',
    secondaryTarget: 'ride',
  },
  {
    id: 'bir_book_ride',
    kickerEn: 'Instant Local & City Travel',
    kickerHi: 'तुरंत सवारी बुकिंग',
    titleEn: 'Book Bike, Auto, Cab & Pickup Tempo in 1 Tap',
    titleHi: 'बाइक, ऑटो, कैब और पिकअप टेम्पो — 1 टैप में बुक करें',
    subtitleEn: 'See clear upfront fare estimates, share a 4-digit Start OTP, and pay by Cash or UPI.',
    subtitleHi: 'पहले से साफ़ किराया देखें, 4-अंकों के स्टार्ट OTP से सुरक्षित सफ़र करें।',
    image: '/src/assets/images/bir_ride_vehicles_1796296787942.jpg',
    imageAlt: 'BIR Ride Booking for Bike Auto and Cab',
    primaryEn: 'Book Ride Now',
    primaryHi: 'अभी राइड बुक करें',
    primaryTarget: 'ride',
    secondaryEn: 'Browse Services',
    secondaryHi: 'सेवाएँ देखें',
    secondaryTarget: 'categories',
  },
  {
    id: 'bir_home_repair',
    kickerEn: 'Verified Local Helpers',
    kickerHi: 'सत्यापित स्थानीय कारीगर',
    titleEn: 'Book Electricians, Plumbers & AC Technicians',
    titleHi: 'इलेक्ट्रीशियन, प्लंबर और एसी मैकेनिक तुरंत बुक करें',
    subtitleEn: 'Clear starting prices before booking. No hidden charges.',
    subtitleHi: 'बुकिंग से पहले साफ़ दाम देखें। कोई छुपा चार्ज नहीं।',
    image: '/src/assets/images/hero_home_services_1796036031880.jpg',
    imageAlt: 'Verified home repair electrician',
    primaryEn: 'Book Service',
    primaryHi: 'सेवा बुक करें',
    primaryTarget: 'categories',
    secondaryEn: 'See Workers',
    secondaryHi: 'कामगार देखें',
    secondaryTarget: 'workers',
  },
  {
    id: 'bir_tractors_jcb',
    kickerEn: 'Village & City Machinery',
    kickerHi: 'गाँव व शहर की मशीनरी',
    titleEn: 'Rent Tractors, JCB & Harvesters Nearby',
    titleHi: 'अपने पास ट्रैक्टर, JCB और हार्वेस्टर किराए पर लें',
    subtitleEn: 'Hourly, daily, or per-acre rates with experienced operators.',
    subtitleHi: 'घंटे, दिन या एकड़ के हिसाब से अनुभवी ऑपरेटर सहित बुक करें।',
    image: '/src/assets/images/hero_heavy_machinery_1796036032261.jpg',
    imageAlt: 'Tractor and JCB machinery rental',
    primaryEn: 'View Machines',
    primaryHi: 'मशीनें देखें',
    primaryTarget: 'machines',
    secondaryEn: 'Open Shop',
    secondaryHi: 'दुकान खोलें',
    secondaryTarget: 'shop',
  },
];

const QUICK_POPULAR_CHIPS = [
  { query: 'Electrician', labelEn: 'Electrician', labelHi: 'इलेक्ट्रीशियन' },
  { query: 'Plumber', labelEn: 'Plumber', labelHi: 'प्लंबर' },
  { query: 'Tractor', labelEn: 'Tractor', labelHi: 'ट्रैक्टर' },
  { query: 'AC Repair', labelEn: 'AC Repair', labelHi: 'एसी रिपेयर' },
  { query: 'Atta', labelEn: 'Grocery / Atta', labelHi: 'आटा / राशन' },
];

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface CompareEntry {
  uid: string;
  kind: 'service' | 'worker' | 'machine';
  id: string;
  title: string;
  provider: string;
  priceText: string;
  ratingText: string;
  locationText: string;
  availabilityText: string;
  verified: boolean;
  onBook: () => void;
}

interface ReviewItem {
  id: string;
  rating: number;
  comment: string;
  created_at: string;
  reviewer_name: string;
}

interface HomeViewProps {
  lang: string;
  uiMode?: 'simple' | 'smart';
  onToggleUiMode?: () => void;
  user: User | null;
  location: LocationSelection;
  categories: Category[];
  services: ServiceItem[];
  workers: WorkerListing[];
  machines: MachineListing[];
  offers: Advertisement[];
  shopProducts?: ShopProduct[];
  recentBookings: Booking[];
  savedServiceIds: string[];
  savedWorkerIds: string[];
  savedMachineIds: string[];
  recentlyViewed: RecentlyViewedItem[];
  catalogLoading?: boolean;
  catalogError?: string | null;
  onRetryCatalog?: () => void;
  referralDiscountDefault?: number;
  availableReferralDiscountCount?: number;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenLocationMap: () => void;
  onSelectHomeCategory: (catId: HomeCategoryId) => void;
  onOpenShopPreset: (opts: { subTab?: 'catalog' | 'custom' | 'orders'; category?: string; search?: string; customTitle?: string }) => void;
  onBookWorker: (w: WorkerListing, serviceTitle?: string) => void;
  onBookMachine: (m: MachineListing) => void;
  onBookService: (s: ServiceItem) => void;
  onToggleSave: (kind: 'worker' | 'machine' | 'service', id: string) => void;
  onTrackViewed: (item: RecentlyViewedItem) => void;
  onClearRecentlyViewed: () => void;
  onNavigate: (tab: string) => void;
  onOpenReferralSignup?: () => void;
}

const FALLBACK_IMAGE = '/src/assets/images/brand_hero_marketplace_1795840803226.jpg';
const RECENT_SEARCH_STORAGE_KEY = 'bir_recent_searches';

function SafeCardImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [imgSrc, setImgSrc] = useState(src || FALLBACK_IMAGE);

  useEffect(() => {
    setImgSrc(src || FALLBACK_IMAGE);
  }, [src]);

  return (
    <img
      src={imgSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (imgSrc !== FALLBACK_IMAGE) setImgSrc(FALLBACK_IMAGE);
      }}
      className={className}
    />
  );
}

function SectionSkeletonGrid() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
        >
          <div className="h-36 bg-slate-200/80 dark:bg-slate-800 bir-skeleton" />
          <div className="p-4 space-y-2.5">
            <div className="h-3 w-24 rounded bg-slate-200/80 dark:bg-slate-800 bir-skeleton" />
            <div className="h-4 w-3/4 rounded bg-slate-200/80 dark:bg-slate-800 bir-skeleton" />
            <div className="h-9 w-full rounded-xl bg-slate-200/80 dark:bg-slate-800 mt-3 bir-skeleton" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomeView({
  lang,
  uiMode = 'smart',
  onToggleUiMode,
  user,
  location,
  categories,
  services,
  workers,
  machines,
  offers,
  shopProducts = [],
  recentBookings,
  savedServiceIds,
  savedWorkerIds,
  savedMachineIds,
  recentlyViewed,
  catalogLoading = false,
  catalogError = null,
  onRetryCatalog,
  referralDiscountDefault = 100,
  availableReferralDiscountCount = 0,
  searchQuery,
  onSearchChange,
  onOpenLocationMap,
  onSelectHomeCategory,
  onOpenShopPreset,
  onBookWorker,
  onBookMachine,
  onBookService,
  onToggleSave,
  onTrackViewed,
  onClearRecentlyViewed,
  onNavigate,
  onOpenReferralSignup,
}: HomeViewProps) {
  const isHi = lang === 'hi';
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [listening, setListening] = useState(false);
  const [nearbyTab, setNearbyTab] = useState<'workers' | 'machines'>('workers');

  // Shared 1-tap Shopping Cart synced with ShopView and App bottom tab
  const [cart, setCart] = useState<Record<string, number>>(() => readStoredCart(user?.id));
  useEffect(() => {
    const sync = () => setCart(readStoredCart(user?.id));
    sync();
    window.addEventListener(BIR_CART_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(BIR_CART_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [user?.id]);

  const updateProductQty = (productId: string, delta: number) => {
    setCart((prev) => {
      const nextQty = (prev[productId] || 0) + delta;
      const next = { ...prev };
      if (nextQty <= 0) delete next[productId];
      else next[productId] = nextQty;
      writeStoredCart(user?.id, next);
      return next;
    });
  };

  const totalCartItems = countCartItems(cart);

  // Smart Search suggestions + recent searches
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_SEARCH_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
      return [];
    }
  });

  // Search Filters state
  const [filterType, setFilterType] = useState<'all' | 'products' | 'services' | 'workers' | 'machines'>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'recommended' | 'nearest' | 'price_low' | 'rating'>('recommended');
  const [showFilterBar, setShowFilterBar] = useState(false);

  // Price Comparison & Verified Reviews modals
  const [compareItems, setCompareItems] = useState<CompareEntry[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [reviewsTarget, setReviewsTarget] = useState<{
    kind: 'worker' | 'machine';
    id: string;
    title: string;
    ratingAvg: number;
    reviewCount: number;
  } | null>(null);
  const [reviewsList, setReviewsList] = useState<ReviewItem[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);

  const [uniExtra, setUniExtra] = useState<{
    shops: Array<{ id: string; shop_name: string; category: string; district: string; shop_image_url?: string }>;
    resale: Array<{ id: string; title: string; category: string; condition: string; price: number; district: string; photos_json: string }>;
  }>({ shops: [], resale: [] });

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setUniExtra({ shops: [], resale: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      apiRequest<{
        shops?: Array<{ id: string; shop_name: string; category: string; district: string; shop_image_url?: string }>;
        resale?: Array<{ id: string; title: string; category: string; condition: string; price: number; district: string; photos_json: string }>;
      }>(`/api/search/universal?q=${encodeURIComponent(q)}`)
        .then((res) => setUniExtra({ shops: res.shops || [], resale: res.resale || [] }))
        .catch(() => setUniExtra({ shops: [], resale: [] }));
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const recordRecentSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      try {
        localStorage.setItem(RECENT_SEARCH_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCH_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (heroPaused) return;
    const id = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 6500);
    return () => window.clearInterval(id);
  }, [heroPaused]);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => BrowserSpeechRecognition)
          | undefined
      : undefined;

  const handleVoiceSearch = () => {
    if (!SpeechRecognitionCtor || listening) return;
    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = isHi ? 'hi-IN' : 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setListening(true);
      recognition.onresult = (event) => {
        const spoken = event.results?.[0]?.[0]?.transcript?.trim();
        if (spoken) {
          onSearchChange(spoken);
          recordRecentSearch(spoken);
        }
      };
      recognition.onerror = () => setListening(false);
      recognition.onend = () => setListening(false);
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  const openReviewsModal = async (
    kind: 'worker' | 'machine',
    id: string,
    title: string,
    ratingAvg: number,
    reviewCount: number
  ) => {
    setReviewsTarget({ kind, id, title, ratingAvg, reviewCount });
    setReviewsLoading(true);
    try {
      const res = await apiRequest<{ reviews: ReviewItem[] }>(`/api/reviews/target/${kind}/${id}`);
      setReviewsList(res.reviews || []);
    } catch {
      setReviewsList([]);
    } finally {
      setReviewsLoading(false);
    }
  };

  const toggleCompare = (entry: CompareEntry) => {
    setCompareItems((prev) => {
      const exists = prev.some((x) => x.uid === entry.uid);
      if (exists) return prev.filter((x) => x.uid !== entry.uid);
      if (prev.length >= 4) return [...prev.slice(1), entry];
      return [...prev, entry];
    });
  };

  const matchesSearch = useMemo(() => {
    const raw = searchQuery.trim().toLowerCase();
    if (!raw) return () => true;
    const expanded = new Set<string>([raw]);
    for (const [alias, targets] of Object.entries(SEARCH_SYNONYMS)) {
      if (raw.includes(alias) || alias.includes(raw)) {
        targets.forEach((item) => expanded.add(item));
      }
    }
    return (text: string) => {
      const low = text.toLowerCase();
      for (const term of expanded) {
        if (low.includes(term)) return true;
      }
      return false;
    };
  }, [searchQuery]);

  const hasActiveQueryOrFilters =
    Boolean(searchQuery.trim()) || filterType !== 'all' || verifiedOnly || sortBy !== 'recommended';

  const liveSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out: Array<{ label: string; kindLabel: string; onSelect: () => void }> = [];
    const seen = new Set<string>();

    const pushItem = (label: string, kindLabel: string, onSelect: () => void) => {
      const key = label.toLowerCase();
      if (seen.has(key) || out.length >= 6) return;
      seen.add(key);
      out.push({ label, kindLabel, onSelect });
    };

    if (!q) {
      services
        .filter((s) => s.is_popular === 1)
        .slice(0, 3)
        .forEach((s) =>
          pushItem(s.name, isHi ? 'सेवा' : 'Service', () => {
            onSearchChange(s.name);
            recordRecentSearch(s.name);
            setSearchFocused(false);
          })
        );
      shopProducts
        .filter((p) => p.is_active === 1)
        .slice(0, 3)
        .forEach((p) =>
          pushItem(isHi && p.name_hi ? p.name_hi : p.name, isHi ? 'दुकान' : 'Shop', () => {
            recordRecentSearch(p.name);
            setSearchFocused(false);
            onOpenShopPreset({ subTab: 'catalog', category: p.category, search: p.name });
          })
        );
      return out;
    }

    if (/ride|bike|auto|cab|taxi|tempo|travel|sawari|राइड|बाइक|ऑटो|कैब|सवारी|गाड़ी/.test(q)) {
      pushItem(
        isHi ? 'बाइक, ऑटो या कैब राइड बुक करें' : 'Book a Ride — Bike, Auto, Cab & Tempo',
        t('rideTab', lang),
        () => {
          recordRecentSearch(searchQuery.trim());
          setSearchFocused(false);
          onNavigate('ride');
        }
      );
    }

    for (const s of services) {
      if (`${s.name} ${s.category_name}`.toLowerCase().includes(q)) {
        pushItem(s.name, isHi ? 'सेवा' : 'Service', () => {
          onSearchChange(s.name);
          recordRecentSearch(s.name);
          setSearchFocused(false);
        });
      }
    }
    for (const p of shopProducts) {
      if (p.is_active === 1 && `${p.name} ${p.name_hi} ${p.category}`.toLowerCase().includes(q)) {
        pushItem(isHi && p.name_hi ? p.name_hi : p.name, isHi ? 'दुकान' : 'Shop', () => {
          recordRecentSearch(p.name);
          setSearchFocused(false);
          onOpenShopPreset({ subTab: 'catalog', category: 'All', search: p.name });
        });
      }
    }
    for (const w of workers) {
      if (`${w.fullName} ${w.skills.join(' ')}`.toLowerCase().includes(q)) {
        pushItem(w.fullName, w.skills[0] || (isHi ? 'कामगार' : 'Worker'), () => {
          onSearchChange(w.fullName);
          recordRecentSearch(w.fullName);
          setSearchFocused(false);
        });
      }
    }
    for (const m of machines) {
      if (`${m.machineName} ${m.machineType}`.toLowerCase().includes(q)) {
        pushItem(m.machineName, isHi ? 'मशीन' : 'Machine', () => {
          onSearchChange(m.machineName);
          recordRecentSearch(m.machineName);
          setSearchFocused(false);
        });
      }
    }
    return out;
  }, [searchQuery, services, shopProducts, workers, machines, onSearchChange, onOpenShopPreset, onNavigate, lang, isHi]);

  const filteredProducts = useMemo(() => {
    const active = shopProducts.filter(
      (p) => p.is_active === 1 && matchesSearch(`${p.name} ${p.name_hi} ${p.category} ${p.description}`)
    );
    const sorted = [...active];
    sorted.sort((a, b) => (sortBy === 'price_low' ? a.price - b.price : a.sort_order - b.sort_order));
    return sorted;
  }, [shopProducts, sortBy, matchesSearch]);

  const filteredServices = useMemo(() => {
    const list = services.filter((s) => {
      if (verifiedOnly && (s.verified_providers_count || 0) === 0 && !s.top_provider_verified) return false;
      return matchesSearch(`${s.name} ${s.category_name} ${s.group_name} ${s.description}`);
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'price_low') return a.base_price_min - b.base_price_min;
      if (sortBy === 'rating')
        return (b.rating_avg || 0) - (a.rating_avg || 0) || (b.review_count || 0) - (a.review_count || 0);
      if (sortBy === 'nearest') return (a.nearest_distance_km ?? 99999) - (b.nearest_distance_km ?? 99999);
      return (b.is_popular || 0) - (a.is_popular || 0) || (b.active_providers_count || 0) - (a.active_providers_count || 0);
    });
    return sorted;
  }, [services, verifiedOnly, sortBy, matchesSearch]);

  const filteredWorkers = useMemo(() => {
    const list = workers.filter((w) => {
      if (verifiedOnly && w.verificationStatus !== 'verified') return false;
      return matchesSearch(`${w.fullName} ${w.bio} ${w.skills.join(' ')} ${w.district} ${w.state} ${w.village}`);
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'price_low') return a.hourlyRate - b.hourlyRate;
      if (sortBy === 'rating')
        return b.ratingAvg - a.ratingAvg || b.reviewCount - a.reviewCount || b.completedJobs - a.completedJobs;
      if (sortBy === 'nearest') return (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999);
      return (
        (b.verificationStatus === 'verified' ? 1 : 0) - (a.verificationStatus === 'verified' ? 1 : 0) ||
        b.ratingAvg - a.ratingAvg
      );
    });
    return sorted;
  }, [workers, verifiedOnly, sortBy, matchesSearch]);

  const filteredMachines = useMemo(() => {
    const list = machines.filter((m) => {
      if (verifiedOnly && m.ownerVerified !== 'verified') return false;
      return matchesSearch(`${m.machineName} ${m.machineType} ${m.businessName} ${m.description} ${m.district} ${m.state}`);
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'price_low') return a.hourlyRate - b.hourlyRate;
      if (sortBy === 'rating') return b.ratingAvg - a.ratingAvg || b.reviewCount - a.reviewCount;
      if (sortBy === 'nearest') return (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999);
      return (
        (b.ownerVerified === 'verified' ? 1 : 0) - (a.ownerVerified === 'verified' ? 1 : 0) ||
        b.ratingAvg - a.ratingAvg
      );
    });
    return sorted;
  }, [machines, verifiedOnly, sortBy, matchesSearch]);

  // Curated Home Sections (4 clean sections)
  const popularHomeServices = useMemo(() => {
    const bookedCategories = new Set(recentBookings.map((b) => b.category_id).filter(Boolean));
    return [...services]
      .sort((a, b) => {
        const aBooked = bookedCategories.has(a.category_id) ? 1 : 0;
        const bBooked = bookedCategories.has(b.category_id) ? 1 : 0;
        if (aBooked !== bBooked) return bBooked - aBooked;
        const da = a.nearest_distance_km ?? 99999;
        const db = b.nearest_distance_km ?? 99999;
        if (da !== db) return da - db;
        return (b.is_popular || 0) - (a.is_popular || 0) || (b.rating_avg || 0) - (a.rating_avg || 0);
      })
      .slice(0, 4);
  }, [services, recentBookings]);

  const featuredProducts = useMemo(() => {
    const active = shopProducts
      .filter((p) => p.is_active === 1)
      .sort((a, b) => a.sort_order - b.sort_order);
    const chosen: ShopProduct[] = [];
    const preferredOrder = ['Kirana & Groceries', 'Food & Tiffin', 'Fashion & Apparel', 'Electrical & Tools'];
    for (const cat of preferredOrder) {
      const match = active.find((p) => p.category === cat && !chosen.some((c) => c.id === p.id));
      if (match) chosen.push(match);
    }
    for (const item of active) {
      if (chosen.length >= 4) break;
      if (!chosen.some((c) => c.id === item.id)) chosen.push(item);
    }
    return chosen.slice(0, 4);
  }, [shopProducts]);

  const featuredWorkers = useMemo(() => filteredWorkers.slice(0, 4), [filteredWorkers]);
  const featuredMachines = useMemo(() => filteredMachines.slice(0, 4), [filteredMachines]);

  const activeSlide = HERO_SLIDES[heroIdx] || HERO_SLIDES[0];

  const handleBookServiceCard = (svc: ServiceItem) => {
    onTrackViewed({
      kind: 'service',
      id: svc.id,
      title: svc.name,
      subtitle: svc.top_provider_name || svc.category_name,
      priceLabel: `₹${svc.base_price_min}`,
      imageUrl: svc.image_url || FALLBACK_IMAGE,
      viewedAt: new Date().toISOString(),
    });
    onBookService(svc);
  };

  const handleBookWorkerCard = (w: WorkerListing, serviceTitle?: string) => {
    onTrackViewed({
      kind: 'worker',
      id: w.id,
      title: w.fullName,
      subtitle: w.skills.slice(0, 2).join(' · ') || `${w.district}, ${w.state}`,
      priceLabel: `₹${w.hourlyRate}/hr`,
      imageUrl: w.avatarUrl || FALLBACK_IMAGE,
      viewedAt: new Date().toISOString(),
    });
    onBookWorker(w, serviceTitle);
  };

  const handleBookMachineCard = (m: MachineListing) => {
    onTrackViewed({
      kind: 'machine',
      id: m.id,
      title: m.machineName,
      subtitle: m.businessName || m.machineType,
      priceLabel: `₹${m.hourlyRate}/hr`,
      imageUrl: m.photos[0] || '/src/assets/images/cat_machinery_jcb_1795840804918.jpg',
      viewedAt: new Date().toISOString(),
    });
    onBookMachine(m);
  };

  const handleOpenProductCard = (p: ShopProduct) => {
    onTrackViewed({
      kind: 'product',
      id: p.id,
      title: isHi && p.name_hi ? p.name_hi : p.name,
      subtitle: p.category,
      priceLabel: `₹${p.price}`,
      imageUrl: p.image_url || FALLBACK_IMAGE,
      viewedAt: new Date().toISOString(),
    });
    onOpenShopPreset({ subTab: 'catalog', category: p.category, search: p.name });
  };

  const renderServiceCard = (svc: ServiceItem) => {
    const isSaved = savedServiceIds.includes(svc.id);
    const compareUid = `service_${svc.id}`;
    const isCompared = compareItems.some((c) => c.uid === compareUid);
    const providerLabel = svc.top_provider_name || (isHi ? 'BIR सत्यापित नेटवर्क' : 'BIR Verified Network');
    const hasRating = (svc.review_count || 0) > 0;
    const ratingLabel = hasRating ? `${(svc.rating_avg || 0).toFixed(1)} (${svc.review_count})` : isHi ? 'नया' : 'New';
    const distanceLabel =
      svc.nearest_distance_km !== null && svc.nearest_distance_km !== undefined
        ? `${svc.nearest_distance_km} km`
        : svc.top_provider_location || (isHi ? 'पूरा भारत' : 'Pan-India');
    const availabilityLabel = svc.is_available_now
      ? isHi
        ? 'आज उपलब्ध'
        : 'Available today'
      : isHi
      ? 'बुकिंग के अनुसार'
      : 'By schedule';

    return (
      <article
        key={svc.id}
        className="group bir-card-hover rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between hover:border-blue-600/70 hover:shadow-md"
      >
        <div>
          <div className="relative h-36 bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <SafeCardImage
              src={svc.image_url}
              alt={svc.name}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-950/10 to-transparent pointer-events-none" />

            <button
              type="button"
              onClick={() => onToggleSave('service', svc.id)}
              aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
              className="bir-press absolute top-2.5 right-2.5 w-10 h-10 rounded-full bg-white/95 dark:bg-slate-900/95 flex items-center justify-center shadow-sm"
            >
              <Heart className={`w-4 h-4 ${isSaved ? 'text-rose-600 fill-rose-600' : 'text-slate-600 dark:text-slate-300'}`} />
            </button>

            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs font-semibold text-white">
              <span className="truncate">{svc.category_name}</span>
              {(svc.verified_providers_count || 0) > 0 && (
                <span className="inline-flex items-center gap-1 shrink-0 text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5" /> {t('verifiedBadge', lang)}
                </span>
              )}
            </div>
          </div>

          <div className="p-4 space-y-1.5">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white line-clamp-1">{svc.name}</h3>

            <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 truncate">
              <span className="font-medium truncate">{providerLabel}</span>
              {svc.top_provider_verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              {svc.top_provider_id && svc.top_provider_kind ? (
                <button
                  type="button"
                  onClick={() =>
                    openReviewsModal(
                      svc.top_provider_kind!,
                      svc.top_provider_id!,
                      `${svc.name} · ${providerLabel}`,
                      svc.rating_avg || 0,
                      svc.review_count || 0
                    )
                  }
                  className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200 hover:text-blue-600 tabular-nums"
                >
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                  {ratingLabel}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                  {ratingLabel}
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="truncate">{distanceLabel}</span>
            </div>

            <div className="flex items-baseline justify-between pt-1.5">
              <div className="tabular-nums">
                <span className="text-lg font-extrabold text-[#0B132B] dark:text-blue-300">₹{svc.base_price_min}</span>
                <span className="text-xs text-slate-500 dark:text-slate-400 ml-1">{svc.unit_label}</span>
              </div>
              <span
                className={`text-xs font-semibold ${
                  svc.is_available_now ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {availabilityLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="px-4 pb-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleBookServiceCard(svc)}
            className="bir-press flex-1 min-h-[46px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs"
          >
            {t('bookNow', lang)}
          </button>
          <button
            type="button"
            onClick={() =>
              toggleCompare({
                uid: compareUid,
                kind: 'service',
                id: svc.id,
                title: svc.name,
                provider: providerLabel,
                priceText: `₹${svc.base_price_min} – ₹${svc.base_price_max} ${svc.unit_label}`,
                ratingText: ratingLabel,
                locationText: distanceLabel,
                availabilityText: availabilityLabel,
                verified: Boolean(svc.top_provider_verified || (svc.verified_providers_count || 0) > 0),
                onBook: () => handleBookServiceCard(svc),
              })
            }
            aria-label={t('compare', lang)}
            title={t('compare', lang)}
            className={`bir-press min-h-[46px] min-w-[46px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center ${
              isCompared
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-600'
            }`}
          >
            <Scale className="w-4 h-4" />
          </button>
        </div>
      </article>
    );
  };

  const renderProductCard = (p: ShopProduct) => {
    const qty = cart[p.id] || 0;
    const discountPct = p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0;
    const displayName = isHi && p.name_hi ? p.name_hi : p.name;
    return (
      <article
        key={p.id}
        className="group bir-card-hover rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between hover:border-blue-600/70 hover:shadow-md"
      >
        <button
          type="button"
          onClick={() => handleOpenProductCard(p)}
          className="text-left focus:outline-none"
        >
          <div className="relative h-36 bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <SafeCardImage
              src={p.image_url}
              alt={displayName}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent pointer-events-none" />
            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs font-semibold text-white">
              <span className="truncate">{p.category}</span>
              {discountPct > 0 && <span className="text-emerald-300 shrink-0">{discountPct}% OFF</span>}
            </div>
          </div>

          <div className="p-4 pb-2 space-y-1">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white line-clamp-1">{displayName}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-1">
              {p.unit} · {p.description || (isHi ? 'तेज़ होम डिलीवरी' : 'Fast doorstep delivery')}
            </p>
            <div className="flex items-baseline gap-2 pt-1 tabular-nums">
              <span className="text-lg font-extrabold text-[#0B132B] dark:text-blue-300">₹{p.price}</span>
              {p.mrp > p.price && <span className="text-xs text-slate-400 line-through">₹{p.mrp}</span>}
            </div>
          </div>
        </button>

        <div className="px-4 pb-4 pt-2">
          {qty === 0 ? (
            <button
              type="button"
              onClick={() => updateProductQty(p.id, 1)}
              className="bir-press w-full min-h-[46px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" /> {t('addToCart', lang)}
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 min-h-[46px] px-2 rounded-xl border-2 border-blue-600 bg-blue-50 dark:bg-blue-950/50">
              <button
                type="button"
                onClick={() => updateProductQty(p.id, -1)}
                aria-label="Remove one"
                className="bir-press w-10 h-10 rounded-lg bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 flex items-center justify-center shadow-xs"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="text-sm font-extrabold text-blue-800 dark:text-blue-200 tabular-nums">
                {qty} {isHi ? 'कार्ट में' : 'in cart'}
              </span>
              <button
                type="button"
                onClick={() => updateProductQty(p.id, 1)}
                aria-label="Add one more"
                className="bir-press w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </article>
    );
  };

  const renderWorkerCard = (w: WorkerListing) => {
    const isSaved = savedWorkerIds.includes(w.id);
    const compareUid = `worker_${w.id}`;
    const isCompared = compareItems.some((c) => c.uid === compareUid);
    const ratingLabel = w.reviewCount > 0 ? `${w.ratingAvg.toFixed(1)} (${w.reviewCount})` : isHi ? 'नया' : 'New';
    const distanceLabel = w.distanceKm !== null ? `${w.distanceKm} km` : `${w.district}, ${w.state}`;
    const availabilityLabel = w.isAvailable ? (isHi ? 'आज उपलब्ध' : 'Available today') : isHi ? 'व्यस्त' : 'Busy';

    return (
      <article
        key={w.id}
        className="group bir-card-hover rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3 hover:border-blue-600/70 hover:shadow-md"
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <SafeCardImage
                src={w.avatarUrl}
                alt={w.fullName}
                className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">{w.fullName}</h3>
                  {w.verificationStatus === 'verified' && <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />}
                </div>
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400 truncate">
                  {w.skills.slice(0, 2).join(' · ') || (isHi ? 'अनुभवी कारीगर' : 'Skilled Helper')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onToggleSave('worker', w.id)}
              aria-label={isSaved ? 'Remove worker from wishlist' : 'Save worker to wishlist'}
              className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 hover:border-rose-400"
            >
              <Heart className={`w-4 h-4 ${isSaved ? 'text-rose-600 fill-rose-600' : 'text-slate-400'}`} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            <button
              type="button"
              onClick={() => openReviewsModal('worker', w.id, w.fullName, w.ratingAvg, w.reviewCount)}
              className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200 hover:text-blue-600 tabular-nums"
            >
              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
              {ratingLabel}
            </button>
            <span aria-hidden="true">·</span>
            <span className="truncate">{distanceLabel}</span>
          </div>

          <div className="flex items-baseline justify-between pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
            <div>
              <span className="text-lg font-extrabold text-[#0B132B] dark:text-blue-300">₹{w.hourlyRate}</span>
              <span className="text-xs text-slate-500">{t('perHour', lang)}</span>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 ml-1.5">
                · ₹{w.dailyRate}
                {t('perDay', lang)}
              </span>
            </div>
            <span className={`text-xs font-semibold ${w.isAvailable ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}`}>
              {availabilityLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleBookWorkerCard(w)}
            className="bir-press flex-1 min-h-[46px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs"
          >
            {t('bookNow', lang)}
          </button>
          <button
            type="button"
            onClick={() =>
              toggleCompare({
                uid: compareUid,
                kind: 'worker',
                id: w.id,
                title: w.skills.slice(0, 2).join(' & ') || 'Skilled Worker',
                provider: w.fullName,
                priceText: `₹${w.hourlyRate}/hr · ₹${w.dailyRate}/day`,
                ratingText: ratingLabel,
                locationText: distanceLabel,
                availabilityText: availabilityLabel,
                verified: w.verificationStatus === 'verified',
                onBook: () => handleBookWorkerCard(w),
              })
            }
            aria-label={t('compare', lang)}
            title={t('compare', lang)}
            className={`bir-press min-h-[46px] min-w-[46px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center ${
              isCompared
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-600'
            }`}
          >
            <Scale className="w-4 h-4" />
          </button>
        </div>
      </article>
    );
  };

  const renderMachineCard = (m: MachineListing) => {
    const isSaved = savedMachineIds.includes(m.id);
    const compareUid = `machine_${m.id}`;
    const isCompared = compareItems.some((c) => c.uid === compareUid);
    const ratingLabel = m.reviewCount > 0 ? `${m.ratingAvg.toFixed(1)} (${m.reviewCount})` : isHi ? 'नया' : 'New';
    const distanceLabel = m.distanceKm !== null ? `${m.distanceKm} km` : `${m.district}, ${m.state}`;
    const availabilityLabel =
      m.bookingStatus === 'available'
        ? isHi
          ? 'उपलब्ध'
          : 'Available'
        : m.bookingStatus === 'booked'
        ? isHi
          ? 'बुक'
          : 'Booked'
        : isHi
        ? 'मरम्मत'
        : 'Maintenance';

    return (
      <article
        key={m.id}
        className="group bir-card-hover rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between hover:border-blue-600/70 hover:shadow-md"
      >
        <div>
          <div className="relative h-36 bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <SafeCardImage
              src={m.photos[0] || '/src/assets/images/cat_machinery_jcb_1795840804918.jpg'}
              alt={m.machineName}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent pointer-events-none" />
            <button
              type="button"
              onClick={() => onToggleSave('machine', m.id)}
              aria-label={isSaved ? 'Remove machine from wishlist' : 'Save machine to wishlist'}
              className="bir-press absolute top-2.5 right-2.5 w-10 h-10 rounded-full bg-white/95 dark:bg-slate-900/95 flex items-center justify-center shadow-sm"
            >
              <Heart className={`w-4 h-4 ${isSaved ? 'text-rose-600 fill-rose-600' : 'text-slate-600 dark:text-slate-300'}`} />
            </button>
            <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs font-semibold text-white">
              <span className="truncate">{m.machineType}</span>
              <span>{m.operatorIncluded ? t('operatorIncluded', lang) : t('operatorExtra', lang)}</span>
            </div>
          </div>

          <div className="p-4 space-y-1.5">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white line-clamp-1">{m.machineName}</h3>
            <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 truncate">
              <span className="font-medium truncate">{m.businessName || m.ownerName}</span>
              {m.ownerVerified === 'verified' && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              <button
                type="button"
                onClick={() => openReviewsModal('machine', m.id, m.machineName, m.ratingAvg, m.reviewCount)}
                className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200 hover:text-blue-600 tabular-nums"
              >
                <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                {ratingLabel}
              </button>
              <span aria-hidden="true">·</span>
              <span className="truncate">{distanceLabel}</span>
            </div>
            <div className="flex items-baseline justify-between pt-1.5 tabular-nums">
              <div>
                <span className="text-lg font-extrabold text-[#0B132B] dark:text-blue-300">₹{m.hourlyRate}</span>
                <span className="text-xs text-slate-500">{t('perHour', lang)}</span>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 ml-1.5">
                  · ₹{m.dailyRate}
                  {t('perDay', lang)}
                </span>
              </div>
              <span className={`text-xs font-semibold ${m.bookingStatus === 'available' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}`}>
                {availabilityLabel}
              </span>
            </div>
          </div>
        </div>

        <div className="px-4 pb-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleBookMachineCard(m)}
            className="bir-press flex-1 min-h-[46px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-xs"
          >
            {t('bookNow', lang)}
          </button>
          <button
            type="button"
            onClick={() =>
              toggleCompare({
                uid: compareUid,
                kind: 'machine',
                id: m.id,
                title: m.machineName,
                provider: m.businessName || m.ownerName,
                priceText: `₹${m.hourlyRate}/hr · ₹${m.dailyRate}/day`,
                ratingText: ratingLabel,
                locationText: distanceLabel,
                availabilityText: availabilityLabel,
                verified: m.ownerVerified === 'verified',
                onBook: () => handleBookMachineCard(m),
              })
            }
            aria-label={t('compare', lang)}
            title={t('compare', lang)}
            className={`bir-press min-h-[46px] min-w-[46px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center ${
              isCompared
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-600'
            }`}
          >
            <Scale className="w-4 h-4" />
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Error Handling Banner */}
      {catalogError && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{catalogError}</span>
          </div>
          {onRetryCatalog && (
            <button
              type="button"
              onClick={onRetryCatalog}
              className="bir-press min-h-[44px] px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
            >
              <RefreshCw className="w-4 h-4" /> {isHi ? 'फिर से कोशिश करें' : 'Retry'}
            </button>
          )}
        </div>
      )}

      {/* 1. FLIPKART-STYLE PROMINENT SEARCH BAR + QUICK SEARCH CHIPS + AREA STRIP */}
      <section className="space-y-3" ref={searchWrapRef}>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <div className="relative flex items-center group">
              <Search className="w-5 h-5 text-blue-600 dark:text-blue-400 absolute left-4 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  setSearchFocused(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    recordRecentSearch(searchQuery);
                    setSearchFocused(false);
                  } else if (e.key === 'Escape') {
                    setSearchFocused(false);
                  }
                }}
                placeholder={t('searchPlaceholder', lang)}
                aria-label={t('searchPlaceholder', lang)}
                className="w-full min-h-[52px] pl-12 pr-24 rounded-2xl border-2 border-blue-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm sm:text-base text-slate-900 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              <div className="absolute right-2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label={t('clearText', lang)}
                    className="bir-press min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                {SpeechRecognitionCtor && (
                  <button
                    type="button"
                    onClick={handleVoiceSearch}
                    title={listening ? t('listeningNow', lang) : t('speakToSearch', lang)}
                    aria-label={t('speakToSearch', lang)}
                    className={`bir-press min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl ${
                      listening
                        ? 'bg-rose-600 text-white'
                        : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Mic className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>

            {/* Smart Search Suggestions & Recent Searches */}
            <AnimatePresence>
              {searchFocused && (recentSearches.length > 0 || liveSuggestions.length > 0) && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-3"
                >
                  {!searchQuery.trim() && recentSearches.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-bold text-slate-500 inline-flex items-center gap-1">
                          <History className="w-3.5 h-3.5" /> {isHi ? 'हाल की खोज' : 'Recent Searches'}
                        </span>
                        <button
                          type="button"
                          onClick={clearRecentSearches}
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          {t('clearText', lang)}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {recentSearches.map((term) => (
                          <button
                            key={term}
                            type="button"
                            onClick={() => {
                              onSearchChange(term);
                              setSearchFocused(false);
                            }}
                            className="bir-press min-h-[40px] px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5"
                          >
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>{term}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {liveSuggestions.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-1 text-xs font-bold text-slate-500 inline-flex items-center gap-1">
                        <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
                        <span>{searchQuery.trim() ? (isHi ? 'सुझाव' : 'Matching') : isHi ? 'लोकप्रिय खोज' : 'Trending'}</span>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {liveSuggestions.map((item) => (
                          <button
                            key={`${item.kindLabel}-${item.label}`}
                            type="button"
                            onClick={item.onSelect}
                            className="w-full min-h-[44px] px-2.5 py-2 rounded-xl hover:bg-blue-50/70 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left"
                          >
                            <span className="inline-flex items-center gap-2.5 min-w-0">
                              <Search className="w-4 h-4 text-slate-400 shrink-0" />
                              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {item.label}
                              </span>
                            </span>
                            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                              {item.kindLabel}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={() => setShowFilterBar((prev) => !prev)}
            className={`bir-press min-h-[52px] px-4 py-2 rounded-2xl border text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm whitespace-nowrap shrink-0 ${
              showFilterBar || hasActiveQueryOrFilters
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>{t('filtersLabel', lang)}</span>
          </button>
        </div>

        {/* Popular 1-tap Search Chips + Clear Area Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {QUICK_POPULAR_CHIPS.map((chip) => {
              const active = searchQuery.toLowerCase() === chip.query.toLowerCase();
              return (
                <button
                  key={chip.query}
                  type="button"
                  onClick={() => {
                    onSearchChange(active ? '' : chip.query);
                    if (!active) recordRecentSearch(chip.query);
                  }}
                  className={`bir-press min-h-[38px] px-3 py-1 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                  }`}
                >
                  {isHi ? chip.labelHi : chip.labelEn}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenLocationMap}
            className="bir-press min-h-[38px] px-3 py-1 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>
              {t('showingInArea', lang)} <strong className="text-slate-900 dark:text-white">{location.label || t('allIndia', lang)}</strong>
            </span>
            <span className="text-blue-600 dark:text-blue-400 font-bold underline">{t('changeArea', lang)}</span>
          </button>
        </div>

        {/* Filter Bar */}
        {(showFilterBar || hasActiveQueryOrFilters) && (
          <div className="bir-animate-in rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', t('allResults', lang)],
                  ['products', t('shop', lang)],
                  ['services', t('servicesTab', lang)],
                  ['workers', t('workers', lang)],
                  ['machines', t('machines', lang)],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterType(key)}
                  className={`bir-press min-h-[40px] px-3.5 py-1 rounded-xl text-xs font-bold transition-colors ${
                    filterType === key
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setVerifiedOnly((v) => !v)}
                className={`bir-press min-h-[40px] px-3.5 py-1 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors ${
                  verifiedOnly
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <ShieldCheck className="w-4 h-4" /> {t('verifiedOnly', lang)}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="home-sort-select" className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                {isHi ? 'क्रम:' : 'Sort:'}
              </label>
              <select
                id="home-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="recommended">{isHi ? 'पसंदीदा' : 'Recommended'}</option>
                <option value="nearest">{isHi ? 'सबसे पास' : 'Nearest First'}</option>
                <option value="price_low">{isHi ? 'कम दाम पहले' : 'Price: Low to High'}</option>
                <option value="rating">{isHi ? 'सबसे अच्छी रेटिंग' : 'Top Rated'}</option>
              </select>

              {hasActiveQueryOrFilters && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('');
                    setFilterType('all');
                    setVerifiedOnly(false);
                    setSortBy('recommended');
                  }}
                  className="min-h-[40px] px-3 rounded-xl text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {t('clearText', lang)}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Live Search Results Panel */}
      {hasActiveQueryOrFilters && (
        <section className="bir-animate-in rounded-3xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                {searchQuery.trim()
                  ? isHi
                    ? `"${searchQuery.trim()}" के परिणाम`
                    : `Results for "${searchQuery.trim()}"`
                  : isHi
                  ? 'फ़िल्टर किए गए परिणाम'
                  : 'Filtered Results'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isHi ? 'दुकान का सामान, सेवाएँ, कामगार व मशीनें' : 'Shop products, services, workers & machinery'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                setFilterType('all');
                setVerifiedOnly(false);
                setSortBy('recommended');
              }}
              className="bir-press min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
            >
              {t('clearText', lang)}
            </button>
          </div>

          {((filterType === 'all' || filterType === 'products') ? filteredProducts.length : 0) +
            ((filterType === 'all' || filterType === 'services') ? filteredServices.length : 0) +
            ((filterType === 'all' || filterType === 'workers') ? filteredWorkers.length : 0) +
            ((filterType === 'all' || filterType === 'machines') ? filteredMachines.length : 0) ===
          0 ? (
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 p-6 sm:p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t('noInstantMatches', lang)}</p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    onOpenShopPreset({
                      subTab: 'custom',
                      customTitle: searchQuery.trim() || (isHi ? 'कस्टम सामान या सेवा' : 'Custom Request'),
                    })
                  }
                  className="bir-press min-h-[46px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold"
                >
                  {t('orderAnything', lang)}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('');
                    setFilterType('all');
                    setVerifiedOnly(false);
                  }}
                  className="bir-press min-h-[46px] px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold"
                >
                  {t('viewAllLink', lang)}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {(filterType === 'all' || filterType === 'products') && filteredProducts.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {t('shop', lang)} ({filteredProducts.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {filteredProducts.slice(0, 4).map(renderProductCard)}
                  </div>
                </div>
              )}

              {(filterType === 'all' || filterType === 'services') && filteredServices.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {t('servicesTab', lang)} ({filteredServices.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {filteredServices.slice(0, 8).map(renderServiceCard)}
                  </div>
                </div>
              )}

              {(filterType === 'all' || filterType === 'workers') && filteredWorkers.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {t('workers', lang)} ({filteredWorkers.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {filteredWorkers.slice(0, 4).map(renderWorkerCard)}
                  </div>
                </div>
              )}

              {(filterType === 'all' || filterType === 'machines') && filteredMachines.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {t('machines', lang)} ({filteredMachines.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {filteredMachines.slice(0, 4).map(renderMachineCard)}
                  </div>
                </div>
              )}

              {filterType === 'all' && uniExtra.shops.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {isHi ? 'स्थानीय दुकानें' : 'Local Shops'} ({uniExtra.shops.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {uniExtra.shops.slice(0, 4).map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => onNavigate('local_market')}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center gap-3 text-left hover:border-blue-600"
                      >
                        <SafeCardImage
                          src={sh.shop_image_url || '/src/assets/images/bir_kirana_groceries_1796296787299.jpg'}
                          alt={sh.shop_name}
                          className="w-12 h-12 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold truncate">{sh.shop_name}</div>
                          <div className="text-xs text-slate-500 truncate">{sh.category} · {sh.district}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {filterType === 'all' && uniExtra.resale.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {isHi ? 'रीसेल व पुराना सामान' : 'Resale Market'} ({uniExtra.resale.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {uniExtra.resale.slice(0, 4).map((rs) => (
                      <button
                        key={rs.id}
                        type="button"
                        onClick={() => onNavigate('resale')}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center gap-3 text-left hover:border-blue-600"
                      >
                        <SafeCardImage
                          src={(() => {
                            try {
                              const arr = JSON.parse(rs.photos_json || '[]');
                              return arr[0] || '/src/assets/images/bir_resale_electronics_1796296789058.jpg';
                            } catch {
                              return '/src/assets/images/bir_resale_electronics_1796296789058.jpg';
                            }
                          })()}
                          alt={rs.title}
                          className="w-12 h-12 rounded-xl object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold truncate">{rs.title}</div>
                          <div className="text-xs font-mono-num font-bold text-blue-700 dark:text-blue-400">₹{rs.price} · {rs.condition}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* EASY VIEW: LARGE CLEAR 1-TAP BUTTONS FOR FIRST-TIME USERS */}
      {uiMode === 'simple' && !hasActiveQueryOrFilters && (
        <section className="rounded-3xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900 p-5 sm:p-7 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0B132B] dark:text-white tracking-tight text-balance">
                {isHi ? 'आसान व्यू — बस 1 बटन दबाएँ' : 'Easy View — Tap Any Service'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                {isHi
                  ? 'बड़े साफ़ बटन, आसान भाषा और सीधा ऑर्डर या बुकिंग।'
                  : 'Clear big buttons designed for effortless one-tap booking.'}
              </p>
            </div>
            {onToggleUiMode && (
              <button
                type="button"
                onClick={onToggleUiMode}
                className="bir-press min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-blue-700 dark:text-blue-300 hover:border-blue-600"
              >
                {t('smartMode', lang)}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            {(
              [
                {
                  id: 'easy_shop',
                  title: isHi ? 'राशन व दुकान' : 'Shop & Kirana',
                  sub: isHi ? 'घर तक सामान' : 'Groceries & essentials',
                  Icon: ShoppingBag,
                  action: () => onSelectHomeCategory('shopping'),
                },
                {
                  id: 'easy_ride',
                  title: isHi ? 'बाइक / ऑटो / कैब' : 'Book a Ride',
                  sub: isHi ? 'सवारी तुरंत बुक करें' : 'Bike, Auto, Cab & Tempo',
                  Icon: CarFront,
                  action: () => onSelectHomeCategory('ride'),
                },
                {
                  id: 'easy_parcel',
                  title: isHi ? 'पार्सल भेजें' : 'Send Parcel',
                  sub: isHi ? 'सुरक्षित डिलीवरी' : 'Fast pickup & drop',
                  Icon: PackageCheck,
                  action: () => onNavigate('delivery'),
                },
                {
                  id: 'easy_repair',
                  title: isHi ? 'बिजली / प्लंबर / AC' : 'Home Repair',
                  sub: isHi ? 'सत्यापित कारीगर बुलाएँ' : 'Electrician, Plumber, AC',
                  Icon: Wrench,
                  action: () => onNavigate('categories'),
                },
                {
                  id: 'easy_workers',
                  title: isHi ? 'कामगार खोजें' : 'Hire Workers',
                  sub: isHi ? 'घंटे या दिन के हिसाब से' : 'Skilled helpers nearby',
                  Icon: Users,
                  action: () => onNavigate('workers'),
                },
                {
                  id: 'easy_machines',
                  title: isHi ? 'ट्रैक्टर / JCB' : 'Tractor & JCB',
                  sub: isHi ? 'खेत व निर्माण मशीनें' : 'Farm & heavy machines',
                  Icon: Tractor,
                  action: () => onNavigate('machines'),
                },
                {
                  id: 'easy_track',
                  title: isHi ? 'ऑर्डर ट्रैक करें' : 'Track Orders',
                  sub: isHi ? 'बुकिंग व पार्सल स्थिति' : 'Live order & parcel status',
                  Icon: MapPin,
                  action: () => onNavigate('one_track'),
                },
                {
                  id: 'easy_support',
                  title: isHi ? 'मदद / हेल्पलाइन' : '24x7 Support',
                  sub: isHi ? 'सीधी सहायता पाएँ' : 'Call or chat for help',
                  Icon: Headphones,
                  action: () => onNavigate('support'),
                },
              ] as const
            ).map((btn) => {
              const BtnIcon = btn.Icon;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={btn.action}
                  className="bir-press bir-card-hover min-h-[112px] p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 hover:bg-white dark:hover:bg-slate-900 hover:border-blue-600 text-left flex flex-col justify-between gap-3"
                >
                  <span className="w-10 h-10 rounded-xl bg-blue-600 text-white inline-flex items-center justify-center shrink-0">
                    <BtnIcon className="w-5 h-5" />
                  </span>
                  <div>
                    <div className="text-sm sm:text-base font-extrabold text-[#0B132B] dark:text-white leading-snug">
                      {btn.title}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 leading-snug mt-0.5">
                      {btn.sub}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('emergency')}
            className="bir-press w-full min-h-[56px] px-4 py-3 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/35 hover:border-red-500 text-left flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-red-600 text-white inline-flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-red-900 dark:text-red-200">
                  {isHi ? 'इमरजेंसी बाइक / कार मैकेनिक SOS' : 'Emergency Bike / Car Mechanic SOS'}
                </div>
                <div className="text-xs text-red-700 dark:text-red-300 truncate">
                  {isHi ? 'रास्ते में गाड़ी खराब? 1 क्लिक में नज़दीकी मैकेनिक बुलाएँ' : 'Roadside breakdown? Dispatch nearest verified mechanic in 1 tap'}
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-red-700 dark:text-red-300 shrink-0" />
          </button>
        </section>
      )}

      {/* 2. SPOTLIGHT HERO BANNER (SHOWN ABOVE CATEGORIES IN FULL VIEW FOR CALM HIERARCHY) */}
      {uiMode !== 'simple' && !hasActiveQueryOrFilters && (
        <section
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          className="relative rounded-3xl overflow-hidden border border-[#1E3A8A]/40 bg-gradient-to-br from-[#0B132B] via-[#12204A] to-[#172554] text-white shadow-md"
        >
          <div className="grid lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeSlide.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-3"
                >
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-300">
                    <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                    <span>{isHi ? activeSlide.kickerHi : activeSlide.kickerEn}</span>
                  </div>

                  <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white leading-tight text-balance">
                    {isHi ? activeSlide.titleHi : activeSlide.titleEn}
                  </h1>

                  <p className="text-sm sm:text-base text-slate-200 max-w-xl leading-relaxed">
                    {user
                      ? `${isHi ? 'नमस्ते' : 'Hi'} ${user.full_name.split(' ')[0]}, ${isHi ? activeSlide.subtitleHi : activeSlide.subtitleEn}`
                      : isHi
                      ? activeSlide.subtitleHi
                      : activeSlide.subtitleEn}
                  </p>
                </motion.div>
              </AnimatePresence>

              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate(activeSlide.primaryTarget)}
                    className="bir-press min-h-[48px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-extrabold inline-flex items-center gap-2 shadow-md shadow-blue-600/25 whitespace-nowrap shrink-0"
                  >
                    <span>{isHi ? activeSlide.primaryHi : activeSlide.primaryEn}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate(activeSlide.secondaryTarget)}
                    className="bir-press min-h-[48px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <span>{isHi ? activeSlide.secondaryHi : activeSlide.secondaryEn}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-2" role="tablist" aria-label="Featured Highlights">
                    {HERO_SLIDES.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setHeroIdx(idx)}
                        aria-label={`Slide ${idx + 1}`}
                        className={`h-2 rounded-full transition-all duration-200 ${
                          idx === heroIdx ? 'w-7 bg-blue-400' : 'w-2 bg-white/35 hover:bg-white/65'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHeroIdx((prev) => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
                      aria-label="Previous"
                      className="bir-press w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroIdx((prev) => (prev + 1) % HERO_SLIDES.length)}
                      aria-label="Next"
                      className="bir-press w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 relative min-h-[200px] sm:min-h-[250px] lg:min-h-full bg-[#0B132B] overflow-hidden">
              <SafeCardImage src={activeSlide.image} alt={activeSlide.imageAlt} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-l from-transparent via-transparent to-[#0B132B]/70 pointer-events-none" />
            </div>
          </div>
        </section>
      )}

      {/* 3. UNIFIED 8-CARD QUICK SERVICES GRID (CLEAN, UNCLUTTERED, 1-TAP ACCESS TO EVERYTHING) */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0B132B] dark:text-white">
            {t('quickNeedTitle', lang)}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('categories')}
            className="bir-press min-h-[40px] px-2.5 py-1 rounded-xl text-xs sm:text-sm font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            {isHi ? `सभी ${categories.length} सेवाएँ` : `All ${categories.length} Services`} <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 lg:grid-cols-8 gap-2.5 sm:gap-3">
          {(
            [
              {
                id: 'tile_shop',
                labelEn: 'Shop & Kirana',
                labelHi: 'दुकान व राशन',
                thumbImage: '/src/assets/images/bir_kirana_groceries_1796296787299.jpg',
                onClick: () => onSelectHomeCategory('shopping'),
              },
              {
                id: 'tile_rides',
                labelEn: 'Book Ride',
                labelHi: 'राइड बुक',
                thumbImage: '/src/assets/images/bir_ride_vehicles_1796296787942.jpg',
                onClick: () => onSelectHomeCategory('ride'),
              },
              {
                id: 'tile_parcel',
                labelEn: 'Send Parcel',
                labelHi: 'पार्सल भेजें',
                thumbImage: '/src/assets/images/bir_parcel_delivery_1796296789892.jpg',
                onClick: () => onNavigate('delivery'),
              },
              {
                id: 'tile_repairs',
                labelEn: 'Home Repair',
                labelHi: 'मरम्मत सेवा',
                thumbImage: '/src/assets/images/bir_repair_technician_1796296787609.jpg',
                onClick: () => onNavigate('categories'),
              },
              {
                id: 'tile_workers',
                labelEn: 'Workers',
                labelHi: 'कामगार',
                thumbImage: '/src/assets/images/worker_avatar_verified_1795840804965.jpg',
                onClick: () => onNavigate('workers'),
              },
              {
                id: 'tile_machines',
                labelEn: 'Tractor & JCB',
                labelHi: 'मशीनें',
                thumbImage: '/src/assets/images/cat_agriculture_tractor_1795840804093.jpg',
                onClick: () => onNavigate('machines'),
              },
              {
                id: 'tile_local_market',
                labelEn: 'Local Shops',
                labelHi: 'स्थानीय दुकानें',
                thumbImage: '/src/assets/images/food_biryani_thali_fresh_1796038760194.jpg',
                onClick: () => onNavigate('local_market'),
              },
              {
                id: 'tile_track',
                labelEn: 'Track Orders',
                labelHi: 'लाइव ट्रैक',
                thumbImage: '/src/assets/images/cat_home_construction_1795840803463.jpg',
                onClick: () => onNavigate('one_track'),
              },
            ] as const
          ).map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={tile.onClick}
              className="group bir-press min-h-[104px] sm:min-h-[116px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-2.5 flex flex-col items-center justify-center gap-2 hover:border-blue-600 hover:shadow-sm"
            >
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800">
                <SafeCardImage
                  src={tile.thumbImage}
                  alt={isHi ? tile.labelHi : tile.labelEn}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                />
              </div>
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 text-center leading-tight line-clamp-1">
                {isHi ? tile.labelHi : tile.labelEn}
              </span>
            </button>
          ))}
        </div>

        {/* Clean Secondary Shortcuts Strip (No Visual Clutter) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="font-semibold text-slate-500">{isHi ? 'अन्य सुविधाएँ:' : 'More on BIR:'}</span>
            <button
              type="button"
              onClick={() => onNavigate('emergency')}
              className="font-bold text-red-600 dark:text-red-400 hover:underline"
            >
              {isHi ? 'मैकेनिक SOS (बाइक/कार)' : 'Emergency Mechanic (Bike / Car)'}
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => onNavigate('resale')}
              className="font-bold text-blue-700 dark:text-blue-400 hover:underline"
            >
              {isHi ? 'पुराना सामान खरीदें/बेचें' : 'Buy & Sell Used'}
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => onNavigate('super_hub')}
              className="font-bold text-blue-700 dark:text-blue-400 hover:underline"
            >
              {isHi ? 'खर्च अनुमान व रिवॉर्ड्स' : 'Cost Estimator & Rewards'}
            </button>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => onOpenShopPreset({ subTab: 'custom', customTitle: '' })}
              className="font-bold text-blue-700 dark:text-blue-400 hover:underline"
            >
              {isHi ? 'कुछ भी मंगवाएं' : 'Order Anything'}
            </button>
          </div>
        </div>
      </section>

      {/* 4. POPULAR HOME SERVICES */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {t('popularServicesTitle', lang)}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{t('popularServicesSub', lang)}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('categories')}
            className="bir-press min-h-[42px] px-3 py-1 rounded-xl text-xs sm:text-sm font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            {t('viewAllLink', lang)} <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {catalogLoading && services.length === 0 ? (
          <SectionSkeletonGrid />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {popularHomeServices.map(renderServiceCard)}
          </div>
        )}
      </section>

      {/* 5. DAILY ESSENTIALS SHOP WITH 1-TAP ADD TO CART */}
      {featuredProducts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {t('shopDailyTitle', lang)}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{t('shopDailySub', lang)}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {totalCartItems > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenShopPreset({ subTab: 'catalog', category: 'All' })}
                  className="bir-press min-h-[42px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>
                    {t('viewCartCheckout', lang)} ({totalCartItems})
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenShopPreset({ subTab: 'catalog', category: 'All' })}
                className="bir-press min-h-[42px] px-3 py-1 rounded-xl text-xs sm:text-sm font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
              >
                {t('browseShopCta', lang)} <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {featuredProducts.map(renderProductCard)}
          </div>
        </section>
      )}

      {/* 6. NEARBY WORKERS & MACHINES (SIMPLE 2-TAB SWITCHER) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {t('workersAndMachinesTitle', lang)}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{t('workersAndMachinesSub', lang)}</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
              <button
                type="button"
                onClick={() => setNearbyTab('workers')}
                className={`bir-press min-h-[40px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 ${
                  nearbyTab === 'workers' ? 'bg-blue-600 text-white' : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <Wrench className="w-4 h-4" /> {t('workers', lang)}
              </button>
              <button
                type="button"
                onClick={() => setNearbyTab('machines')}
                className={`bir-press min-h-[40px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 ${
                  nearbyTab === 'machines' ? 'bg-blue-600 text-white' : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <Tractor className="w-4 h-4" /> {t('machines', lang)}
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigate(nearbyTab)}
              className="bir-press min-h-[42px] px-3 py-1 rounded-xl text-xs sm:text-sm font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 whitespace-nowrap"
            >
              {t('viewAllLink', lang)} <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {catalogLoading && workers.length === 0 && machines.length === 0 ? (
          <SectionSkeletonGrid />
        ) : nearbyTab === 'workers' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {featuredWorkers.map(renderWorkerCard)}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {featuredMachines.map(renderMachineCard)}
          </div>
        )}
      </section>

      {/* RECENTLY VIEWED (ONLY WHEN NON-EMPTY) */}
      {recentlyViewed.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <History className="w-4 h-4 text-blue-600" /> {t('recentlyViewed', lang)}
            </h2>
            <button
              type="button"
              onClick={onClearRecentlyViewed}
              className="min-h-[36px] px-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              {t('clearText', lang)}
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {recentlyViewed.map((rv) => (
              <button
                key={`${rv.kind}-${rv.id}`}
                type="button"
                onClick={() => {
                  if (rv.kind === 'worker') {
                    const w = workers.find((x) => x.id === rv.id);
                    if (w) handleBookWorkerCard(w);
                    else onNavigate('workers');
                  } else if (rv.kind === 'machine') {
                    const m = machines.find((x) => x.id === rv.id);
                    if (m) handleBookMachineCard(m);
                    else onNavigate('machines');
                  } else if (rv.kind === 'product') {
                    const p = shopProducts.find((x) => x.id === rv.id);
                    if (p) handleOpenProductCard(p);
                    else onNavigate('shop');
                  } else {
                    const s = services.find((x) => x.id === rv.id);
                    if (s) handleBookServiceCard(s);
                    else onNavigate('categories');
                  }
                }}
                className="bir-press min-w-[230px] max-w-[240px] shrink-0 text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center gap-3 hover:border-blue-600"
              >
                <SafeCardImage src={rv.imageUrl} alt={rv.title} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{rv.title}</div>
                  <div className="text-xs text-slate-500 truncate">{rv.subtitle}</div>
                  <div className="text-xs font-extrabold text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
                    {rv.priceLabel}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* HOW BIR WORKS IN 3 EASY STEPS + HELP & REWARDS STRIP */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0B132B] dark:text-white">
            {t('howItWorksTitle', lang)}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {(offers[0] || !user || availableReferralDiscountCount > 0) && (
              <button
                type="button"
                onClick={() => (user ? onNavigate('account') : onOpenReferralSignup?.())}
                className="bir-press min-h-[42px] px-4 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Gift className="w-4 h-4" />
                <span>
                  {availableReferralDiscountCount > 0
                    ? isHi
                      ? `${availableReferralDiscountCount} इनाम तैयार`
                      : `${availableReferralDiscountCount} Reward Ready`
                    : isHi
                    ? `₹${referralDiscountDefault} की छूट पाएं`
                    : `Get ₹${referralDiscountDefault} First-Order Reward`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('support')}
              className="bir-press min-h-[42px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 hover:border-blue-500"
            >
              <Headphones className="w-4 h-4 text-blue-600" /> {t('getHelpBtn', lang)}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200/80 dark:divide-slate-800">
          {[
            { title: t('step1Title', lang), desc: t('step1Desc', lang) },
            { title: t('step2Title', lang), desc: t('step2Desc', lang) },
            { title: t('step3Title', lang), desc: t('step3Desc', lang) },
          ].map((step, idx) => (
            <div
              key={step.title}
              className={`py-3 md:py-0 ${idx === 0 ? 'md:pr-6' : idx === 1 ? 'md:px-6' : 'md:pl-6'} space-y-1.5`}
            >
              <div className="text-sm sm:text-base font-extrabold text-blue-700 dark:text-blue-400">{step.title}</div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Sticky Price Comparison Bar when 1+ items selected */}
      {compareItems.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-5 right-4 z-40">
          <button
            type="button"
            onClick={() => setCompareOpen(true)}
            className="bir-press bir-modal-in min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#0B132B] hover:bg-blue-700 text-white text-sm font-bold shadow-xl inline-flex items-center gap-2 border border-blue-500/40"
          >
            <Scale className="w-4 h-4 text-blue-400" />
            <span>
              {t('compareTitle', lang)} ({compareItems.length})
            </span>
          </button>
        </div>
      )}

      {/* Price Comparison Modal */}
      {compareOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bir-modal-in bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-4xl w-full max-h-[85vh] overflow-y-auto p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  {t('compareTitle', lang)}
                </h3>
                <p className="text-xs text-slate-500">
                  {isHi
                    ? 'रेटिंग, दूरी और दाम साथ-साथ देखें'
                    : 'Compare verified providers, ratings, distance, and prices side by side.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                aria-label="Close comparison"
                className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {compareItems.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                {isHi
                  ? 'तुलना करने के लिए किसी भी कार्ड पर तराज़ू बटन दबाएँ।'
                  : 'Tap the scale icon on any service, worker, or machine card to compare prices here.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 pr-4 font-semibold">{isHi ? 'सेवा / मशीन' : 'Listing'}</th>
                      <th className="py-2 pr-4 font-semibold">{isHi ? 'प्रदाता' : 'Provider'}</th>
                      <th className="py-2 pr-4 font-semibold">{isHi ? 'दर' : 'Rate'}</th>
                      <th className="py-2 pr-4 font-semibold">{isHi ? 'रेटिंग' : 'Rating'}</th>
                      <th className="py-2 pr-4 font-semibold">{isHi ? 'इलाका' : 'Location'}</th>
                      <th className="py-2 font-semibold text-right">{isHi ? 'कार्रवाई' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {compareItems.map((item) => (
                      <tr key={item.uid}>
                        <td className="py-3 pr-4 font-bold text-slate-900 dark:text-white">{item.title}</td>
                        <td className="py-3 pr-4 text-slate-700 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1">
                            {item.provider}
                            {item.verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />}
                          </span>
                        </td>
                        <td className="py-3 pr-4 font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">
                          {item.priceText}
                        </td>
                        <td className="py-3 pr-4 tabular-nums">{item.ratingText}</td>
                        <td className="py-3 pr-4">{item.locationText}</td>
                        <td className="py-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setCompareOpen(false);
                              item.onBook();
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold"
                          >
                            {t('bookNow', lang)}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompareItems((prev) => prev.filter((x) => x.uid !== item.uid))}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500"
                          >
                            {isHi ? 'हटाएँ' : 'Remove'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Customer Ratings & Reviews Modal */}
      {reviewsTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bir-modal-in bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-lg w-full max-h-[82vh] overflow-y-auto p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                  {reviewsTarget.title}
                </h3>
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                  <span className="font-bold text-slate-900 dark:text-white">
                    {reviewsTarget.reviewCount > 0 ? `${reviewsTarget.ratingAvg.toFixed(1)} / 5` : isHi ? 'नया' : 'New'}
                  </span>
                  <span>·</span>
                  <span>
                    {reviewsTarget.reviewCount} {isHi ? 'सत्यापित समीक्षाएँ' : 'verified reviews'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewsTarget(null)}
                aria-label="Close reviews"
                className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {reviewsLoading ? (
              <div className="py-8 text-center text-sm text-slate-500">{isHi ? 'समीक्षाएँ लोड हो रही हैं...' : 'Loading reviews...'}</div>
            ) : reviewsList.length === 0 ? (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 p-6 text-center space-y-1.5">
                <MessageSquareText className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  {isHi ? 'अभी कोई समीक्षा नहीं है' : 'No customer reviews submitted yet'}
                </p>
                <p className="text-xs text-slate-500">
                  {isHi ? 'काम पूरा होने के बाद ग्राहकों की रेटिंग यहाँ दिखती है।' : 'Verified customer ratings appear here after completed bookings.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {reviewsList.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">{r.reviewer_name}</span>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" /> {r.rating}
                      </span>
                    </div>
                    {r.comment && <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">{r.comment}</p>}
                    <div className="text-xs text-slate-400">{new Date(r.created_at).toLocaleDateString()}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
