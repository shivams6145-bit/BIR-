import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Star,
  X,
  AlertTriangle,
  Smartphone,
  Banknote,
  Printer,
  ShieldCheck,
  RefreshCw,
  MessageSquare,
  Phone,
  Video,
  Truck,
  Tag,
  Image as ImageIcon,
} from 'lucide-react';
import { apiRequest, fetchProtectedFileObjectUrl } from '../lib/api';
import { Booking, BookingStatus, PublicConfig, ShopOrder, User } from '../types';
import { BookingChatModal } from './BookingChatModal';
import { RazorpaySandboxOrderSession, RazorpayTestModal } from './RazorpayTestModal';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: Record<string, unknown>) => void) => void;
    };
  }
}

import { t } from '../i18n/translations';

interface BookingsViewProps {
  lang?: string;
  user: User | null;
  config: PublicConfig | null;
  bookings: Booking[];
  shopOrders?: ShopOrder[];
  onOpenShop?: () => void;
  onRefresh: () => void;
  onRequireAuth: () => void;
}

const STATUS_FILTERS: Array<'All' | BookingStatus> = [
  'All',
  'Pending',
  'Accepted',
  'Confirmed',
  'In Progress',
  'Completed',
  'Cancelled',
  'Disputed',
];

let razorpayScriptPromise: Promise<boolean> | null = null;

function loadRazorpayCheckoutSdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => {
        razorpayScriptPromise = null;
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
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });
  return razorpayScriptPromise;
}

