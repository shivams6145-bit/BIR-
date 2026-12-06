import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Phone, Send, X, MessageSquare, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { Booking, BookingMessage } from '../types';

interface BookingChatModalProps {
  open: boolean;
  lang?: string;
  booking: Booking | null;
  currentUserId: string;
  onClose: () => void;
}

export function BookingChatModal({
  open,
  lang = 'en',
  booking,
  currentUserId,
  onClose,
}: BookingChatModalProps) {
  const isHi = lang === 'hi';
  const [messages, setMessages] = useState<BookingMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async () => {
    if (!booking) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ messages: BookingMessage[] }>(`/api/bookings/${booking.id}/messages`);
      setMessages(res.messages || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chat messages.');
    } finally {
      setLoading(false);
    }
  }, [booking]);

  useEffect(() => {
    if (!open || !booking) return;
    loadMessages();

    const handleLiveMsg = (evt: Event) => {
      const detail = (evt as CustomEvent<{ bookingId?: string; message?: BookingMessage }>).detail;
      if (!detail || detail.bookingId !== booking.id) return;
      if (detail.message) {
        const incoming = detail.message;
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
      } else {
        loadMessages();
      }
    };

    window.addEventListener('bir-booking-message', handleLiveMsg);
    return () => window.removeEventListener('bir-booking-message', handleLiveMsg);
  }, [open, booking, loadMessages]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  if (!open || !booking) return null;

  const isCustomer = booking.customer_id === currentUserId;
  const partnerName = isCustomer ? booking.provider_name : booking.customer_name;
  const partnerMobileRaw = isCustomer ? booking.provider_mobile : booking.customer_mobile;
  const isMobileUnmasked = Boolean(partnerMobileRaw && !partnerMobileRaw.includes('*') && partnerMobileRaw.replace(/\D/g, '').length >= 10);

  const handleSend = async (customText?: string) => {
    const content = (customText ?? text).trim();
    if (!content || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiRequest<{ message: BookingMessage }>(`/api/bookings/${booking.id}/messages`, {
        method: 'POST',
        body: { message: content },
      });
      if (res.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      }
      if (!customText) setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const quickReplies = isHi
    ? ['आप कब तक पहुँचेंगे?', 'मेरा पता लोकेशन के पास है', 'कॉल कीजिए कृपया']
    : ['When will you arrive?', 'I am ready at the address', 'Please call before coming'];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
      <div className="bir-sheet-in w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-blue-800 text-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-blue-200 font-mono-num">
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{booking.booking_code}</span>
              <span>·</span>
              <span>{booking.status}</span>
            </div>
            <h3 className="font-display font-bold text-base truncate">{partnerName}</h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isMobileUnmasked ? (
              <a
                href={`tel:${partnerMobileRaw}`}
                className="min-h-[38px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{isHi ? 'कॉल' : 'Call'}</span>
              </a>
            ) : (
              <span className="text-[11px] px-2.5 py-1 rounded-lg bg-white/15 text-blue-100">
                {isHi ? 'नंबर सुरक्षित' : 'Number masked until accepted'}
              </span>
            )}
            <button
              type="button"
              onClick={loadMessages}
              aria-label="Refresh messages"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50 dark:bg-slate-950 min-h-[240px]">
          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {loading && messages.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">Loading chat history...</div>
          ) : messages.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-1">
              <MessageSquare className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
              <p>{isHi ? 'अभी कोई संदेश नहीं। बातचीत शुरू करें!' : 'No messages yet. Say hello or share arrival instructions.'}</p>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender_user_id === currentUserId;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[82%] px-3.5 py-2 rounded-2xl text-sm leading-relaxed ${
                      mine
                        ? 'bg-blue-700 text-white rounded-br-sm'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-bl-sm'
                    }`}
                  >
                    {!mine && <div className="text-[10px] font-bold text-blue-600 dark:text-blue-400 mb-0.5">{m.sender_name}</div>}
                    <div>{m.message}</div>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 px-1 font-mono-num">
                    {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>

        <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5">
          {quickReplies.map((q) => (
            <button
              key={q}
              type="button"
              disabled={sending}
              onClick={() => handleSend(q)}
              className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100"
            >
              {q}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={isHi ? 'अपना संदेश लिखें...' : 'Type your message...'}
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-1.5"
          >
            <Send className="w-4 h-4" />
            <span>{isHi ? 'भेजें' : 'Send'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
