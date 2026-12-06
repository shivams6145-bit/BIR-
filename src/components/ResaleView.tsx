import React, { useCallback, useEffect, useState } from 'react';
import {
  BellPlus,
  CheckCircle2,
  HandCoins,
  IndianRupee,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, uploadFileAsBase64 } from '../lib/api';
import { LocationSelection, ResaleListing, ResaleOffer, ResaleOrder, User } from '../types';

interface ResaleViewProps {
  lang: string;
  user: User | null;
  location: LocationSelection;
  onRequireAuth: () => void;
}

const RESALE_CATEGORIES = ['All', 'Electronics', 'Mobiles', 'Appliances', 'Vehicles', 'Tools & Farm', 'Furniture'];
const RESALE_CONDITIONS: Array<'Like New' | 'Good' | 'Fair' | 'For Parts'> = ['Like New', 'Good', 'Fair', 'For Parts'];
const FALLBACK_RESALE_IMG = '/src/assets/images/bir_resale_electronics_1796296789058.jpg';

export function ResaleView({ lang, user, location, onRequireAuth }: ResaleViewProps) {
  const isHi = lang === 'hi';

  const [subTab, setSubTab] = useState<'browse' | 'orders'>('browse');
  const [listings, setListings] = useState<ResaleListing[]>([]);
  const [orders, setOrders] = useState<ResaleOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Post Modal
  const [postOpen, setPostOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Mobiles');
  const [newCondition, setNewCondition] = useState<'Like New' | 'Good' | 'Fair' | 'For Parts'>('Good');
  const [newPrice, setNewPrice] = useState('');
  const [newNegotiable, setNewNegotiable] = useState(true);
  const [newDesc, setNewDesc] = useState('');
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [posting, setPosting] = useState(false);

  // Offer & Buy Modal
  const [selectedListing, setSelectedListing] = useState<ResaleListing | null>(null);
  const [listingOffers, setListingOffers] = useState<ResaleOffer[]>([]);
  const [offerPrice, setOfferPrice] = useState('');
  const [offerMsg, setOfferMsg] = useState('');
  const [buyAddress, setBuyAddress] = useState(
    [location.village, location.district, location.state].filter(Boolean).join(', ')
  );
  const [buyPayment, setBuyPayment] = useState<'cod' | 'upi' | 'razorpay'>('cod');
  const [busyAction, setBusyAction] = useState(false);

  const loadResale = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category !== 'All') qs.set('category', category);
      if (search.trim()) qs.set('q', search.trim());
      const [listRes, ordRes] = await Promise.all([
        apiRequest<{ listings: ResaleListing[] }>(`/api/resale/listings?${qs.toString()}`),
        user
          ? apiRequest<{ orders: ResaleOrder[] }>('/api/resale/orders').catch(() => ({ orders: [] }))
          : Promise.resolve({ orders: [] }),
      ]);
      setListings(listRes.listings || []);
      setOrders(ordRes.orders || []);
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load resale items.' });
    } finally {
      setLoading(false);
    }
  }, [category, search, user]);

  useEffect(() => {
    loadResale();
  }, [loadResale]);

  const openListingModal = async (item: ResaleListing) => {
    setSelectedListing(item);
    setOfferPrice(String(Math.max(100, Math.round(item.price * 0.9))));
    setOfferMsg('');
    if (user) {
      try {
        const res = await apiRequest<{ offers: ResaleOffer[] }>(`/api/resale/listings/${item.id}/offers`);
        setListingOffers(res.offers || []);
      } catch {
        setListingOffers([]);
      }
    } else {
      setListingOffers([]);
    }
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadFileAsBase64(file, 'resale');
      setNewPhotos((prev) => [...prev, url].slice(0, 4));
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Photo upload failed.' });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handlePostListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setPosting(true);
    setFeedback(null);
    try {
      await apiRequest('/api/resale/listings', {
        method: 'POST',
        body: {
          title: newTitle.trim(),
          category: newCategory,
          condition: newCondition,
          price: Number(newPrice),
          negotiable: newNegotiable,
          description: newDesc.trim(),
          photos: newPhotos,
          state: location.state,
          district: location.district,
          village: location.village,
          pinCode: location.pinCode,
        },
      });
      setPostOpen(false);
      setNewTitle('');
      setNewPrice('');
      setNewDesc('');
      setNewPhotos([]);
      setFeedback({
        kind: 'info',
        text: isHi ? 'आपका पुराना सामान BIR बाज़ार में लाइव हो गया है!' : 'Your used item is now live on BIR Resale Market!',
      });
      await loadResale();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to post item.' });
    } finally {
      setPosting(false);
    }
  };

  const handleSendOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!selectedListing) return;
    setBusyAction(true);
    try {
      await apiRequest(`/api/resale/listings/${selectedListing.id}/offers`, {
        method: 'POST',
        body: { offerPrice: Number(offerPrice), message: offerMsg.trim() },
      });
      setFeedback({ kind: 'info', text: isHi ? 'आपका ऑफ़र विक्रेता को भेज दिया गया।' : 'Your price offer was sent to the seller.' });
      const res = await apiRequest<{ offers: ResaleOffer[] }>(`/api/resale/listings/${selectedListing.id}/offers`);
      setListingOffers(res.offers || []);
      setOfferMsg('');
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not send offer.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRespondOffer = async (offerId: string, decision: 'accepted' | 'rejected') => {
    if (!selectedListing) return;
    setBusyAction(true);
    try {
      await apiRequest(`/api/resale/offers/${offerId}/respond`, {
        method: 'PATCH',
        body: { decision },
      });
      const res = await apiRequest<{ offers: ResaleOffer[] }>(`/api/resale/listings/${selectedListing.id}/offers`);
      setListingOffers(res.offers || []);
      setFeedback({
        kind: 'info',
        text: decision === 'accepted' ? 'Offer accepted! Buyer notified.' : 'Offer declined.',
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not respond to offer.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handlePlaceResaleOrder = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!selectedListing) return;
    if (buyAddress.trim().length < 5) {
      setFeedback({ kind: 'error', text: isHi ? 'कृपया सही डिलीवरी पता लिखें।' : 'Please enter a complete delivery address.' });
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiRequest<{ order: ResaleOrder }>('/api/resale/orders', {
        method: 'POST',
        body: {
          listingId: selectedListing.id,
          deliveryAddress: buyAddress.trim(),
          contactMobile: user.mobile,
          paymentMethod: buyPayment,
        },
      });
      setSelectedListing(null);
      setSubTab('orders');
      setFeedback({
        kind: 'info',
        text: isHi
          ? `रीसेल ऑर्डर ${res.order.order_code} बुक हो गया!`
          : `Resale order ${res.order.order_code} placed!`,
      });
      await loadResale();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not place resale order.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleAdvanceOrder = async (orderId: string, orderStatus: 'Confirmed' | 'Picked Up' | 'Delivered' | 'Cancelled') => {
    setBusyAction(true);
    try {
      await apiRequest(`/api/resale/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { orderStatus },
      });
      setFeedback({ kind: 'info', text: `Order updated to ${orderStatus}.` });
      await loadResale();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not update order.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddPriceWatch = async (item: ResaleListing) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await apiRequest('/api/price-watch', {
        method: 'POST',
        body: {
          targetType: 'resale',
          targetId: item.id,
          itemTitle: item.title,
          currentPrice: item.price,
          targetPrice: Math.max(100, Math.round(item.price * 0.9)),
        },
      });
      setFeedback({
        kind: 'info',
        text: isHi
          ? `प्राइस वॉच सेट हो गई: ₹${Math.round(item.price * 0.9)} होने पर अलर्ट मिलेगा।`
          : `Price Watch added! Alert set if "${item.title}" drops to ₹${Math.round(item.price * 0.9)}.`,
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not set Price Watch.' });
    }
  };

  const handleShareItem = async (item: ResaleListing) => {
    const shareText = `${item.title} — ₹${item.price} (${item.condition}) on BIR Resale Market`;
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, text: shareText, url: window.location.href });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${shareText} - ${window.location.href}`);
        setFeedback({ kind: 'info', text: isHi ? 'लिंक कॉपी हो गया!' : 'Listing link copied to clipboard.' });
      }
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <div className="space-y-6">
      {/* Photo Header */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B132B] via-[#12204A] to-[#1E3A8A] text-white p-5 sm:p-6 shadow-md border border-blue-900/40 flex flex-col md:flex-row items-center gap-5">
        <div className="w-full md:w-52 h-36 rounded-2xl overflow-hidden border border-white/15 shrink-0 bg-slate-900">
          <img
            src={FALLBACK_RESALE_IMG}
            alt={isHi ? 'BIR पुराना सामान बाज़ार' : 'BIR Verified Used Electronics & Goods'}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="flex-1 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-200">
            <ShieldCheck className="w-4 h-4" />
            <span>{isHi ? 'सत्यापित लोकल खरीदार व विक्रेता' : 'KYC-Badged Sellers · Safe Offer & Delivery'}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
            {isHi ? 'BIR पुराना सामान खरीदें और बेचें' : 'BIR Buy & Sell Used Market'}
          </h1>
          <p className="text-xs sm:text-sm text-blue-100 max-w-2xl">
            {isHi
              ? 'सेकंड-हैंड मोबाइल, लैपटॉप, फ्रिज, बाइक व खेती उपकरण सही दाम पर खरीदें या तुरंत बेचें।'
              : 'Browse inspected pre-owned phones, appliances, tools & vehicles near you, negotiate offers, or post your item free.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => (user ? setPostOpen(true) : onRequireAuth())}
          className="bir-press min-h-[48px] px-5 py-3 rounded-2xl bg-white text-blue-900 hover:bg-blue-50 text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{isHi ? 'सामान बेचें (फ़ोटो डालें)' : 'Sell Used Item'}</span>
        </button>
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

      {/* Sub-tabs & Search */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setSubTab('browse')}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-bold ${
                subTab === 'browse' ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {isHi ? 'सामान देखें' : 'Browse Market'} ({listings.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-bold ${
                subTab === 'orders' ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {isHi ? 'मेरे रीसेल ऑर्डर' : 'My Resale Orders'} ({orders.length})
            </button>
          </div>

          <div className="flex items-center gap-2 flex-1 max-w-md">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isHi ? 'फ़ोन, लैपटॉप, फ्रिज, बाइक खोजें...' : 'Search used phone, bike, fridge, tools...'}
                className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm"
              />
            </div>
            <button
              type="button"
              onClick={loadResale}
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {subTab === 'browse' && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {RESALE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap border ${
                  category === cat
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {subTab === 'browse' ? (
        loading ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {isHi ? 'पुराने सामान लोड हो रहे हैं...' : 'Loading resale items...'}
          </div>
        ) : listings.length === 0 ? (
          <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <Tag className="w-10 h-10 text-blue-600 mx-auto" />
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              {isHi ? 'अभी कोई पुराना सामान सूचीबद्ध नहीं है' : 'No used items match this filter yet'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {isHi
                ? 'अपना पुराना फ़ोन, लैपटॉप, वाहन या उपकरण फ़ोटो के साथ अभी लिस्ट करें।'
                : 'Be the first in your district to sell a used phone, appliance, tool, or bike safely with BIR.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-1">
              {(category !== 'All' || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setCategory('All');
                    setSearch('');
                  }}
                  className="min-h-[44px] px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {isHi ? 'सभी श्रेणियाँ देखें' : 'Show All Categories'}
                </button>
              )}
              <button
                type="button"
                onClick={() => (user ? setPostOpen(true) : onRequireAuth())}
                className="min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> {isHi ? 'पहला सामान डालें' : 'Post Resale Item'}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {listings.map((item) => (
              <article
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col justify-between hover:border-blue-600/70 transition-colors"
              >
                <div>
                  <div className="relative h-44 bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <img
                      src={item.photos?.[0] || FALLBACK_RESALE_IMG}
                      alt={item.title}
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_RESALE_IMG;
                      }}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-bold">
                      {item.condition}
                    </div>
                    {item.seller_verified && (
                      <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Verified
                      </div>
                    )}
                  </div>

                  <div className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display font-extrabold text-base text-slate-900 dark:text-white line-clamp-1">
                        {item.title}
                      </h3>
                      <div className="font-display font-extrabold text-lg tabular-nums text-blue-700 dark:text-blue-400 shrink-0">
                        ₹{item.price}
                      </div>
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {[item.district, item.state].filter(Boolean).join(', ') || 'India'} · {item.category}
                      </span>
                    </div>
                    {item.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{item.description}</p>
                    )}
                  </div>
                </div>

                <div className="p-4 pt-0 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openListingModal(item)}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold"
                  >
                    {item.seller_user_id === user?.id
                      ? isHi
                        ? 'ऑफ़र देखें'
                        : 'Manage / Offers'
                      : isHi
                        ? 'खरीदें या ऑफ़र दें'
                        : 'Buy / Make Offer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddPriceWatch(item)}
                    aria-label="Watch price drop"
                    title="Set Price Drop Alert"
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:border-blue-600"
                  >
                    <BellPlus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareItem(item)}
                    aria-label="Share listing"
                    title="Share item"
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:border-blue-600"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h2 className="font-display font-bold text-lg flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-blue-600" />
            <span>{isHi ? 'मेरे रीसेल ऑर्डर' : 'My Resale Orders'}</span>
          </h2>
          {!user ? (
            <div className="py-6 text-center space-y-2">
              <p className="text-xs text-slate-500">Sign in to view your resale purchases & sales.</p>
              <button type="button" onClick={onRequireAuth} className="min-h-[42px] px-5 rounded-xl bg-blue-600 text-white text-xs font-bold">
                Sign In
              </button>
            </div>
          ) : orders.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">No resale orders placed yet.</div>
          ) : (
            <div className="space-y-3">
              {orders.map((ord) => {
                const isSeller = ord.seller_user_id === user.id;
                return (
                  <div key={ord.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <div className="tabular-nums text-slate-500">{ord.order_code} · {ord.payment_method.toUpperCase()} ({ord.payment_status})</div>
                      <div className="font-display font-bold text-sm text-slate-900 dark:text-white">{ord.listing_title || ord.listing_id}</div>
                      <div className="text-slate-600 dark:text-slate-300">{ord.delivery_address}</div>
                    </div>
                    <div className="text-right space-y-2">
                      <div className="font-extrabold text-base tabular-nums">₹{ord.total_amount}</div>
                      <div className="flex flex-wrap gap-1.5 justify-end">
                        <span className="px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 text-[11px] font-bold">
                          {ord.order_status}
                        </span>
                        {isSeller && ord.order_status === 'Placed' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleAdvanceOrder(ord.id, 'Confirmed')}
                            className="px-3 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold"
                          >
                            Confirm Sale
                          </button>
                        )}
                        {isSeller && ord.order_status === 'Confirmed' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleAdvanceOrder(ord.id, 'Delivered')}
                            className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                          >
                            Mark Delivered
                          </button>
                        )}
                        {ord.order_status === 'Placed' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleAdvanceOrder(ord.id, 'Cancelled')}
                            className="px-3 py-1 rounded-lg border border-red-300 text-red-700 text-[11px] font-bold"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Post New Used Item Modal */}
      {postOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handlePostListing}
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-3.5 max-h-[92vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-extrabold text-lg">{isHi ? 'पुराना सामान बेचने के लिए डालें' : 'Post Used Item for Sale'}</h2>
              <button type="button" onClick={() => setPostOpen(false)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">{isHi ? 'सामान का नाम *' : 'Item Title *'}</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Samsung Galaxy A15 128GB, Kirloskar Water Pump"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {RESALE_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Condition</label>
                <select
                  value={newCondition}
                  onChange={(e) => setNewCondition(e.target.value as (typeof RESALE_CONDITIONS)[number])}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {RESALE_CONDITIONS.map((cond) => (
                    <option key={cond} value={cond}>{cond}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-bold mb-1">Price (₹) *</label>
                <input
                  type="number"
                  min={50}
                  required
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  placeholder="4500"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
                />
              </div>
              <label className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold cursor-pointer">
                <input type="checkbox" checked={newNegotiable} onChange={(e) => setNewNegotiable(e.target.checked)} />
                <span>Price Negotiable (Allow Offers)</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Description</label>
              <textarea
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Age, bill/warranty status, accessories included..."
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold">Upload Real Item Photo</label>
              <label className="min-h-[46px] px-4 rounded-xl border border-dashed border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 flex items-center justify-center gap-2 text-xs font-bold text-blue-700 dark:text-blue-300 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{uploadingPhoto ? 'Uploading...' : 'Select Photo (PNG / JPG / WebP)'}</span>
                <input type="file" accept="image/*" onChange={handleUploadPhoto} className="hidden" />
              </label>
              {newPhotos.length > 0 && (
                <div className="flex gap-2">
                  {newPhotos.map((p, idx) => (
                    <img key={idx} src={p} alt="Preview" className="w-16 h-16 rounded-xl object-cover border border-slate-200" />
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={posting}
              className="w-full min-h-[48px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold"
            >
              {posting ? 'Publishing...' : 'Publish Resale Listing'}
            </button>
          </form>
        </div>
      )}

      {/* Buy / Make Offer Modal */}
      {selectedListing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500">{selectedListing.category} · {selectedListing.condition}</div>
                <h2 className="font-display font-extrabold text-xl">{selectedListing.title}</h2>
                <div className="font-extrabold text-lg text-blue-700 dark:text-blue-400 tabular-nums mt-0.5 flex items-center">
                  <IndianRupee className="w-4 h-4" />{selectedListing.price}
                  <span className="text-xs text-slate-500 font-normal ml-2">(+ ₹40 local delivery)</span>
                </div>
              </div>
              <button type="button" onClick={() => setSelectedListing(null)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedListing.seller_user_id === user?.id ? (
              <div className="space-y-3">
                <h3 className="font-bold text-sm">Incoming Buyer Offers ({listingOffers.length})</h3>
                {listingOffers.length === 0 ? (
                  <p className="text-xs text-slate-500">No buyer offers received yet.</p>
                ) : (
                  <div className="space-y-2">
                    {listingOffers.map((off) => (
                      <div key={off.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-bold">{off.buyer_name || 'Buyer'} offered ₹{off.offer_price}</div>
                          {off.message && <div className="text-slate-500">{off.message}</div>}
                        </div>
                        {off.status === 'pending' ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => handleRespondOffer(off.id, 'accepted')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => handleRespondOffer(off.id, 'rejected')}
                              className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-bold"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold uppercase">{off.status}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {selectedListing.negotiable === 1 && (
                  <form onSubmit={handleSendOffer} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="text-xs font-bold flex items-center gap-1.5">
                      <HandCoins className="w-4 h-4 text-blue-600" />
                      <span>{isHi ? 'अपना दाम ऑफ़र करें' : 'Make a Negotiable Price Offer'}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={50}
                        required
                        value={offerPrice}
                        onChange={(e) => setOfferPrice(e.target.value)}
                        className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold tabular-nums"
                      />
                      <input
                        type="text"
                        value={offerMsg}
                        onChange={(e) => setOfferMsg(e.target.value)}
                        placeholder="Note to seller"
                        className="col-span-2 min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-blue-700 text-white text-xs font-bold"
                    >
                      Send Offer
                    </button>
                  </form>
                )}

                <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-2.5">
                  <div className="text-xs font-bold text-blue-900 dark:text-blue-200">
                    {isHi ? 'सीधा ऑर्डर करें (COD / UPI)' : 'Buy Now & Schedule Local Pickup'}
                  </div>
                  <input
                    type="text"
                    value={buyAddress}
                    onChange={(e) => setBuyAddress(e.target.value)}
                    placeholder="Your delivery address..."
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {(['cod', 'upi', 'razorpay'] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setBuyPayment(pm)}
                        className={`min-h-[38px] rounded-xl border text-xs font-bold ${
                          buyPayment === pm
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        {pm.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handlePlaceResaleOrder}
                    className="w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold"
                  >
                    {busyAction ? 'Placing Order...' : `Confirm Order (₹${selectedListing.price} + ₹40 Delivery)`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
