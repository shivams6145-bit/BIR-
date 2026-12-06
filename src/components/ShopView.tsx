import React, { useMemo, useState } from 'react';
import {
  ShoppingBag,
  ShoppingCart,
  Plus,
  Minus,
  Search,
  Sparkles,
  MapPin,
  Navigation,
  Truck,
  CheckCircle2,
  CreditCard,
  Smartphone,
  Banknote,
  Package,
  Clock,
  X,
  RefreshCw,
  Share2,
  Tag,
  Store,
  XCircle,
  RotateCcw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { BIR_CART_EVENT, getShopCartStorageKey, readStoredCart, writeStoredCart } from '../lib/cart';
import { AddressItem, LocationSelection, PublicConfig, ShopOrder, ShopProduct, User } from '../types';
import { RazorpaySandboxOrderSession, RazorpayTestModal } from './RazorpayTestModal';

interface ShopViewProps {
  lang: string;
  user: User | null;
  config: PublicConfig | null;
  location: LocationSelection;
  addresses: AddressItem[];
  products: ShopProduct[];
  orders: ShopOrder[];
  presetSubTab?: 'catalog' | 'custom' | 'orders';
  presetCategory?: string;
  presetSearch?: string;
  presetCustomTitle?: string;
  presetNonce?: number;
  onRefresh: () => Promise<void>;
  onRequireAuth: () => void;
}

let shopRazorpayPromise: Promise<boolean> | null = null;

function loadRazorpaySdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (shopRazorpayPromise) return shopRazorpayPromise;

  shopRazorpayPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => {
        shopRazorpayPromise = null;
        resolve(false);
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      shopRazorpayPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return shopRazorpayPromise;
}



export function ShopView({
  lang,
  user,
  config,
  location,
  addresses,
  products,
  orders,
  presetSubTab,
  presetCategory,
  presetSearch,
  presetCustomTitle,
  presetNonce,
  onRefresh,
  onRequireAuth,
}: ShopViewProps) {
  const isHi = lang === 'hi';
  const [subTab, setSubTab] = useState<'catalog' | 'custom' | 'orders'>(presetSubTab || 'catalog');
  const [search, setSearch] = useState(presetSearch || '');
  const [selectedCategory, setSelectedCategory] = useState(presetCategory || 'All');
  const [cart, setCart] = useState<Record<string, number>>(() => readStoredCart(user?.id));
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Delivery & Payment fields
  const defaultAddress = addresses.find((a) => a.is_default === 1)?.full_address || user?.address || '';
  const [deliveryAddress, setDeliveryAddress] = useState(defaultAddress);
  const [contactMobile, setContactMobile] = useState(user?.mobile || '');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: location.lat,
    lng: location.lng,
  });
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'upi' | 'razorpay'>('cod');

  React.useEffect(() => {
    const userCart = readStoredCart(user?.id);
    if (user?.id) {
      const guestKey = getShopCartStorageKey(null);
      const guestCart = readStoredCart(null);
      if (Object.keys(guestCart).length > 0) {
        const merged = { ...guestCart, ...userCart };
        try {
          localStorage.removeItem(guestKey);
        } catch {
          // ignore
        }
        setCart(merged);
        writeStoredCart(user.id, merged);
        return;
      }
    }
    setCart(userCart);
  }, [user?.id]);

  React.useEffect(() => {
    const onExternalCart = () => {
      setCart(readStoredCart(user?.id));
    };
    window.addEventListener(BIR_CART_EVENT, onExternalCart);
    return () => window.removeEventListener(BIR_CART_EVENT, onExternalCart);
  }, [user?.id]);

  React.useEffect(() => {
    if (!deliveryAddress && defaultAddress) {
      setDeliveryAddress(defaultAddress);
    }
  }, [deliveryAddress, defaultAddress]);

  React.useEffect(() => {
    if (!contactMobile && user?.mobile) {
      setContactMobile(user.mobile);
    }
  }, [contactMobile, user?.mobile]);

  // Custom "Order Anything" fields
  const [customTitle, setCustomTitle] = useState(presetCustomTitle || '');
  const [customDetails, setCustomDetails] = useState('');
  const [customBudget, setCustomBudget] = useState('');

  React.useEffect(() => {
    if (!presetNonce) return;
    if (presetSubTab) setSubTab(presetSubTab);
    if (presetCategory !== undefined) setSelectedCategory(presetCategory);
    if (presetSearch !== undefined) setSearch(presetSearch);
    if (presetCustomTitle !== undefined) setCustomTitle(presetCustomTitle);
  }, [presetNonce, presetSubTab, presetCategory, presetSearch, presetCustomTitle]);

  const [busy, setBusy] = useState(false);
  const [payOrderTarget, setPayOrderTarget] = useState<ShopOrder | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [returningOrderId, setReturningOrderId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discount: number; title: string } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [showGpsConsent, setShowGpsConsent] = useState(false);
  const [sandboxPaySession, setSandboxPaySession] = useState<RazorpaySandboxOrderSession | null>(null);

  const handleCancelOrder = async (orderId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/shop/orders/${orderId}/cancel`, {
        method: 'POST',
        body: { reason: cancelReason.trim() || (isHi ? 'ग्राहक द्वारा रद्द' : 'Cancelled by customer') },
      });
      setCancellingOrderId(null);
      setCancelReason('');
      setFeedback({
        kind: 'info',
        text: isHi ? 'ऑर्डर रद्द कर दिया गया और स्टॉक वापस जोड़ दिया गया।' : 'Order cancelled and item stock restored.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to cancel order.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRequestReturn = async (orderId: string) => {
    if (returnReason.trim().length < 4) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'कृपया वापसी / रिफंड का कारण लिखें (कम से कम 4 अक्षर)।' : 'Please enter a clear return/refund reason (minimum 4 characters).',
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/shop/orders/${orderId}/return-request`, {
        method: 'POST',
        body: { reason: returnReason.trim() },
      });
      setReturningOrderId(null);
      setReturnReason('');
      setFeedback({
        kind: 'info',
        text: isHi ? 'वापसी व रिफंड अनुरोध दुकानदार को भेज दिया गया है।' : 'Return & refund request submitted to the seller.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to request return.' });
    } finally {
      setBusy(false);
    }
  };

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return `${p.name} ${p.name_hi} ${p.category} ${p.description} ${p.seller_name || ''}`.toLowerCase().includes(q);
    });
  }, [products, selectedCategory, search]);

  const cartEntries = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, quantity]) => {
        const product = products.find((p) => p.id === productId);
        return product ? { product, quantity } : null;
      })
      .filter((x): x is { product: ShopProduct; quantity: number } => Boolean(x));
  }, [cart, products]);

  const cartCount = cartEntries.reduce((acc, item) => acc + item.quantity, 0);
  const cartSubtotal = cartEntries.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
  const deliveryFee = cartSubtotal === 0 ? 0 : cartSubtotal >= 499 ? 0 : 30;
  const couponDiscount = appliedCoupon ? Math.min(appliedCoupon.discount, cartSubtotal) : 0;
  const cartTotal = Math.max(0, cartSubtotal + deliveryFee - couponDiscount);

  const updateCartQty = (productId: string, delta: number, maxStock: number) => {
    setCart((prev) => {
      const next = Math.max(0, Math.min(maxStock, (prev[productId] || 0) + delta));
      let updated: Record<string, number>;
      if (next === 0) {
        updated = { ...prev };
        delete updated[productId];
      } else {
        updated = { ...prev, [productId]: next };
      }
      writeStoredCart(user?.id, updated);
      return updated;
    });
  };

  const handleApplyCoupon = async () => {
    const clean = couponInput.trim().toUpperCase();
    if (!clean) return;
    setCouponBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ valid: boolean; code: string; discount: number; title: string }>(
        '/api/coupons/validate',
        {
          method: 'POST',
          body: { code: clean, amount: cartSubtotal },
        }
      );
      setAppliedCoupon({ code: res.code, discount: res.discount, title: res.title });
      setFeedback({ kind: 'info', text: `Coupon ${res.code} applied! Saving ₹${res.discount}.` });
    } catch (err) {
      setAppliedCoupon(null);
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Coupon code not valid.' });
    } finally {
      setCouponBusy(false);
    }
  };

  const handleConfirmGps = () => {
    setShowGpsConsent(false);
    if (!navigator.geolocation) {
      setFeedback({ kind: 'error', text: isHi ? 'आपके ब्राउज़र में GPS उपलब्ध नहीं है।' : 'GPS is not supported on this browser.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setGpsCoords({ lat, lng });
        if (!deliveryAddress.trim()) {
          setDeliveryAddress(`GPS Location (${lat}, ${lng})${location.label && location.label !== 'All India' ? ` - ${location.label}` : ''}`);
        }
        setFeedback({ kind: 'info', text: isHi ? `GPS स्थान मिल गया (${lat}, ${lng})` : `GPS location captured (${lat}, ${lng})` });
      },
      () => {
        setFeedback({ kind: 'error', text: isHi ? 'कृपया लोकेशन अनुमति दें या पता टाइप करें।' : 'Please allow location permission or type your address.' });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const launchRazorpayForShopOrder = async (order: ShopOrder, preferredMethod: 'upi' | 'razorpay') => {
    setBusy(true);
    setFeedback(null);
    try {
      const rzpOrder = await apiRequest<{
        orderId: string;
        amount: number;
        currency: string;
        keyId: string;
        mode: 'test' | 'live';
        sandboxSimulated?: boolean;
      }>(`/api/shop/orders/${order.id}/razorpay/order`, {
        method: 'POST',
        body: { preferredMethod },
      });

      if (rzpOrder.sandboxSimulated || config?.razorpaySandboxSimulated) {
        setBusy(false);
        setSandboxPaySession({
          kind: 'shop_order',
          orderId: rzpOrder.orderId,
          amountPaise: rzpOrder.amount,
          keyId: rzpOrder.keyId,
          preferredMethod,
          title: `Shop Order ${order.order_code}`,
          subtitle: `₹${Math.round(rzpOrder.amount / 100)}`,
        });
        return;
      }

      const sdkLoaded = await loadRazorpaySdk();
      if (!sdkLoaded || !window.Razorpay) {
        setFeedback({
          kind: 'error',
          text: `Order ${rzpOrder.orderId} created, but Razorpay Checkout SDK could not load.`,
        });
        await onRefresh();
        return;
      }

      const rzp = new window.Razorpay({
        key: rzpOrder.keyId,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        name: 'BIR',
        description: `Shop Order ${order.order_code}`,
        order_id: rzpOrder.orderId,
        prefill: {
          name: user?.full_name || '',
          email: user?.email || '',
          contact: user?.mobile || order.contact_mobile || '',
        },
        config:
          preferredMethod === 'upi'
            ? {
                display: {
                  blocks: {
                    upi: { name: 'Pay via UPI Apps', instruments: [{ method: 'upi' }] },
                  },
                  sequence: ['block.upi'],
                  preferences: { show_default_blocks: true },
                },
              }
            : undefined,
        theme: { color: '#2563EB' },
        modal: {
          ondismiss: async () => {
            await apiRequest(`/api/shop/orders/${order.id}/razorpay/failed`, {
              method: 'POST',
              body: { orderId: rzpOrder.orderId, reason: 'Payment window closed before completion.' },
            }).catch(() => undefined);
            setBusy(false);
            await onRefresh();
          },
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          try {
            const verified = await apiRequest<{ order: ShopOrder }>(`/api/shop/orders/${order.id}/razorpay/verify`, {
              method: 'POST',
              body: {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                preferredMethod,
              },
            });
            setPayOrderTarget(null);
            setCheckoutOpen(false);
            setFeedback({
              kind: 'info',
              text: `Payment verified! Receipt ${verified.order.receipt_number}. Your order ${verified.order.order_code} is confirmed.`,
            });
            await onRefresh();
          } catch (err) {
            setFeedback({
              kind: 'error',
              text: err instanceof Error ? err.message : 'Payment signature verification failed.',
            });
          } finally {
            setBusy(false);
          }
        },
      });

      rzp.on('payment.failed', async (evt: Record<string, unknown>) => {
        const errInfo = (evt.error || {}) as { description?: string; metadata?: { payment_id?: string } };
        await apiRequest(`/api/shop/orders/${order.id}/razorpay/failed`, {
          method: 'POST',
          body: {
            orderId: rzpOrder.orderId,
            paymentId: errInfo.metadata?.payment_id,
            reason: errInfo.description || 'Payment failed at gateway.',
          },
        }).catch(() => undefined);
        setFeedback({ kind: 'error', text: errInfo.description || 'Payment failed. You can retry securely from My Shop Orders.' });
        setBusy(false);
        await onRefresh();
      });

      rzp.open();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not initiate online checkout.',
      });
      setBusy(false);
    }
  };

  const handlePlaceOrder = async (kind: 'catalog' | 'custom') => {
    if (!user) {
      onRequireAuth();
      return;
    }
    const addr = deliveryAddress.trim() || defaultAddress.trim();
    if (addr.length < 5) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'कृपया पूरा डिलीवरी पता लिखें या GPS बटन दबाएँ।' : 'Please enter your delivery address or tap Use My GPS.',
      });
      return;
    }
    if (kind === 'catalog' && cartEntries.length === 0) {
      setFeedback({ kind: 'error', text: isHi ? 'कार्ट खाली है। पहले कोई सामान जोड़ें।' : 'Add at least one item to your cart.' });
      return;
    }
    if (kind === 'custom' && customTitle.trim().length < 2) {
      setFeedback({ kind: 'error', text: isHi ? 'लिखें कि आपको क्या मंगवाना है।' : 'Write what item(s) you want delivered.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const budgetNum = Number(customBudget);
      const effectiveMethod =
        kind === 'custom' && (!Number.isFinite(budgetNum) || budgetNum <= 0) ? 'cod' : paymentMethod;

      const created = await apiRequest<{ order: ShopOrder }>('/api/shop/orders', {
        method: 'POST',
        body: {
          orderType: kind,
          items:
            kind === 'catalog'
              ? cartEntries.map((entry) => ({ productId: entry.product.id, quantity: entry.quantity }))
              : [],
          customItemTitle: kind === 'custom' ? customTitle.trim() : '',
          customItemDetails: kind === 'custom' ? customDetails.trim() : '',
          estimatedBudget: kind === 'custom' && Number.isFinite(budgetNum) && budgetNum > 0 ? budgetNum : 0,
          deliveryAddress: addr,
          state: location.state || user.state || '',
          district: location.district || user.district || '',
          pinCode: location.pinCode || user.pin_code || '',
          lat: gpsCoords.lat,
          lng: gpsCoords.lng,
          contactMobile: contactMobile.trim() || user.mobile || '',
          paymentMethod: effectiveMethod,
          couponCode: kind === 'catalog' && appliedCoupon ? appliedCoupon.code : undefined,
        },
      });

      if (kind === 'catalog') {
        setCart({});
        writeStoredCart(user.id, {});
        setAppliedCoupon(null);
        setCouponInput('');
      } else {
        setCustomTitle('');
        setCustomDetails('');
        setCustomBudget('');
      }
      setCheckoutOpen(false);
      await onRefresh();

      if (effectiveMethod === 'upi' || effectiveMethod === 'razorpay') {
        await launchRazorpayForShopOrder(created.order, effectiveMethod);
        setSubTab('orders');
        return;
      }

      setSubTab('orders');
      setFeedback({
        kind: 'info',
        text: isHi
          ? `ऑर्डर ${created.order.order_code} सफलतापूर्वक हो गया! आप "मेरे ऑर्डर" में स्टेटस देख सकते हैं।`
          : `Order ${created.order.order_code} placed successfully! Track live updates in My Shop Orders.`,
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Order failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Mode Tabs */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ShoppingBag className="w-6 h-6 text-emerald-600" />
              <span>{isHi ? 'शॉपिंग व कुछ भी मंगवाएं (Doorstep Delivery)' : 'Marketplace Shop & Order Anything'}</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {isHi
                ? 'किराना, हार्डवेयर, बिजली सामान, खेती बीज या कोई भी ज़रूरी चीज़ सीधे घर मंगवाएं — COD या UPI/Razorpay से भुगतान।'
                : 'Order groceries, tools, electrical/plumbing supplies, farm seeds, or request any custom item delivered to your doorstep.'}
            </p>
          </div>
          {cartCount > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  onRequireAuth();
                  return;
                }
                setCheckoutOpen(true);
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>
                {cartCount} {isHi ? 'सामान' : 'Items'} · ₹{cartTotal} ({isHi ? 'ऑर्डर करें' : 'Checkout'})
              </span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('catalog')}
            className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
              subTab === 'catalog'
                ? 'bg-white dark:bg-slate-950 text-blue-800 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            <span>{isHi ? 'दुकान सामान' : 'Browse Products'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('custom')}
            className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
              subTab === 'custom'
                ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>{isHi ? 'कुछ भी मंगवाएं' : 'Order Anything'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
              subTab === 'orders'
                ? 'bg-white dark:bg-slate-950 text-blue-800 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>
              {isHi ? 'मेरे ऑर्डर' : 'My Orders'} ({orders.length})
            </span>
          </button>
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-xl border text-xs sm:text-sm ${
              feedback.kind === 'error'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      {/* TAB 1: PRODUCT CATALOG */}
      {subTab === 'catalog' && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isHi ? 'आटा, तेल, एलईडी बल्ब, नल, खाद, बीज खोजें...' : 'Search atta, oil, LED bulb, tap, tools, seeds...'}
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setSubTab('custom')}
              className="min-h-[44px] px-4 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isHi ? 'सामान लिस्ट में नहीं? कुछ भी मंगवाएं' : "Can't find it? Request Any Item"}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                  selectedCategory === cat
                    ? 'bg-blue-800 border-blue-800 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
              <p className="text-sm text-slate-500">
                {isHi ? 'इस खोज से कोई सामान नहीं मिला। आप सीधे "कुछ भी मंगवाएं" फॉर्म से ऑर्डर कर सकते हैं!' : 'No listed item matched your search. You can still order anything via our Custom Request form!'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setCustomTitle(search);
                  setSubTab('custom');
                }}
                className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
              >
                {isHi ? `"${search || 'सामान'}" कस्टम ऑर्डर करें` : `Order "${search || 'Custom Item'}" Now`}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredProducts.map((product) => {
                const qty = cart[product.id] || 0;
                const discountPct =
                  product.mrp > product.price ? Math.round(((product.mrp - product.price) / product.mrp) * 100) : 0;
                return (
                  <div
                    key={product.id}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="h-36 w-full bg-slate-100 dark:bg-slate-800 relative overflow-hidden">
                        <img
                          src={product.image_url || '/src/assets/images/brand_hero_marketplace_1795840803226.jpg'}
                          alt={isHi && product.name_hi ? product.name_hi : product.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-lg bg-slate-900/80 text-white text-xs font-semibold">
                          {product.category}
                        </span>
                        {discountPct > 0 && (
                          <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">
                            {discountPct}% OFF
                          </span>
                        )}
                      </div>
                      <div className="p-4 space-y-1.5">
                        <h3 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white leading-snug">
                          {isHi && product.name_hi ? product.name_hi : product.name}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{product.description}</p>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                          <span className="font-semibold text-blue-700 dark:text-blue-400">{product.unit}</span>
                          {product.seller_name && (
                            <span className="inline-flex items-center gap-1 text-slate-500 truncate max-w-[160px]">
                              <Store className="w-3 h-3 shrink-0" />
                              <span className="truncate">{product.seller_name}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-display font-extrabold text-lg font-mono-num text-slate-900 dark:text-white">
                          ₹{product.price}
                          {product.mrp > product.price && (
                            <span className="ml-1.5 text-xs font-normal line-through text-slate-400">₹{product.mrp}</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {product.stock_qty > 0 ? (isHi ? 'उपलब्ध' : 'In stock') : isHi ? 'स्टॉक खत्म' : 'Out of stock'}
                        </div>
                      </div>

                      {qty === 0 ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label="Share product"
                            onClick={async () => {
                              const label = isHi && product.name_hi ? product.name_hi : product.name;
                              const shareText = `${label} — ₹${product.price} on BIR`;
                              try {
                                if (navigator.share) {
                                  await navigator.share({ title: label, text: shareText, url: window.location.href });
                                } else if (navigator.clipboard) {
                                  await navigator.clipboard.writeText(`${shareText} - ${window.location.href}`);
                                  setFeedback({ kind: 'info', text: isHi ? 'प्रोडक्ट लिंक कॉपी हो गया!' : 'Product link copied to share.' });
                                }
                              } catch {
                                // Share sheet cancelled
                              }
                            }}
                            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center hover:border-blue-600"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={product.stock_qty <= 0}
                            onClick={() => updateCartQty(product.id, 1, product.stock_qty)}
                            className="bir-press min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-1"
                          >
                            <Plus className="w-4 h-4" /> {isHi ? 'जोड़ें' : 'Add'}
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center rounded-xl border-2 border-blue-600 bg-blue-50 dark:bg-blue-950/50 overflow-hidden">
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() => updateCartQty(product.id, -1, product.stock_qty)}
                            className="min-h-[42px] min-w-[40px] px-3 text-blue-800 dark:text-blue-300 font-bold flex items-center justify-center"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="px-2.5 text-sm font-extrabold font-mono-num">{qty}</span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() => updateCartQty(product.id, 1, product.stock_qty)}
                            className="min-h-[42px] min-w-[40px] px-3 text-blue-800 dark:text-blue-300 font-bold flex items-center justify-center"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: ORDER ANYTHING CUSTOM */}
      {subTab === 'custom' && (
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 max-w-3xl">
          <div className="space-y-1">
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-600" />
              <span>{isHi ? 'कुछ भी मंगवाएं — लिखें और डिलीवरी पाएँ' : 'Order Anything You Need (Local Delivery Request)'}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              {isHi
                ? 'दवाइयाँ, किराना, हार्डवेयर पुर्जे, मोबाइल चार्जर, खाद-बीज या कोई भी सामान जो आपको बाज़ार से चाहिए — बस नाम लिखें!'
                : 'Need groceries, medicines, spare parts, hardware, farm supplies, or anything else? Describe it below and our team will deliver it.'}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isHi ? 'आपको क्या मंगवाना है? *' : 'What item(s) do you want? *'}
              </label>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder={isHi ? 'जैसे: 10 kg चावल + 1 लीटर सरसों तेल + 2 LED बल्ब' : 'e.g., 10 kg Rice + Submersible Starter + 2 LED Bulbs'}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isHi ? 'ब्रांड / मात्रा / दुकान का नाम (वैकल्पिक)' : 'Brand, quantity, store preference, or notes (optional)'}
              </label>
              <textarea
                rows={3}
                value={customDetails}
                onChange={(e) => setCustomDetails(e.target.value)}
                placeholder={isHi ? 'जैसे: बासमती चावल अच्छी क्वालिटी, दोपहर 4 बजे से पहले...' : 'Any specific brand, weight, urgent time, or nearby market name...'}
                className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isHi ? 'अनुमानित बजट (₹ — वैकल्पिक)' : 'Estimated Budget ₹ (optional)'}
              </label>
              <input
                type="number"
                min={0}
                value={customBudget}
                onChange={(e) => setCustomBudget(e.target.value)}
                placeholder={isHi ? 'खाली छोड़ें — बिल कन्फर्म के बाद दिखेगा' : 'Leave blank if price varies'}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isHi ? 'मोबाइल नंबर' : 'Contact Mobile'}
              </label>
              <input
                type="tel"
                value={contactMobile}
                onChange={(e) => setContactMobile(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isHi ? 'डिलीवरी का पता *' : 'Delivery Address *'}
                </label>
                <button
                  type="button"
                  onClick={() => setShowGpsConsent(true)}
                  className="text-xs font-bold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 hover:underline"
                >
                  <Navigation className="w-3.5 h-3.5" /> {isHi ? 'मेरा GPS भरें' : 'Use My GPS'}
                </button>
              </div>
              {showGpsConsent && (
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs space-y-2">
                  <div className="font-bold text-blue-900 dark:text-blue-200">
                    {isHi ? 'लोकेशन अनुमति दें?' : 'Allow Location Access?'}
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    {isHi ? 'डिलीवरी का पता भरने के लिए BIR एक बार आपका GPS स्थान लेगा।' : 'BIR will read your GPS coordinates once to fill your delivery address.'}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" onClick={handleConfirmGps} className="px-3 py-1 rounded-lg bg-blue-700 text-white font-bold">
                      {isHi ? 'GPS अनुमति दें' : 'Allow GPS'}
                    </button>
                    <button type="button" onClick={() => setShowGpsConsent(false)} className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700">
                      {isHi ? 'रद्द करें' : 'Cancel'}
                    </button>
                  </div>
                </div>
              )}
              {addresses.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {addresses.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setDeliveryAddress(a.full_address)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold hover:bg-blue-50"
                    >
                      <MapPin className="w-3 h-3 inline mr-1" />
                      {a.label}
                    </button>
                  ))}
                </div>
              )}
              <input
                type="text"
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder={isHi ? 'गाँव / मोहल्ला / मकान नं. / लैंडमार्क लिखें' : 'House no., street, village/town & district'}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
            {Number(customBudget) > 0
              ? isHi
                ? `अनुमानित कुल: ₹${Number(customBudget) + (Number(customBudget) >= 499 ? 0 : 30)} (डिलीवरी शुल्क सहित)`
                : `Estimated Total: ₹${Number(customBudget) + (Number(customBudget) >= 499 ? 0 : 30)} (includes delivery fee; ₹0 delivery on ₹499+)`
              : isHi
                ? 'डिलीवरी शुल्क: ₹30 (₹499+ पर मुफ़्त)। बिना बजट के ऑर्डर Cash on Delivery (COD) पर बुक होता है; बिल तय होने पर आप UPI/Razorpay से भी भर सकेंगे।'
                : 'Delivery fee: ₹30 (FREE on ₹499+). Unpriced custom requests default to COD; once store confirms your bill quote you can pay via COD, UPI, or Razorpay.'}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => handlePlaceOrder('custom')}
            className="min-h-[46px] px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-2"
          >
            <Truck className="w-4 h-4" />
            <span>{busy ? 'Submitting...' : isHi ? 'ऑर्डर भेजें (डिलीवरी बुक करें)' : 'Place Custom Delivery Order'}</span>
          </button>
        </section>
      )}

      {/* TAB 3: MY SHOP ORDERS */}
      {subTab === 'orders' && (
        <section className="space-y-4">
          {!user ? (
            <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
              <Clock className="w-10 h-10 text-blue-700 mx-auto" />
              <h3 className="font-display font-bold text-lg">
                {isHi ? 'अपने ऑर्डर देखने के लिए लॉग इन करें' : 'Sign In to View Your Shop Orders'}
              </h3>
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[44px] px-6 rounded-xl bg-blue-800 text-white text-sm font-bold"
              >
                {isHi ? 'लॉग इन / नया खाता' : 'Sign In / Register'}
              </button>
            </div>
          ) : orders.length === 0 ? (
            <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-500">
                {isHi ? 'अभी तक कोई शॉपिंग ऑर्डर नहीं है। ऊपर से सामान चुनें या कुछ भी मंगवाएं!' : 'No shop orders yet. Browse products or request any custom delivery above.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4">
              {orders.map((order) => {
                const canPayOnline =
                  order.order_status !== 'Cancelled' &&
                  order.payment_status !== 'verified_paid' &&
                  order.total_amount > 0;
                return (
                  <div
                    key={order.id}
                    className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                            {order.order_code}
                          </span>
                          <span className="text-xs font-bold px-2.5 py-0.5 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300">
                            {order.order_status}
                          </span>
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                              order.payment_status === 'verified_paid'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : order.payment_status === 'failed'
                                  ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            }`}
                          >
                            {order.payment_status}
                          </span>
                        </div>
                        <h3 className="font-display font-bold text-base mt-1.5">
                          {order.order_type === 'custom'
                            ? `Custom Order: ${order.custom_item_title}`
                            : `${order.items.length} Product(s) Ordered`}
                        </h3>
                        {order.order_type === 'custom' && order.custom_item_details && (
                          <p className="text-xs text-slate-500 mt-0.5">{order.custom_item_details}</p>
                        )}
                      </div>

                      <div className="text-right">
                        <div className="font-display font-extrabold text-xl font-mono-num">
                          {order.total_amount > 0 ? `₹${order.total_amount}` : 'Quote Pending'}
                        </div>
                        <div className="text-[11px] text-slate-500 uppercase">
                          {order.payment_method}
                          {order.receipt_number ? ` · ${order.receipt_number}` : ''}
                        </div>
                      </div>
                    </div>

                    {order.items.length > 0 && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 text-xs space-y-1">
                        {order.items.map((item, idx) => (
                          <div key={`${order.id}-${idx}`} className="flex justify-between gap-2">
                            <span>
                              {item.name} ({item.unit}) × {item.quantity}
                            </span>
                            <span className="font-mono-num font-semibold">₹{item.price * item.quantity}</span>
                          </div>
                        ))}
                        <div className="flex justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-800 text-slate-500">
                          <span>Delivery Fee</span>
                          <span className="font-mono-num">₹{order.delivery_fee}</span>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-blue-700" />
                        {order.delivery_address}
                      </span>

                      <div className="flex flex-wrap gap-2">
                        {order.payment_status === 'verified_paid' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                            <CheckCircle2 className="w-4 h-4" /> Paid &amp; Verified ({order.transaction_id || order.receipt_number})
                          </span>
                        )}
                        {canPayOnline && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setPayOrderTarget(order)}
                            className="min-h-[38px] px-4 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            {order.payment_status === 'failed' ? <RefreshCw className="w-3.5 h-3.5" /> : <CreditCard className="w-3.5 h-3.5" />}
                            <span>{order.payment_status === 'failed' ? 'Retry UPI / Razorpay' : 'Pay Now (UPI / Razorpay)'}</span>
                          </button>
                        )}
                        {['Placed', 'Confirmed'].includes(order.order_status) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setCancellingOrderId(cancellingOrderId === order.id ? null : order.id);
                              setReturningOrderId(null);
                            }}
                            className="min-h-[38px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>{isHi ? 'ऑर्डर रद्द करें' : 'Cancel Order'}</span>
                          </button>
                        )}
                        {order.order_status === 'Delivered' &&
                          (!order.return_status || order.return_status === 'none' || order.return_status === 'rejected') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setReturningOrderId(returningOrderId === order.id ? null : order.id);
                                setCancellingOrderId(null);
                              }}
                              className="min-h-[38px] px-3 rounded-xl border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400 text-xs font-bold inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{isHi ? 'वापसी / रिफंड' : 'Return / Refund'}</span>
                            </button>
                          )}
                      </div>
                    </div>

                    {order.return_status && order.return_status !== 'none' && (
                      <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong>{isHi ? 'वापसी स्थिति:' : 'Return Status:'}</strong>{' '}
                          <span className="capitalize font-semibold">{order.return_status}</span>
                          {order.return_reason ? ` — ${order.return_reason}` : ''}
                        </span>
                      </div>
                    )}

                    {cancellingOrderId === order.id && (
                      <div className="p-3 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder={isHi ? 'रद्द करने का कारण (वैकल्पिक)' : 'Reason for cancellation (optional)'}
                          className="flex-1 min-h-[38px] px-3 rounded-lg border border-red-200 dark:border-red-800 bg-white dark:bg-slate-950 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleCancelOrder(order.id)}
                            className="min-h-[38px] px-3.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                          >
                            {isHi ? 'रद्द पक्का करें' : 'Confirm Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancellingOrderId(null)}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                          >
                            {isHi ? 'बंद करें' : 'Close'}
                          </button>
                        </div>
                      </div>
                    )}

                    {returningOrderId === order.id && (
                      <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          placeholder={isHi ? 'समस्या लिखें (खराब / गलत सामान...)' : 'Describe issue (damaged, wrong item, missing...)'}
                          className="flex-1 min-h-[38px] px-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-950 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRequestReturn(order.id)}
                            className="min-h-[38px] px-3.5 rounded-lg bg-blue-700 text-white text-xs font-bold"
                          >
                            {isHi ? 'अनुरोध भेजें' : 'Submit Return'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setReturningOrderId(null)}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                          >
                            {isHi ? 'बंद करें' : 'Close'}
                          </button>
                        </div>
                      </div>
                    )}

                    {order.failure_reason && order.payment_status === 'failed' && (
                      <div className="text-xs text-red-600 dark:text-red-400">
                        Last failure: {order.failure_reason}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* STICKY 1-TAP CHECKOUT BAR ON MOBILE & DESKTOP WHEN CART HAS ITEMS */}
      {subTab === 'catalog' && cartCount > 0 && !checkoutOpen && (
        <div className="fixed bottom-[70px] lg:bottom-5 inset-x-3 sm:left-auto sm:right-6 z-20">
          <button
            type="button"
            onClick={() => {
              if (!user) {
                onRequireAuth();
                return;
              }
              setCheckoutOpen(true);
            }}
            className="bir-press w-full sm:w-auto min-h-[52px] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xl flex items-center justify-between gap-4 border border-emerald-400/40"
          >
            <div className="flex items-center gap-2.5 text-left">
              <ShoppingCart className="w-5 h-5 shrink-0" />
              <div>
                <div className="text-sm font-extrabold tabular-nums">
                  {cartCount} {isHi ? 'सामान' : cartCount === 1 ? 'Item' : 'Items'} · ₹{cartTotal}
                </div>
                <div className="text-xs text-emerald-100">
                  {deliveryFee === 0 ? (isHi ? 'मुफ़्त डिलीवरी' : 'Free Delivery') : isHi ? `₹${deliveryFee} डिलीवरी सहित` : `Includes ₹${deliveryFee} delivery`}
                </div>
              </div>
            </div>
            <span className="px-3.5 py-1.5 rounded-xl bg-white text-emerald-800 text-xs sm:text-sm font-extrabold shrink-0">
              {user ? (isHi ? 'ऑर्डर करें →' : 'Checkout →') : isHi ? 'लॉग इन व ऑर्डर →' : 'Sign In & Order →'}
            </span>
          </button>
        </div>
      )}

      {/* CART CHECKOUT MODAL */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg">{isHi ? 'अपना ऑर्डर पक्का करें' : 'Confirm Your Order'}</h3>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                aria-label="Close checkout"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 space-y-2.5 text-xs sm:text-sm">
              {cartEntries.map(({ product, quantity }) => (
                <div key={product.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {isHi && product.name_hi ? product.name_hi : product.name}
                    </div>
                    <div className="text-xs text-slate-500">₹{product.price} / {product.unit}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                      <button
                        type="button"
                        aria-label="Decrease item"
                        onClick={() => updateCartQty(product.id, -1, product.stock_qty)}
                        className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2 text-xs font-extrabold tabular-nums">{quantity}</span>
                      <button
                        type="button"
                        aria-label="Increase item"
                        onClick={() => updateCartQty(product.id, 1, product.stock_qty)}
                        className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <span className="font-mono-num font-bold min-w-[54px] text-right">₹{product.price * quantity}</span>
                  </div>
                </div>
              ))}
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <span>{isHi ? 'डिलीवरी शुल्क (₹499+ पर मुफ़्त)' : 'Delivery Fee (Free on ₹499+)'}</span>
                <span className="font-mono-num font-semibold">{deliveryFee === 0 ? (isHi ? 'मुफ़्त' : 'FREE') : `₹${deliveryFee}`}</span>
              </div>
              {appliedCoupon && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
                  <span>Coupon ({appliedCoupon.code})</span>
                  <span className="font-mono-num">-₹{couponDiscount}</span>
                </div>
              )}
              <div className="flex justify-between font-display font-extrabold text-base pt-1">
                <span>{isHi ? 'कुल देय राशि' : 'Total Payable'}</span>
                <span className="font-mono-num text-blue-800 dark:text-blue-400">₹{cartTotal}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder={isHi ? 'कूपन कोड (BIR50 आज़माएँ)' : 'Coupon code (try BIR50)'}
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono uppercase"
                />
              </div>
              <button
                type="button"
                disabled={couponBusy || !couponInput.trim()}
                onClick={handleApplyCoupon}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold"
              >
                {couponBusy ? '...' : isHi ? 'लगाएँ' : 'Apply'}
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold">{isHi ? 'डिलीवरी पता *' : 'Delivery Address *'}</label>
                  <button
                    type="button"
                    onClick={() => setShowGpsConsent(true)}
                    className="min-h-[32px] px-2 text-xs font-bold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1"
                  >
                    <Navigation className="w-3.5 h-3.5" /> {isHi ? 'मेरा GPS पता लें' : 'Use My GPS'}
                  </button>
                </div>
                {showGpsConsent && (
                  <div className="mb-2 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs space-y-2">
                    <div className="font-bold text-blue-900 dark:text-blue-200">
                      {isHi ? 'लोकेशन अनुमति दें?' : 'Allow Location Access?'}
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">
                      {isHi ? 'डिलीवरी का पता भरने के लिए BIR एक बार आपका GPS स्थान लेगा।' : 'BIR will read your GPS coordinates once to fill your delivery address.'}
                    </p>
                    <div className="flex gap-2">
                      <button type="button" onClick={handleConfirmGps} className="px-3 py-1 rounded-lg bg-blue-700 text-white font-bold">
                        {isHi ? 'GPS अनुमति दें' : 'Allow GPS'}
                      </button>
                      <button type="button" onClick={() => setShowGpsConsent(false)} className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700">
                        {isHi ? 'रद्द करें' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                )}
                {addresses.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {addresses.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setDeliveryAddress(a.full_address)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold hover:bg-blue-50"
                      >
                        <MapPin className="w-3 h-3 inline mr-1" />
                        {a.label}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder={isHi ? 'मकान नं., गली, गाँव / शहर लिखें...' : 'House no., street, village/town...'}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">{isHi ? 'मोबाइल नंबर' : 'Mobile Number'}</label>
                <input
                  type="tel"
                  value={contactMobile}
                  onChange={(e) => setContactMobile(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold">{isHi ? 'पेमेंट कैसे करेंगे?' : 'How will you pay?'}</label>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cod')}
                    className={`p-3 rounded-xl border text-left flex items-center gap-3 ${
                      paymentMethod === 'cod'
                        ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <Banknote className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div className="text-xs">
                      <div className="font-bold">{isHi ? 'कैश ऑन डिलीवरी (COD)' : 'Cash on Delivery (COD)'}</div>
                      <div className="text-slate-500">
                        {isHi ? 'सामान घर पहुँचने पर नकद भुगतान करें' : 'Pay cash when items arrive at your doorstep'}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={!config?.razorpayConfigured}
                    onClick={() => setPaymentMethod('upi')}
                    className={`p-3 rounded-xl border text-left flex items-center gap-3 disabled:opacity-50 ${
                      paymentMethod === 'upi'
                        ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <Smartphone className="w-5 h-5 text-blue-700 shrink-0" />
                    <div className="text-xs">
                      <div className="font-bold">UPI via Razorpay Checkout</div>
                      <div className="text-slate-500">
                        {config?.razorpayConfigured
                          ? 'GPay, PhonePe, Paytm, BHIM (Server-Verified)'
                          : 'Requires Razorpay Test Mode keys in backend secrets'}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={!config?.razorpayConfigured}
                    onClick={() => setPaymentMethod('razorpay')}
                    className={`p-3 rounded-xl border text-left flex items-center gap-3 disabled:opacity-50 ${
                      paymentMethod === 'razorpay'
                        ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <CreditCard className="w-5 h-5 text-indigo-700 shrink-0" />
                    <div className="text-xs">
                      <div className="font-bold">Razorpay Standard Checkout</div>
                      <div className="text-slate-500">UPI, Cards, NetBanking, Wallets ({config?.razorpayMode || 'unconfigured'})</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => handlePlaceOrder('catalog')}
              className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold"
            >
              {busy ? 'Processing...' : isHi ? `ऑर्डर पक्का करें · ₹${cartTotal}` : `Place Order · ₹${cartTotal}`}
            </button>
          </div>
        </div>
      )}

      {/* EXISTING ORDER PAYMENT MODAL */}
      {payOrderTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Pay Order {payOrderTarget.order_code}</h3>
              <button
                type="button"
                onClick={() => setPayOrderTarget(null)}
                className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 text-xs flex justify-between items-center">
              <span>Payable Total</span>
              <span className="font-display font-extrabold text-lg font-mono-num">₹{payOrderTarget.total_amount}</span>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                disabled={busy || !config?.razorpayConfigured}
                onClick={() => launchRazorpayForShopOrder(payOrderTarget, 'upi')}
                className="w-full min-h-[44px] px-4 rounded-xl bg-blue-800 hover:bg-blue-900 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <Smartphone className="w-4 h-4" /> Pay via UPI (Razorpay Checkout)
              </button>
              <button
                type="button"
                disabled={busy || !config?.razorpayConfigured}
                onClick={() => launchRazorpayForShopOrder(payOrderTarget, 'razorpay')}
                className="w-full min-h-[44px] px-4 rounded-xl border border-blue-800 text-blue-800 dark:text-blue-300 disabled:opacity-50 text-xs font-bold flex items-center justify-center gap-2"
              >
                <CreditCard className="w-4 h-4" /> Pay via Razorpay (Cards / NetBanking / UPI)
              </button>
              {!config?.razorpayConfigured && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  Razorpay Test Mode keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the backend yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <RazorpayTestModal
        session={sandboxPaySession}
        onClose={() => setSandboxPaySession(null)}
        onSuccess={async (msg) => {
          setPayOrderTarget(null);
          setCheckoutOpen(false);
          setFeedback({ kind: 'info', text: msg });
          await onRefresh();
        }}
        onFailed={async (msg) => {
          setFeedback({ kind: 'error', text: msg });
          await onRefresh();
        }}
      />
    </div>
  );
}
