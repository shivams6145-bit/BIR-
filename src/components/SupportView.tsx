import React, { useCallback, useEffect, useState } from 'react';
import {
  Headphones,
  PhoneCall,
  Mail,
  Send,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  HelpCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { Booking, PublicConfig, User } from '../types';

interface SupportMessageRow {
  id: string;
  sender_role: string;
  sender_name: string;
  message: string;
  created_at: string;
}

interface ComplaintRow {
  id: string;
  booking_id: string;
  category: string;
  subject: string;
  description: string;
  status: string;
  admin_resolution: string;
  refund_approved: number;
  created_at: string;
}

import { t } from '../i18n/translations';

interface SupportViewProps {
  lang?: string;
  user: User | null;
  config: PublicConfig | null;
  bookings: Booking[];
  onRequireAuth: () => void;
}

const FAQS_EN = [
  {
    q: 'How does booking and payment work?',
    a: 'Pick any verified worker or tractor, choose Today or Tomorrow and your address, and confirm. You only pay after work is accepted or completed using Cash, UPI, or online payment.',
  },
  {
    q: 'Is my phone number kept private?',
    a: 'Yes. Your phone number stays hidden on public screens and is shared only with the provider assigned to your active booking.',
  },
  {
    q: 'Can I book tractors and JCBs in rural villages?',
    a: 'Yes. Tap Location at the top to pick your State, District, Village, or PIN Code and see nearby tractors, harvesters, and JCBs with clear hourly, daily, or per-acre rates.',
  },
  {
    q: 'How do I join as a Worker or Machine Owner?',
    a: 'Tap Account -> Create Account and pick Worker or Machine Owner, or submit a verification request inside your Account screen.',
  },
];

const FAQS_HI = [
  {
    q: 'सेवा बुक कैसे करें और पैसे कब देने हैं?',
    a: 'कोई भी सत्यापित कारीगर या ट्रैक्टर चुनें, आज/कल और अपना पता भरें और बुकिंग भेजें। बुकिंग भेजना बिल्कुल मुफ़्त है — पैसे काम पूरा होने पर Cash या UPI से दें।',
  },
  {
    q: 'क्या मेरा मोबाइल नंबर सुरक्षित रहता है?',
    a: 'हाँ। आपका नंबर सार्वजनिक रूप से नहीं दिखाया जाता और केवल आपकी कन्फर्म बुकिंग के कारीगर को ही मिलता है।',
  },
  {
    q: 'क्या गाँव में ट्रैक्टर, हार्वेस्टर और JCB मिल सकते हैं?',
    a: 'हाँ। ऊपर "इलाका" बटन से अपना राज्य, जिला, गाँव या पिन कोड चुनें और पास उपलब्ध मशीनों के साफ़ दाम देखें।',
  },
  {
    q: 'कामगार या मशीन मालिक के रूप में कैसे जुड़ें?',
    a: 'खाता (Account) में जाकर "नया खाता" चुनें और कामगार या मशीन मालिक का विकल्प चुनें।',
  },
];

export function SupportView({ lang = 'en', user, config, bookings, onRequireAuth }: SupportViewProps) {
  const isHi = lang === 'hi';
  const faqs = isHi ? FAQS_HI : FAQS_EN;
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [messages, setMessages] = useState<SupportMessageRow[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRow[]>([]);
  const [msgInput, setMsgInput] = useState('');

  const [cmpBookingId, setCmpBookingId] = useState('');
  const [cmpCategory, setCmpCategory] = useState('booking_dispute');
  const [cmpSubject, setCmpSubject] = useState('');
  const [cmpDesc, setCmpDesc] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const loadSupportData = useCallback(async () => {
    if (!user) return;
    try {
      const [mRes, cRes] = await Promise.all([
        apiRequest<{ messages: SupportMessageRow[] }>('/api/support'),
        apiRequest<{ complaints: ComplaintRow[] }>('/api/complaints'),
      ]);
      setMessages(mRes.messages || []);
      setComplaints(cRes.complaints || []);
    } catch {
      // ignore initial error
    }
  }, [user]);

  useEffect(() => {
    loadSupportData();
  }, [loadSupportData]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    try {
      await apiRequest('/api/support', { method: 'POST', body: { message: msgInput } });
      setMsgInput('');
      await loadSupportData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to send message.' });
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setFeedback(null);
    try {
      await apiRequest('/api/complaints', {
        method: 'POST',
        body: {
          bookingId: cmpBookingId,
          category: cmpCategory,
          subject: cmpSubject,
          description: cmpDesc,
        },
      });
      setCmpSubject('');
      setCmpDesc('');
      setFeedback({ kind: 'info', text: 'Complaint ticket registered and routed to Admin support.' });
      await loadSupportData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed to file complaint.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Headphones className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl">{t('needHelpTitle', lang)}</h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{t('needHelpSub', lang)}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs sm:text-sm font-bold">
          <a
            href={`tel:${config?.supportPhone || '+91-1800-120-4590'}`}
            className="bir-press min-h-[46px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-2"
          >
            <PhoneCall className="w-4 h-4" />
            <span>{t('callSupport', lang)}: {config?.supportPhone || '+91-1800-120-4590'}</span>
          </a>
          <a
            href={`mailto:${config?.supportEmail || 'support@allinoneservicemarketplace.in'}`}
            className="bir-press min-h-[46px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 inline-flex items-center gap-2"
          >
            <Mail className="w-4 h-4 text-blue-600" />
            <span>{isHi ? 'ईमेल सहायता' : 'Email Support'}</span>
          </a>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs sm:text-sm ${
            feedback.kind === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* In-App Support Messaging */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h2 className="font-display font-bold text-lg">{isHi ? 'सीधे सहायता चैट' : 'In-App Support Chat'}</h2>
            {!user ? (
              <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-950 text-center space-y-3 text-xs sm:text-sm">
                <p className="text-slate-600 dark:text-slate-400">
                  {isHi ? 'सहायता टीम से बात करने के लिए साइन इन करें।' : 'Sign in to chat with our support team.'}
                </p>
                <button type="button" onClick={onRequireAuth} className="bir-press min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 text-white font-bold">
                  {t('signIn', lang)}
                </button>
              </div>
            ) : (
              <div className="h-64 overflow-y-auto space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                {messages.length === 0 ? (
                  <p className="text-xs sm:text-sm text-slate-500 text-center py-8">
                    {isHi ? 'नीचे अपना सवाल लिखकर भेजें।' : 'Write your message below to start a support chat.'}
                  </p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-2.5 rounded-xl text-xs sm:text-sm max-w-[85%] ${
                        m.sender_role === 'support'
                          ? 'bg-blue-600 text-white mr-auto'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ml-auto'
                      }`}
                    >
                      <div className="font-semibold text-xs opacity-80">{m.sender_name}</div>
                      <div className="mt-0.5">{m.message}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSendMessage} className="flex gap-2">
            <input
              type="text"
              required
              value={msgInput}
              onChange={(e) => setMsgInput(e.target.value)}
              placeholder={isHi ? 'अपनी समस्या या सवाल लिखें...' : 'Write your question or booking issue...'}
              className="flex-1 min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button type="submit" className="bir-press min-h-[46px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center gap-1.5">
              <Send className="w-4 h-4" /> {isHi ? 'भेजें' : 'Send'}
            </button>
          </form>
        </div>

        {/* Complaint / Dispute Form */}
        <form
          onSubmit={handleSubmitComplaint}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
        >
          <h2 className="font-display font-bold text-lg flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600" />
            <span>Register Complaint / Dispute</span>
          </h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <select
              value={cmpCategory}
              onChange={(e) => setCmpCategory(e.target.value)}
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="booking_dispute">Booking Dispute</option>
              <option value="payment_issue">Payment / Refund Issue</option>
              <option value="service_quality">Service Quality</option>
              <option value="safety">Safety Concern</option>
              <option value="fraud">Fraud Report</option>
              <option value="other">Other</option>
            </select>
            <select
              value={cmpBookingId}
              onChange={(e) => setCmpBookingId(e.target.value)}
              className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">Related Booking (Optional)</option>
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.booking_code} — {b.service_title}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            required
            value={cmpSubject}
            onChange={(e) => setCmpSubject(e.target.value)}
            placeholder="Subject of complaint"
            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <textarea
            required
            rows={3}
            value={cmpDesc}
            onChange={(e) => setCmpDesc(e.target.value)}
            placeholder="Explain what happened and how we can resolve it..."
            className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <button type="submit" className="min-h-[44px] px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold">
            Submit Complaint Ticket
          </button>

          {complaints.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              <div className="font-semibold">Your Submitted Complaints</div>
              {complaints.map((c) => (
                <div key={c.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 flex justify-between gap-2">
                  <div>
                    <div className="font-bold">{c.subject}</div>
                    {c.admin_resolution && <div className="text-emerald-700 dark:text-emerald-400">Resolution: {c.admin_resolution}</div>}
                  </div>
                  <span className="capitalize font-semibold">{c.status}</span>
                </div>
              ))}
            </div>
          )}
        </form>
      </div>

      {/* FAQs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <h2 className="font-display font-bold text-lg flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-blue-600" />
          <span>{isHi ? 'आम सवाल और उनके आसान जवाब' : 'Frequently Asked Questions'}</span>
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {faqs.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={idx} className="py-3">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full min-h-[44px] flex items-center justify-between text-left font-bold text-sm text-slate-900 dark:text-white gap-3"
                >
                  <span>{item.q}</span>
                  {isOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                </button>
                {isOpen && <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">{item.a}</p>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