export function BookingsView({
  lang = 'en',
  user,
  config,
  bookings,
  shopOrders = [],
  onOpenShop,
  onRefresh,
  onRequireAuth,
}: BookingsViewProps) {
  const isHi = lang === 'hi';
  const [orderTab, setOrderTab] = useState<'services' | 'shop'>('services');
  const [filter, setFilter] = useState<'All' | BookingStatus>('All');
  const [payModalBooking, setPayModalBooking] = useState<Booking | null>(null);
  const [invoiceBooking, setInvoiceBooking] = useState<Booking | null>(null);
  const [reviewBooking, setReviewBooking] = useState<Booking | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [disputeBooking, setDisputeBooking] = useState<Booking | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [refundBooking, setRefundBooking] = useState<Booking | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [cancelBookingTarget, setCancelBookingTarget] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [chatBooking, setChatBooking] = useState<Booking | null>(null);
  const [mediaViewer, setMediaViewer] = useState<{ title: string; url: string; mimeType: string; isVideo: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [sandboxPaySession, setSandboxPaySession] = useState<RazorpaySandboxOrderSession | null>(null);

  if (!user) {
    return (
      <div className="p-8 sm:p-10 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
        <Clock className="w-10 h-10 text-blue-600 mx-auto" />
        <h2 className="font-display font-bold text-xl">
          {isHi ? 'अपने ऑर्डर और बुकिंग देखने के लिए लॉग इन करें' : 'Sign In to View Orders & Bookings'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {isHi
            ? 'अपने सभी सेवा और दुकान ऑर्डर की लाइव स्थिति देखें, Cash/UPI से भुगतान करें और बिल डाउनलोड करें।'
            : 'Track live status for all your service bookings and shop orders, pay with Cash or UPI, and view receipts.'}
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="bir-press min-h-[46px] px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
        >
          {isHi ? 'लॉग इन / नया खाता बनाएँ' : 'Sign In / Create Account'}
        </button>
      </div>
    );
  }

  const filtered = filter === 'All' ? bookings : bookings.filter((b) => b.status === filter);

  const handleStatusChange = async (bookingId: string, body: Record<string, unknown>) => {
    setBusyId(bookingId);
    setFeedback(null);
    try {
      await apiRequest(`/api/bookings/${bookingId}/status`, { method: 'PATCH', body });
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleQuoteDecision = async (bookingId: string, decision: 'approved' | 'rejected') => {
    setBusyId(bookingId);
    setFeedback(null);
    try {
      await apiRequest(`/api/bookings/${bookingId}/quote-response`, {
        method: 'PATCH',
        body: { decision },
      });
      setFeedback({
        kind: 'info',
        text:
          decision === 'approved'
            ? isHi
              ? 'अंतिम कोटेशन मंजूर हो गया! काम शुरू/जारी रह सकता है।'
              : 'Final quotation approved! Your booking total has been updated.'
            : isHi
              ? 'आपने अतिरिक्त कोटेशन अस्वीकार किया है। आप चैट में बात कर सकते हैं।'
              : 'Quotation declined. Discuss options with the technician in chat.',
      });
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to respond to quotation.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenProtectedMedia = async (fileUrl: string, title: string, isVideo: boolean) => {
    setBusyId(fileUrl);
    try {
      const { objectUrl, mimeType } = await fetchProtectedFileObjectUrl(fileUrl);
      setMediaViewer((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { title, url: objectUrl, mimeType, isVideo };
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to open media file.' });
    } finally {
      setBusyId(null);
    }
  };

  const closeMediaViewer = () => {
    setMediaViewer((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
  };

  const handleCashPay = async () => {
    if (!payModalBooking) return;
    setBusyId(payModalBooking.id);
    setFeedback(null);
    try {
      await apiRequest('/api/payments/cash', { method: 'POST', body: { bookingId: payModalBooking.id } });
      setFeedback({
        kind: 'info',
        text: 'Cash payment selected. Your receipt unlocks once the service provider confirms cash collection.',
      });
      setPayModalBooking(null);
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to select cash.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRazorpayCheckout = async (preferredMethod: 'upi' | 'razorpay') => {
    if (!payModalBooking) return;
    const targetBooking = payModalBooking;
    setBusyId(targetBooking.id);
    setFeedback(null);

    try {
      const order = await apiRequest<{
        orderId: string;
        amount: number;
        currency: string;
        keyId: string;
        paymentId: string;
        mode: 'test' | 'live';
        sandboxSimulated?: boolean;
      }>('/api/payments/razorpay/order', {
        method: 'POST',
        body: { bookingId: targetBooking.id, preferredMethod },
      });

      if (order.sandboxSimulated || config?.razorpaySandboxSimulated) {
        setBusyId(null);
        setSandboxPaySession({
          kind: 'booking',
          orderId: order.orderId,
          amountPaise: order.amount,
          keyId: order.keyId,
          preferredMethod,
          title: targetBooking.service_title,
          subtitle: targetBooking.booking_code,
        });
        return;
      }

      const loaded = await loadRazorpayCheckoutSdk();
      if (!loaded || !window.Razorpay) {
        setFeedback({
          kind: 'error',
          text: `Order ${order.orderId} created, but Razorpay Checkout SDK could not load. Check internet connection or allow checkout.razorpay.com.`,
        });
        onRefresh();
        return;
      }

      const upiFocusedConfig =
        preferredMethod === 'upi'
          ? {
              display: {
                blocks: {
                  upi: {
                    name: 'Pay Instantly via UPI (GPay / PhonePe / Paytm / BHIM)',
                    instruments: [{ method: 'upi' }],
                  },
                },
                sequence: ['block.upi'],
                preferences: {
                  show_default_blocks: true,
                },
              },
            }
          : undefined;

      const rzpOptions: Record<string, unknown> = {
        key: order.keyId,
        amount: order.amount,
        currency: order.currency || 'INR',
        name: 'BIR',
        description: `${targetBooking.service_title} (${targetBooking.booking_code})`,
        order_id: order.orderId,
        prefill: {
          name: user.full_name,
          email: user.email || undefined,
          contact: user.mobile || undefined,
        },
        notes: {
          booking_id: targetBooking.id,
          booking_code: targetBooking.booking_code,
          channel: preferredMethod,
        },
        theme: { color: '#2563EB' },
        ...(upiFocusedConfig ? { config: upiFocusedConfig } : {}),
        modal: {
          ondismiss: () => {
            setBusyId(null);
            onRefresh();
          },
        },
        handler: async (response: {
          razorpay_order_id?: string;
          razorpay_payment_id?: string;
          razorpay_signature?: string;
        }) => {
          setBusyId(targetBooking.id);
          try {
            const verifyRes = await apiRequest<{
              payment: { receipt_number: string; transaction_id: string };
              bookingConfirmed?: boolean;
            }>('/api/payments/razorpay/verify', {
              method: 'POST',
              body: {
                razorpay_order_id: response.razorpay_order_id || order.orderId,
                razorpay_payment_id: response.razorpay_payment_id || '',
                razorpay_signature: response.razorpay_signature || '',
                preferredMethod,
              },
            });
            setPayModalBooking(null);
            setFeedback({
              kind: 'info',
              text: `Payment verified on server! Receipt ${verifyRes.payment.receipt_number} (${verifyRes.payment.transaction_id})${
                verifyRes.bookingConfirmed ? ' — Booking is now Confirmed.' : '.'
              }`,
            });
            onRefresh();
          } catch (err) {
            setFeedback({
              kind: 'error',
              text: err instanceof Error ? err.message : 'Server signature verification failed.',
            });
            onRefresh();
          } finally {
            setBusyId(null);
          }
        },
      };

      const rzpInstance = new window.Razorpay(rzpOptions);
      rzpInstance.on('payment.failed', async (failResp: Record<string, unknown>) => {
        const errObj = (failResp.error || {}) as {
          code?: string;
          description?: string;
          reason?: string;
          metadata?: { order_id?: string; payment_id?: string };
        };
        try {
          await apiRequest('/api/payments/razorpay/failed', {
            method: 'POST',
            body: {
              orderId: errObj.metadata?.order_id || order.orderId,
              paymentId: errObj.metadata?.payment_id || '',
              code: errObj.code || 'GATEWAY_FAILED',
              reason: errObj.description || errObj.reason || 'Payment failed in Razorpay Checkout.',
            },
          });
        } catch {
          // Non-fatal; webhook will also record failure if dispatched
        }
        setBusyId(null);
        setFeedback({
          kind: 'error',
          text: `Payment failed: ${errObj.description || 'Transaction was declined or cancelled.'}`,
        });
        onRefresh();
      });

      setBusyId(null);
      rzpInstance.open();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not start Razorpay Checkout.',
      });
      setBusyId(null);
    }
  };

  const handleRefundRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundBooking?.payment_id) return;
    setBusyId(refundBooking.payment_id);
    try {
      await apiRequest(`/api/payments/${refundBooking.payment_id}/refund-request`, {
        method: 'POST',
        body: { reason: refundReason },
      });
      setFeedback({ kind: 'info', text: 'Refund request submitted for admin tracking and verification.' });
      setRefundBooking(null);
      setRefundReason('');
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Refund request failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBooking) return;
    setBusyId(reviewBooking.id);
    try {
      await apiRequest('/api/reviews', {
        method: 'POST',
        body: { bookingId: reviewBooking.id, rating: reviewRating, comment: reviewComment },
      });
      setReviewBooking(null);
      setReviewComment('');
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to post review.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeBooking) return;
    await handleStatusChange(disputeBooking.id, { status: 'Disputed', reason: disputeReason });
    setDisputeBooking(null);
    setDisputeReason('');
  };

  const getCancellationWindowStatus = (b: Booking) => {
    const freeHours = config?.cancellationFreeWindowHours ?? 4;
    const timePart = /^\d{2}:\d{2}/.test(b.scheduled_time || '') ? b.scheduled_time.slice(0, 5) : '09:00';
    const sched = new Date(`${b.scheduled_date}T${timePart}:00`);
    if (Number.isNaN(sched.getTime())) {
      return { freeHours, withinFreeWindow: true, hoursRemaining: null as number | null };
    }
    const hoursRemaining = Number(((sched.getTime() - Date.now()) / (1000 * 60 * 60)).toFixed(1));
    return {
      freeHours,
      withinFreeWindow: hoursRemaining >= freeHours,
      hoursRemaining,
    };
  };

  const handleConfirmCancellation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelBookingTarget) return;
    const target = cancelBookingTarget;
    setCancelBookingTarget(null);
    await handleStatusChange(target.id, {
      status: 'Cancelled',
      reason: cancelReason.trim() || 'Cancelled by customer per policy',
    });
    setCancelReason('');
  };

  const modeLabel =
    config?.razorpayMode === 'test'
      ? 'Razorpay Test Mode (No Real Money Charged)'
      : config?.razorpayMode === 'live'
        ? 'Razorpay Live Verified Gateway'
        : config?.razorpayMode === 'live_locked'
          ? 'Live Mode Locked (Merchant Approval Required)'
          : 'Razorpay Gateway Not Configured Yet';

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {t('myOrdersHeading', lang)}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {isHi
                ? 'अपनी सेवा बुकिंग और दुकान ऑर्डर की लाइव स्थिति देखें'
                : 'Live updates, easy Cash/UPI payments & digital bills'}
            </p>
          </div>
          <span className="text-xs font-mono-num font-bold text-slate-600 dark:text-slate-300">
            {bookings.length + shopOrders.length} {isHi ? 'कुल' : 'total'}
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setOrderTab('services')}
            className={`min-h-[42px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
              orderTab === 'services'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {t('serviceBookingsTab', lang)} ({bookings.length})
          </button>
          <button
            type="button"
            onClick={() => setOrderTab('shop')}
            className={`min-h-[42px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
              orderTab === 'shop'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {t('shopOrdersTab', lang)} ({shopOrders.length})
          </button>
        </div>

        {orderTab === 'services' && (
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-x-auto">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  filter === st
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        )}

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs sm:text-sm ${
              feedback.kind === 'error'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {orderTab === 'shop' ? (
        shopOrders.length === 0 ? (
          <div className="p-8 sm:p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{t('noShopOrdersMsg', lang)}</p>
            {onOpenShop && (
              <button
                type="button"
                onClick={onOpenShop}
                className="bir-press min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
              >
                {t('browseShopCta', lang)}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {shopOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono-num font-bold text-blue-700 dark:text-blue-400">{ord.order_code}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{ord.order_status}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500 capitalize">{ord.payment_status.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {ord.order_type === 'custom'
                      ? ord.custom_item_title || 'Custom Order'
                      : ord.items.map((it) => `${it.name} × ${it.quantity}`).join(', ')}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{ord.delivery_address}</div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                    ₹{ord.total_amount}
                  </div>
                  {onOpenShop && (
                    <button
                      type="button"
                      onClick={onOpenShop}
                      className="bir-press min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                    >
                      Manage Order
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-2">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            {filter === 'All'
              ? t('noServiceBookingsMsg', lang)
              : isHi
              ? `"${filter}" स्थिति में अभी कोई बुकिंग नहीं है।`
              : `No bookings in "${filter}" state yet.`}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((b) => {
            const isPaid = b.payment_status === 'verified_paid';
            const isFailed = b.payment_status === 'failed';
            const canCancel = ['Pending', 'Accepted', 'Confirmed'].includes(b.status);
            const canPay = ['Pending', 'Accepted', 'Confirmed', 'In Progress', 'Completed'].includes(b.status) && !isPaid;
            const refundStatus = b.refund_status && b.refund_status !== 'none' ? b.refund_status : null;
            return (
              <div
                key={b.id}
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-num font-bold text-blue-800 dark:text-blue-400">{b.booking_code}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">Status: {b.status}</span>
                      {b.payment_status && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-semibold ${
                              isPaid
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : isFailed
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            Payment: {b.payment_status.replace(/_/g, ' ')}
                            {b.payment_channel ? ` (${b.payment_channel.toUpperCase()})` : ''}
                          </span>
                        </>
                      )}
                      {refundStatus && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-purple-700 dark:text-purple-400">
                            Refund: {refundStatus.replace(/_/g, ' ')}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">{b.service_title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{b.job_details}</p>
                    {(b.transaction_id || b.gateway_order_id) && (
                      <div className="text-[11px] font-mono-num text-slate-500">
                        {b.gateway_order_id ? `Order: ${b.gateway_order_id}` : ''}
                        {b.gateway_order_id && b.transaction_id ? ' · ' : ''}
                        {b.transaction_id ? `Txn: ${b.transaction_id}` : ''}
                      </div>
                    )}
                    {isFailed && b.failure_reason && (
                      <div className="text-xs text-red-600 dark:text-red-400">
                        Last payment attempt failed: {b.failure_reason}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">₹{b.total_amount}</div>
                    {(b.discount_amount ?? 0) > 0 && (
                      <div className="text-[11px] font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                        Saved ₹{b.discount_amount} (Referral)
                      </div>
                    )}
                    {(b.coupon_discount ?? 0) > 0 && (
                      <div className="text-[11px] font-mono-num font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                        <Tag className="w-3 h-3" /> Saved ₹{b.coupon_discount} ({b.coupon_code})
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 font-mono-num">
                      {b.duration_value} {b.duration_unit}
                    </div>
                  </div>
                </div>

                {/* Live Booking Progress Stepper */}
                {!['Cancelled', 'Rejected', 'Disputed'].includes(b.status) && (() => {
                  const steps = ['Pending', 'Accepted', 'Confirmed', 'In Progress', 'Completed'] as const;
                  const activeIdx = Math.max(0, steps.indexOf(b.status as (typeof steps)[number]));
                  return (
                    <div className="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/60 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-blue-800 dark:text-blue-300">
                        <span>{t('liveTracking', lang)}</span>
                        {b.pickup_drop_required === 1 && (
                          <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300">
                            <Truck className="w-3.5 h-3.5" /> {isHi ? 'पिकअप व ड्रॉप शामिल' : 'Pickup & Drop Requested'}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {steps.map((st, idx) => (
                          <div key={st} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full ${
                                idx <= activeIdx ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-800'
                              }`}
                            />
                            <div
                              className={`text-[10px] font-semibold truncate ${
                                idx <= activeIdx ? 'text-blue-800 dark:text-blue-300' : 'text-slate-400'
                              }`}
                            >
                              {st}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Pending Final Quotation Approval Card */}
                {b.quote_status === 'pending_customer' && b.quoted_amount != null && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                        {isHi
                          ? `अंतिम रिपेयर कोटेशन मंजूरी के लिए तैयार: ₹${b.quoted_amount}`
                          : `Final Repair Quotation Pending Approval: ₹${b.quoted_amount}`}
                      </div>
                    </div>
                    {b.quote_notes && (
                      <p className="text-xs text-amber-800 dark:text-amber-300">{b.quote_notes}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => handleQuoteDecision(b.id, 'approved')}
                        className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        {isHi ? `मंजूर करें (₹${b.quoted_amount})` : `Approve ₹${b.quoted_amount}`}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === b.id}
                        onClick={() => handleQuoteDecision(b.id, 'rejected')}
                        className="min-h-[38px] px-3.5 rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-bold"
                      >
                        {isHi ? 'अस्वीकार करें' : 'Decline'}
                      </button>
                    </div>
                  </div>
                )}

                {((b.photos && b.photos.length > 0) || b.video_url) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {(b.photos || []).map((photoUrl, idx) => (
                      <button
                        key={`${b.id}-photo-${idx}`}
                        type="button"
                        onClick={() => handleOpenProtectedMedia(photoUrl, `${b.booking_code} Photo ${idx + 1}`, false)}
                        className="min-h-[36px] px-3 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:border-blue-600"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                        <span>{isHi ? `फ़ोटो ${idx + 1}` : `View Photo ${idx + 1}`}</span>
                      </button>
                    ))}
                    {b.video_url && (
                      <button
                        type="button"
                        onClick={() => handleOpenProtectedMedia(b.video_url!, `${b.booking_code} Problem Video`, true)}
                        className="min-h-[36px] px-3 py-1 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{isHi ? 'समस्या वीडियो देखें' : 'Play Problem Video'}</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="grid sm:grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 text-xs">
                  <div>
                    <span className="text-slate-500">Provider:</span>{' '}
                    <strong className="text-slate-900 dark:text-white">{b.provider_name}</strong> ({b.provider_mobile})
                  </div>
                  <div>
                    <span className="text-slate-500">Schedule:</span>{' '}
                    <strong className="font-mono-num">{b.scheduled_date} · {b.scheduled_time}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Location:</span>{' '}
                    <span>{b.service_address}, {b.district}</span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setChatBooking(b)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>{t('chatWithProvider', lang)}</span>
                  </button>

                  {b.provider_mobile && !b.provider_mobile.includes('*') && b.provider_mobile.replace(/\D/g, '').length >= 10 && (
                    <a
                      href={`tel:${b.provider_mobile}`}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-4 h-4" />
                      <span>{t('callNow', lang)}</span>
                    </a>
                  )}

                  {b.status === 'Completed' && b.customer_confirmed_completion === 0 && (
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => handleStatusChange(b.id, { customerConfirmCompletion: true })}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirm Job Completed</span>
                    </button>
                  )}

                  {canPay && (
                    <button
                      type="button"
                      onClick={() => setPayModalBooking(b)}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {isFailed ? <RefreshCw className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                      <span>{isFailed ? 'Retry Payment (UPI / Razorpay)' : 'Pay Now (UPI / Razorpay)'}</span>
                    </button>
                  )}

                  {isPaid && (
                    <button
                      type="button"
                      onClick={() => setInvoiceBooking(b)}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-400 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-4 h-4" />
                      <span>Digital Invoice ({b.receipt_number})</span>
                    </button>
                  )}

                  {b.status === 'Completed' && !b.review_id && (
                    <button
                      type="button"
                      onClick={() => setReviewBooking(b)}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-amber-500 text-amber-700 dark:text-amber-400 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Star className="w-4 h-4" />
                      <span>Rate & Review</span>
                    </button>
                  )}

                  {b.payment_id && isPaid && (!refundStatus || refundStatus === 'refund_rejected') && (
                    <button
                      type="button"
                      onClick={() => setRefundBooking(b)}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Request Refund
                    </button>
                  )}

                  {canCancel && (
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={() => {
                        setCancelBookingTarget(b);
                        setCancelReason('');
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-semibold"
                    >
                      Cancel Booking
                    </button>
                  )}

                  {['Accepted', 'Confirmed', 'In Progress', 'Completed'].includes(b.status) && (
                    <button
                      type="button"
                      onClick={() => setDisputeBooking(b)}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Dispute</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dual Secure Payment Modal */}
      {payModalBooking && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-lg">Secure Payment — {payModalBooking.booking_code}</h3>
                <p className="text-xs text-slate-500 font-mono-num">Amount Due: ₹{payModalBooking.total_amount} · {payModalBooking.service_title}</p>
              </div>
              <button type="button" onClick={() => setPayModalBooking(null)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-blue-700 dark:text-blue-400" />
              <div className="space-y-0.5">
                <div className="font-semibold">{modeLabel}</div>
                <div className="text-[11px] opacity-90">
                  Every online/UPI payment is created &amp; verified cryptographically on our server. Bookings confirm only after verified server confirmation — screenshot or manual UTR claims are never accepted.
                </div>
              </div>
            </div>

            {/* Option 1: UPI Payment via Razorpay Checkout */}
            <div className="p-4 rounded-2xl border-2 border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-slate-950 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-white">
                  <Smartphone className="w-4 h-4 text-blue-700" />
                  <span>1. Pay with UPI (Razorpay Verified)</span>
                </div>
                <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">GPay · PhonePe · Paytm · BHIM</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Opens Razorpay Checkout with UPI ID / QR / Intent ready. Server verifies signature &amp; webhook automatically before issuing your receipt.
              </p>
              {config?.razorpayConfigured ? (
                <button
                  type="button"
                  disabled={busyId === payModalBooking.id}
                  onClick={() => handleRazorpayCheckout('upi')}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>{busyId === payModalBooking.id ? 'Starting UPI Checkout...' : `Pay ₹${payModalBooking.total_amount} with UPI`}</span>
                </button>
              ) : (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Requires server Razorpay Test credentials (<span className="font-mono">RAZORPAY_KEY_ID</span> / <span className="font-mono">RAZORPAY_KEY_SECRET</span>).
                </p>
              )}
            </div>

            {/* Option 2: Razorpay Standard Checkout (Cards, Netbanking, UPI, Wallets) */}
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CreditCard className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                <span>2. Razorpay Standard Checkout (All Methods)</span>
              </div>
              <p className="text-xs text-slate-500">
                Pay securely using Debit/Credit Cards, Netbanking, UPI, or Wallets inside official Razorpay Checkout.
              </p>
              {config?.razorpayConfigured ? (
                <button
                  type="button"
                  disabled={busyId === payModalBooking.id}
                  onClick={() => handleRazorpayCheckout('razorpay')}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-700 hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>{busyId === payModalBooking.id ? 'Opening Razorpay...' : `Pay ₹${payModalBooking.total_amount} via Razorpay`}</span>
                </button>
              ) : (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {config?.razorpayMode === 'live_locked'
                    ? 'Live Razorpay keys detected without RAZORPAY_LIVE_APPROVED=true. Keep Test Mode keys enabled for safe testing.'
                    : 'Configure Razorpay Test keys in backend environment variables to activate checkout.'}
                </p>
              )}
            </div>

            {/* Option 3: Cash on Completion */}
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Banknote className="w-4 h-4 text-emerald-600" />
                <span>Cash Payment on Completion</span>
              </div>
              <p className="text-xs text-slate-500">
                Pay cash directly to {payModalBooking.provider_name} after service completion. Invoice unlocks once provider confirms cash received.
              </p>
              <button
                type="button"
                onClick={handleCashPay}
                disabled={busyId === payModalBooking.id}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
              >
                Select Cash Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Modal */}
      {invoiceBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">VERIFIED DIGITAL RECEIPT</div>
                <h3 className="font-display font-bold text-lg font-mono-num">{invoiceBooking.receipt_number}</h3>
              </div>
              <button type="button" onClick={() => setInvoiceBooking(null)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs space-y-2">
              <div className="flex justify-between"><span className="text-slate-500">Platform</span><strong>BIR</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Booking Code</span><strong className="font-mono-num">{invoiceBooking.booking_code}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Service</span><strong>{invoiceBooking.service_title}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Customer</span><strong>{invoiceBooking.customer_name}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Provider</span><strong>{invoiceBooking.provider_name}</strong></div>
              <div className="flex justify-between"><span className="text-slate-500">Method / Channel</span><strong className="uppercase">{invoiceBooking.payment_channel || invoiceBooking.payment_method}</strong></div>
              {invoiceBooking.gateway_order_id && (
                <div className="flex justify-between"><span className="text-slate-500">Gateway Order ID</span><strong className="font-mono-num">{invoiceBooking.gateway_order_id}</strong></div>
              )}
              {(invoiceBooking.transaction_id || invoiceBooking.gateway_payment_id) && (
                <div className="flex justify-between"><span className="text-slate-500">Transaction ID</span><strong className="font-mono-num">{invoiceBooking.transaction_id || invoiceBooking.gateway_payment_id}</strong></div>
              )}
              {invoiceBooking.refund_status && invoiceBooking.refund_status !== 'none' && (
                <div className="flex justify-between text-purple-700 dark:text-purple-400">
                  <span>Refund Status</span>
                  <strong className="uppercase">{invoiceBooking.refund_status.replace(/_/g, ' ')}</strong>
                </div>
              )}
              {(invoiceBooking.discount_amount ?? 0) > 0 && (
                <>
                  <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><strong className="font-mono-num">₹{invoiceBooking.estimated_price}</strong></div>
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400"><span>Referral Discount</span><strong className="font-mono-num">-₹{invoiceBooking.discount_amount}</strong></div>
                </>
              )}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-bold">
                <span>Total Paid (INR)</span>
                <span className="font-mono-num">₹{invoiceBooking.total_amount}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full min-h-[44px] rounded-xl bg-blue-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save Invoice PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* Refund Request Modal */}
      {refundBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleRefundRequest}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Request Refund ({refundBooking.booking_code})</h3>
              <button type="button" onClick={() => setRefundBooking(null)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Paid Amount: <strong className="font-mono-num">₹{refundBooking.total_amount}</strong> · Txn:{' '}
              <span className="font-mono-num">{refundBooking.transaction_id || refundBooking.receipt_number}</span>
            </p>
            <textarea
              required
              rows={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Explain the reason for your refund request..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              disabled={busyId === refundBooking.payment_id}
              className="w-full min-h-[44px] rounded-xl bg-blue-800 text-white text-sm font-semibold"
            >
              Submit Refund Request
            </button>
          </form>
        </div>
      )}

      {/* Review Modal */}
      {reviewBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitReview}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Review {reviewBooking.provider_name}</h3>
              <button type="button" onClick={() => setReviewBooking(null)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800"
                >
                  <Star className={`w-6 h-6 ${n <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                </button>
              ))}
            </div>
            <textarea
              required
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share service quality, punctuality, and pricing experience..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button type="submit" className="w-full min-h-[44px] rounded-xl bg-emerald-600 text-white text-sm font-semibold">
              Submit Verified Review
            </button>
          </form>
        </div>
      )}

      {/* Dispute Modal */}
      {disputeBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitDispute}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Report Dispute ({disputeBooking.booking_code})</h3>
              <button type="button" onClick={() => setDisputeBooking(null)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <textarea
              required
              rows={3}
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder="Describe the issue clearly for Admin review..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button type="submit" className="w-full min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-semibold">
              Submit Booking Dispute
            </button>
          </form>
        </div>
      )}
      {/* Cancellation Policy Confirmation Modal */}
      {cancelBookingTarget && (() => {
        const policy = getCancellationWindowStatus(cancelBookingTarget);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <form
              onSubmit={handleConfirmCancellation}
              className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-base">Cancel Booking ({cancelBookingTarget.booking_code})</h3>
                <button type="button" onClick={() => setCancelBookingTarget(null)} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div
                className={`p-3 rounded-xl border text-xs ${
                  policy.withinFreeWindow
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                }`}
              >
                {policy.withinFreeWindow ? (
                  <span>
                    <strong>Free Cancellation Eligible:</strong> This booking is more than {policy.freeHours} hours before its scheduled start ({cancelBookingTarget.scheduled_date} {cancelBookingTarget.scheduled_time}).
                  </span>
                ) : (
                  <span>
                    <strong>Late Cancellation Notice:</strong> This booking is within the {policy.freeHours}-hour window before schedule ({cancelBookingTarget.scheduled_date} {cancelBookingTarget.scheduled_time}). Any unused referral discount will still be restored if unpaid.
                  </span>
                )}
              </div>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Optional reason for cancelling..."
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setCancelBookingTarget(null)} className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold">
                  Keep Booking
                </button>
                <button type="submit" disabled={busyId === cancelBookingTarget.id} className="min-h-[42px] px-4 rounded-xl bg-red-600 text-white text-xs font-semibold">
                  Confirm Cancel
                </button>
              </div>
            </form>
          </div>
        );
      })()}
      {/* In-App Booking Chat Modal */}
      {chatBooking && (
        <BookingChatModal
          open={Boolean(chatBooking)}
          lang={lang}
          booking={chatBooking}
          currentUserId={user.id}
          onClose={() => setChatBooking(null)}
        />
      )}

      {/* Protected Photo & Video Viewer Modal */}
      {mediaViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm">{mediaViewer.title}</h3>
              <button type="button" onClick={closeMediaViewer} className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-2xl overflow-hidden bg-slate-950 flex items-center justify-center max-h-[70vh]">
              {mediaViewer.isVideo ? (
                <video src={mediaViewer.url} controls playsInline className="max-h-[68vh] w-full" />
              ) : (
                <img src={mediaViewer.url} alt={mediaViewer.title} className="max-h-[68vh] w-auto object-contain" />
              )}
            </div>
          </div>
        </div>
      )}

      <RazorpayTestModal
        session={sandboxPaySession}
        onClose={() => setSandboxPaySession(null)}
        onSuccess={(msg) => {
          setPayModalBooking(null);
          setFeedback({ kind: 'info', text: msg });
          onRefresh();
        }}
        onFailed={(msg) => {
          setFeedback({ kind: 'error', text: msg });
          onRefresh();
        }}
      />
    </div>
  );
}
