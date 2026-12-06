import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  MapPin,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { BIR_CART_EVENT, countCartItems, readStoredCart, writeStoredCart } from '../lib/cart';
import { LocalMarketShop, LocationSelection, ShopProduct, User } from '../types';

interface LocalMarketViewProps {
  lang: string;
  user: User | null;
  location: LocationSelection;
  onOpenShopPreset: (preset: {
    subTab?: 'catalog' | 'custom' | 'orders';
    category?: string;
    search?: string;
    customTitle?: string;
  }) => void;
  onNavigate: (tab: string) => void;
}

const FALLBACK_SHOP_PHOTO = '/src/assets/images/bir_kirana_groceries_1796296787299.jpg';

export function LocalMarketView({
  lang,
  location,
  user,
  onOpenShopPreset,
  onNavigate,
}: LocalMarketViewProps) {
  const isHi = lang === 'hi';
  const [shops, setShops] = useState<LocalMarketShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Store catalog drawer
  const [activeShop, setActiveShop] = useState<LocalMarketShop | null>(null);
  const [shopCatalog, setShopCatalog] = useState<ShopProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  // Shared BIR cart sync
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

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) => {
      const nextQty = (prev[productId] || 0) + delta;
      const next = { ...prev };
      if (nextQty <= 0) delete next[productId];
      else next[productId] = nextQty;
      writeStoredCart(user?.id, next);
      return next;
    });
  };

  const loadShops = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (location.state) params.set('state', location.state);
      if (location.district) params.set('district', location.district);
      if (location.lat !== null && location.lng !== null) {
        params.set('lat', String(location.lat));
        params.set('lng', String(location.lng));
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiRequest<{ shops: LocalMarketShop[] }>(`/api/local-market${qs}`);
      setShops(res.shops || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load neighborhood shops.');
    } finally {
      setLoading(false);
    }
  }, [location.district, location.lat, location.lng, location.state]);

  useEffect(() => {
    loadShops();
  }, [loadShops]);

  const openStoreCatalog = async (shop: LocalMarketShop) => {
    setActiveShop(shop);
    setCatalogLoading(true);
    setShopCatalog([]);
    try {
      const res = await apiRequest<{ shop: LocalMarketShop; products: ShopProduct[] }>(
        `/api/local-market/${encodeURIComponent(shop.id)}`
      );
      setActiveShop(res.shop || shop);
      setShopCatalog(res.products || []);
    } catch {
      setShopCatalog([]);
    } finally {
      setCatalogLoading(false);
    }
  };

  const categories = useMemo(() => {
    const unique = Array.from(new Set(shops.map((s) => s.category).filter(Boolean)));
    return ['All', ...unique];
  }, [shops]);

  const filteredShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shops.filter((s) => {
      if (categoryFilter !== 'All' && s.category !== categoryFilter) return false;
      if (verifiedOnly && s.verification_status !== 'verified') return false;
      if (q) {
        const hay = `${s.shop_name} ${s.owner_name} ${s.category} ${s.description} ${s.district} ${s.village} ${s.pin_code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shops, categoryFilter, verifiedOnly, searchQuery]);

  const totalCartItems = countCartItems(cart);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="rounded-3xl bg-gradient-to-r from-[#0B132B] via-[#12204A] to-[#1D4ED8] text-white p-5 sm:p-7 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200">
              <Store className="w-4 h-4 text-blue-300" />
              <span>{isHi ? 'BIR स्थानीय बाज़ार' : 'BIR Local Market'}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              {isHi ? 'आपके आस-पास की भरोसेमंद दुकानें' : 'Neighborhood Shops & Local Stores'}
            </h1>
            <p className="text-xs sm:text-sm text-blue-100">
              {isHi
                ? 'सीधे पास की किराना, इलेक्ट्रॉनिक्स, हार्डवेयर और कृषि दुकानों से सामान चुनें व होम डिलीवरी पाएं।'
                : 'Browse verified local kirana, electronics, hardware, and farm supply stores near your PIN code.'}
            </p>
          </div>
          {totalCartItems > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="bir-press min-h-[46px] px-4 py-2.5 rounded-xl bg-white text-blue-800 text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-sm"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>
                {isHi ? 'कार्ट देखें' : 'View Cart'} ({totalCartItems})
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Search & Filter Row */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isHi ? 'दुकान का नाम, सामान या जिला खोजें...' : 'Search local shop, category, PIN code...'}
              className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => setVerifiedOnly((v) => !v)}
            className={`min-h-[44px] px-4 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap ${
              verifiedOnly
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{isHi ? 'केवल सत्यापित दुकानें' : 'Verified Stores Only'}</span>
          </button>
        </div>

        {categories.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                  categoryFilter === cat
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50'
                }`}
              >
                {cat === 'All' ? (isHi ? 'सभी दुकानें' : 'All Stores') : cat}
              </button>
            ))}
          </div>
        )}
      </section>

      {error && (
        <div className="p-4 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Stores Grid */}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="h-44 bg-slate-200/80 dark:bg-slate-800 bir-skeleton" />
              <div className="p-4 space-y-2">
                <div className="h-4 w-2/3 bg-slate-200/80 dark:bg-slate-800 rounded bir-skeleton" />
                <div className="h-3 w-1/2 bg-slate-200/80 dark:bg-slate-800 rounded bir-skeleton" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredShops.length === 0 ? (
        <div className="p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
          <Store className="w-10 h-10 text-blue-600 mx-auto" />
          <h2 className="font-display font-bold text-lg">
            {isHi ? 'अभी कोई मेल खाती स्थानीय दुकान नहीं मिली' : 'No matching neighborhood shops found'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            {isHi
              ? 'आप लोकल मार्केट से किसी भी चीज़ का कस्टम ऑर्डर भेज सकते हैं या फ़िल्टर हटाकर फिर से देख सकते हैं।'
              : 'Try clearing filters or send a Custom Shop Request for anything you need locally.'}
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCategoryFilter('All');
                setVerifiedOnly(false);
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
            >
              {isHi ? 'सभी दुकानें दिखाएँ' : 'Show All Stores'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('shop')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
            >
              {isHi ? 'BIR स्टोर देखें' : 'Browse BIR Store'}
            </button>
            <button
              type="button"
              onClick={() => onOpenShopPreset({ subTab: 'custom', customTitle: searchQuery.trim() })}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-blue-600 text-blue-700 dark:text-blue-400 text-xs font-bold"
            >
              {isHi ? 'कुछ भी मंगवाएं' : 'Order Anything Locally'}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredShops.map((shop) => {
            const shopImg = shop.shop_image_url || FALLBACK_SHOP_PHOTO;
            const ratingLabel = shop.review_count > 0 ? `${Number(shop.rating_avg || 0).toFixed(1)} (${shop.review_count})` : isHi ? 'नया स्टोर' : 'New Store';
            const placeText = [shop.village, shop.district, shop.state].filter(Boolean).join(', ');
            return (
              <article
                key={shop.id}
                className="group bir-card-hover rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="relative h-44 bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <img
                      src={shopImg}
                      alt={shop.shop_name}
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_SHOP_PHOTO;
                      }}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/15 to-transparent pointer-events-none" />
                    <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-xs font-semibold text-white">
                      <span className="truncate">{shop.category}</span>
                      {shop.verification_status === 'verified' && (
                        <span className="inline-flex items-center gap-1 text-emerald-300 shrink-0">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{isHi ? 'सत्यापित' : 'Verified'}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-display font-bold text-base text-slate-900 dark:text-white line-clamp-1">
                        {shop.shop_name}
                      </h2>
                      <span
                        className={`text-xs font-bold shrink-0 ${
                          shop.is_open === 1 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'
                        }`}
                      >
                        {shop.is_open === 1 ? (isHi ? 'खुला है' : 'Open Now') : isHi ? 'बंद है' : 'Closed'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                        {ratingLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {shop.active_products} {isHi ? 'सामान' : 'items'}
                      </span>
                      {shop.distanceKm !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                            {shop.distanceKm} km
                          </span>
                        </>
                      )}
                    </div>

                    {placeText && (
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-blue-600" />
                        <span className="truncate">{placeText}</span>
                      </div>
                    )}

                    {shop.sample_products && shop.sample_products.length > 0 && (
                      <div className="flex items-center gap-2 pt-1 overflow-hidden">
                        {shop.sample_products.slice(0, 3).map((sp) => (
                          <div
                            key={sp.id}
                            className="flex items-center gap-1.5 p-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 min-w-0 flex-1"
                          >
                            <img
                              src={sp.image_url || FALLBACK_SHOP_PHOTO}
                              alt={sp.name}
                              className="w-8 h-8 rounded-lg object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold truncate">{isHi && sp.name_hi ? sp.name_hi : sp.name}</div>
                              <div className="text-[11px] font-mono-num font-bold text-blue-700 dark:text-blue-400">₹{sp.price}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-4 pb-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openStoreCatalog(shop)}
                    className="bir-press flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>{isHi ? 'दुकान खोलें' : 'Shop This Store'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenShopPreset({
                        subTab: 'custom',
                        customTitle: `${shop.shop_name} — ${isHi ? 'सामान की लिस्ट' : 'Store List Order'}`,
                      })
                    }
                    className="bir-press min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    {isHi ? 'लिस्ट भेजें' : 'Custom List'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Store Catalog Drawer / Modal */}
      {activeShop && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-3xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-gradient-to-r from-[#0B132B] to-[#1D4ED8] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={activeShop.shop_image_url || FALLBACK_SHOP_PHOTO}
                  alt={activeShop.shop_name}
                  className="w-12 h-12 rounded-xl object-cover border border-white/25 shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-display font-bold text-base sm:text-lg truncate">{activeShop.shop_name}</h3>
                    {activeShop.verification_status === 'verified' && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-blue-100 truncate">
                    {activeShop.category} · {[activeShop.address, activeShop.district].filter(Boolean).join(', ')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveShop(null)}
                aria-label="Close store catalog"
                className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-white/15 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {catalogLoading ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  {isHi ? 'दुकान का सामान लोड हो रहा है...' : 'Loading store catalog...'}
                </div>
              ) : shopCatalog.length === 0 ? (
                <div className="p-8 rounded-2xl bg-slate-50 dark:bg-slate-950 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {isHi
                      ? 'इस दुकान ने अभी ऑनलाइन लिस्ट नहीं डाली है — आप सीधे अपनी लिस्ट भेज सकते हैं।'
                      : 'This store has no listed catalog items yet — send them your custom item list directly.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const title = `${activeShop.shop_name} — ${isHi ? 'मेरी लिस्ट' : 'Store List'}`;
                      setActiveShop(null);
                      onOpenShopPreset({ subTab: 'custom', customTitle: title });
                    }}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold"
                  >
                    {isHi ? 'कस्टम लिस्ट भेजें' : 'Send Custom Item List'}
                  </button>
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3">
                  {shopCatalog.map((item) => {
                    const qty = cart[item.id] || 0;
                    const displayName = isHi && item.name_hi ? item.name_hi : item.name;
                    return (
                      <div
                        key={item.id}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 flex items-center gap-3"
                      >
                        <img
                          src={item.image_url || FALLBACK_SHOP_PHOTO}
                          alt={displayName}
                          className="w-16 h-16 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-800"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{displayName}</div>
                          <div className="text-xs text-slate-500 truncate">{item.unit} · {item.category}</div>
                          <div className="flex items-baseline gap-1.5 tabular-nums">
                            <span className="text-sm font-extrabold text-blue-700 dark:text-blue-400">₹{item.price}</span>
                            {item.mrp > item.price && (
                              <span className="text-xs text-slate-400 line-through">₹{item.mrp}</span>
                            )}
                          </div>
                        </div>
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.id, 1)}
                            className="bir-press min-h-[40px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shrink-0"
                          >
                            {isHi ? 'जोड़ें' : 'Add'}
                          </button>
                        ) : (
                          <div className="flex items-center gap-1 rounded-xl bg-blue-600 text-white px-1.5 py-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, -1)}
                              aria-label="Decrease quantity"
                              className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="min-w-[20px] text-center text-xs font-bold tabular-nums">{qty}</span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, 1)}
                              aria-label="Increase quantity"
                              className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {totalCartItems > 0 && (
              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-3">
                <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                  {totalCartItems} {isHi ? 'सामान कार्ट में' : 'item(s) in cart'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveShop(null);
                    onNavigate('shop');
                  }}
                  className="bir-press min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-extrabold"
                >
                  {isHi ? 'चेकआउट पर जाएँ' : 'Go to Checkout'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
