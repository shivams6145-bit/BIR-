import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BellRing,
  Calculator,
  CheckCircle2,
  Gavel,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  FamilyGroup,
  OpenRequest,
  PriceWatchItem,
  RewardTransaction,
  SmartQuoteResult,
  TrustScoreSummary,
  User,
} from '../types';

interface SuperFeaturesViewProps {
  lang: string;
  user: User | null;
  onRequireAuth: () => void;
  onNavigate: (tab: string) => void;
}

type HubSubTab = 'quote' | 'open_request' | 'price_watch' | 'family' | 'rewards';

export function SuperFeaturesView({ lang, user, onRequireAuth, onNavigate }: SuperFeaturesViewProps) {
  const isHi = lang === 'hi';
  const [subTab, setSubTab] = useState<HubSubTab>('quote');
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Smart Quote state
  const [quoteCategory, setQuoteCategory] = useState('AC & Refrigerator Repair');
  const [quoteTitle, setQuoteTitle] = useState('');
  const [quoteUrgency, setQuoteUrgency] = useState<'standard' | 'same_day' | 'emergency'>('standard');
  const [quoteScope, setQuoteScope] = useState<'minor' | 'moderate' | 'major'>('minor');
  const [includeParts, setIncludeParts] = useState(true);
  const [quotes, setQuotes] = useState<SmartQuoteResult[]>([]);
  const [quoteBusy, setQuoteBusy] = useState(false);

  // Open Request & Bidding state
  const [requests, setRequests] = useState<OpenRequest[]>([]);
  const [reqCat, setReqCat] = useState('Electrician');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqMin, setReqMin] = useState(300);
  const [reqMax, setReqMax] = useState(1200);
  const [reqBusy, setReqBusy] = useState(false);
  const [bidForms, setBidForms] = useState<Record<string, { amount: string; time: string; message: string }>>({});

  // Price Watch state
  const [watches, setWatches] = useState<PriceWatchItem[]>([]);
  const [watchTitle, setWatchTitle] = useState('');
  const [watchType, setWatchType] = useState<'shop_product' | 'service' | 'resale'>('shop_product');
  const [watchCur, setWatchCur] = useState(500);
  const [watchTarget, setWatchTarget] = useState(420);

  // Family Account state
  const [family, setFamily] = useState<FamilyGroup | null>(null);
  const [familyNameInput, setFamilyNameInput] = useState('');
  const [familyBudgetInput, setFamilyBudgetInput] = useState(5000);
  const [memberName, setMemberName] = useState('');
  const [memberMobile, setMemberMobile] = useState('');
  const [memberRel, setMemberRel] = useState('Parent');
  const [memberLimit, setMemberLimit] = useState(1500);

  // Rewards & Trust Score state
  const [rewardBalance, setRewardBalance] = useState(0);
  const [rewardRupees, setRewardRupees] = useState(0);
  const [rewardTxns, setRewardTxns] = useState<RewardTransaction[]>([]);
  const [lastVoucher, setLastVoucher] = useState<{ code: string; rupeeValue: number } | null>(null);
  const [trustScore, setTrustScore] = useState<TrustScoreSummary | null>(null);

  const isPartnerBidder =
    user &&
    ['worker', 'service_provider', 'technician', 'delivery_partner', 'seller', 'machine_owner', 'admin'].includes(user.role);

  const loadAll = useCallback(async () => {
    try {
      const reqRes = await apiRequest<{ requests: OpenRequest[] }>('/api/open-requests');
      setRequests(reqRes.requests || []);
    } catch {
      // ignore
    }
    if (!user) return;
    try {
      const [qRes, pwRes, famRes, rwRes, tsRes] = await Promise.all([
        apiRequest<{ quotes: SmartQuoteResult[] }>('/api/smart-quotes'),
        apiRequest<{ watches: PriceWatchItem[] }>('/api/price-watch'),
        apiRequest<{ family: FamilyGroup | null }>('/api/family'),
        apiRequest<{ balance: number; rupeeEquivalent: number; transactions: RewardTransaction[] }>('/api/rewards'),
        apiRequest<{ trustScore: TrustScoreSummary }>(`/api/trust-score/${encodeURIComponent(user.id)}`),
      ]);
      setQuotes(qRes.quotes || []);
      setWatches(pwRes.watches || []);
      setFamily(famRes.family || null);
      if (famRes.family) {
        setFamilyNameInput(famRes.family.family_name);
        setFamilyBudgetInput(famRes.family.shared_budget);
      }
      setRewardBalance(rwRes.balance || 0);
      setRewardRupees(rwRes.rupeeEquivalent || 0);
      setRewardTxns(rwRes.transactions || []);
      setTrustScore(tsRes.trustScore || null);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleGenerateQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setQuoteBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ quote: SmartQuoteResult }>('/api/smart-quotes', {
        method: 'POST',
        body: {
          category: quoteCategory,
          title: quoteTitle,
          urgency: quoteUrgency,
          issueScope: quoteScope,
          includeParts,
          lang,
        },
      });
      setQuotes((prev) => [res.quote, ...prev]);
      setQuoteTitle('');
      setFeedback({ kind: 'info', text: isHi ? 'स्मार्ट कोट तैयार है।' : 'Transparent Smart Quote generated.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Quote failed.' });
    } finally {
      setQuoteBusy(false);
    }
  };

  const handleCreateOpenRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setReqBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ request: OpenRequest }>('/api/open-requests', {
        method: 'POST',
        body: {
          category: reqCat,
          title: reqTitle,
          description: reqDesc,
          budgetMin: reqMin,
          budgetMax: reqMax,
          address: user.address || `${user.district || 'Local'}, ${user.state || 'India'}`,
        },
      });
      setRequests((prev) => [res.request, ...prev]);
      setReqTitle('');
      setReqDesc('');
      setFeedback({ kind: 'info', text: isHi ? 'ओपन रिक्वेस्ट लाइव हो गई — अब पार्टनर्स बोली लगा सकते हैं।' : 'Open Request posted live for verified partners to bid.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not post request.' });
    } finally {
      setReqBusy(false);
    }
  };

  const handlePlaceBid = async (reqId: string) => {
    const form = bidForms[reqId];
    if (!form?.amount) return;
    setFeedback(null);
    try {
      await apiRequest(`/api/open-requests/${reqId}/bids`, {
        method: 'POST',
        body: { amount: Number(form.amount), estimatedTime: form.time || 'Same day', message: form.message || '' },
      });
      setFeedback({ kind: 'info', text: 'Bid submitted to customer.' });
      await loadAll();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Bid failed.' });
    }
  };

  const handleAwardBid = async (reqId: string, bidId: string) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/open-requests/${reqId}/award`, {
        method: 'POST',
        body: { bidId },
      });
      setFeedback({ kind: 'info', text: isHi ? 'बोली स्वीकार कर ली गई!' : 'Winning bid accepted!' });
      await loadAll();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not award bid.' });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Trust Score Strip */}
      <section className="rounded-3xl bg-gradient-to-r from-[#0B132B] via-[#12204A] to-[#1D4ED8] text-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-extrabold tracking-tight">
              {isHi ? 'BIR स्मार्ट टूल्स और रिवॉर्ड्स हब' : 'BIR Smart Quote, Bidding, Family & Rewards'}
            </h1>
            <p className="text-xs sm:text-sm text-blue-100">
              {isHi
                ? 'खर्च का अनुमान लगाएँ, खुली बोली पाएं, प्राइस अलर्ट लगाएँ और परिवार का बजट मैनेज करें।'
                : 'Transparent cost estimator, competitive partner bids, price drop alerts, family spending caps, and BIR points.'}
            </p>
          </div>
          {trustScore && (
            <div className="rounded-2xl bg-white/10 border border-white/20 px-4 py-3 text-right">
              <div className="text-[11px] font-semibold text-blue-200 flex items-center justify-end gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                <span>{isHi ? 'ट्रस्ट स्कोर' : 'BIR Trust Score'}</span>
              </div>
              <div className="font-display text-2xl font-extrabold tabular-nums">
                {trustScore.score}/100 · <span className="text-emerald-300">{trustScore.tier}</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            ['quote', isHi ? 'स्मार्ट कोट' : 'Smart Quote', Calculator],
            ['open_request', isHi ? 'ओपन रिक्वेस्ट / बोली' : 'Open Request & Bids', Gavel],
            ['price_watch', isHi ? 'प्राइस वॉच' : 'Price Watch', BellRing],
            ['family', isHi ? 'फैमिली अकाउंट' : 'Family Account', Users],
            ['rewards', isHi ? 'रिवॉर्ड्स व ट्रस्ट' : 'Rewards & Trust', Award],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === key
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold ${
            feedback.kind === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 1. SMART QUOTE */}
      {subTab === 'quote' && (
        <div className="grid lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleGenerateQuote}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <h2 className="font-display font-bold text-lg">
              {isHi ? 'तुरंत रिपेयर व काम का अनुमान निकालें' : 'Calculate Transparent Estimate'}
            </h2>
            <div>
              <label className="block text-xs font-semibold mb-1">{isHi ? 'श्रेणी' : 'Service Category'}</label>
              <select
                value={quoteCategory}
                onChange={(e) => setQuoteCategory(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                {[
                  'AC & Refrigerator Repair',
                  'Mobile Repair',
                  'Laptop & Computer Repair',
                  'TV & Appliance Repair',
                  'Electrician',
                  'Plumbing',
                  'Bike & Car Repair',
                  'Carpenter',
                  'Painting',
                  'Cleaning',
                ].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">{isHi ? 'क्या समस्या है?' : 'Describe Issue *'}</label>
              <input
                type="text"
                required
                value={quoteTitle}
                onChange={(e) => setQuoteTitle(e.target.value)}
                placeholder={isHi ? 'जैसे: Split AC गैस और सर्विसिंग' : 'e.g. Split AC gas refill & jet servicing'}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold mb-1">{isHi ? 'काम का स्तर' : 'Repair Scope'}</label>
                <select
                  value={quoteScope}
                  onChange={(e) => setQuoteScope(e.target.value as 'minor' | 'moderate' | 'major')}
                  className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="minor">{isHi ? 'छोटा काम' : 'Minor'}</option>
                  <option value="moderate">{isHi ? 'मध्यम काम' : 'Moderate'}</option>
                  <option value="major">{isHi ? 'बड़ा रिपेयर' : 'Major'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{isHi ? 'समय प्राथमिकता' : 'Slot Speed'}</label>
                <select
                  value={quoteUrgency}
                  onChange={(e) => setQuoteUrgency(e.target.value as 'standard' | 'same_day' | 'emergency')}
                  className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="standard">{isHi ? 'सामान्य' : 'Standard'}</option>
                  <option value="same_day">{isHi ? 'आज ही (+₹99)' : 'Same Day (+₹99)'}</option>
                  <option value="emergency">{isHi ? 'इमरजेंसी (+₹200)' : 'Emergency (+₹200)'}</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={includeParts}
                onChange={(e) => setIncludeParts(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
              <span>{isHi ? 'अनुमानित स्पेयर पार्ट्स शामिल करें' : 'Include estimated spare parts cost'}</span>
            </label>
            <button
              type="submit"
              disabled={quoteBusy}
              className="bir-press w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
            >
              {quoteBusy ? '...' : user ? (isHi ? 'खर्च का अनुमान देखें' : 'Generate Smart Quote') : isHi ? 'साइन इन करें' : 'Sign In for Quote'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {quotes.length === 0 ? (
              <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
                {isHi
                  ? 'बाईं ओर अपनी समस्या लिखें — BIR तुरंत लेबर और पार्ट्स का पारदर्शी अनुमान दिखाएगा।'
                  : 'Enter a repair or home job on the left to see an itemized labor + parts breakdown.'}
              </div>
            ) : (
              quotes.map((q) => (
                <div
                  key={q.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-blue-700 dark:text-blue-400">{q.category}</div>
                      <h3 className="font-display font-bold text-base">{q.title}</h3>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-lg font-extrabold text-slate-900 dark:text-white">₹{q.total_estimate}</div>
                      <div className="text-[11px] text-slate-500">Estimated Total</div>
                    </div>
                  </div>
                  <div className="space-y-1 text-xs border-t border-slate-100 dark:border-slate-800 pt-2">
                    {q.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">{it.label}</span>
                        <span className="font-mono-num font-semibold">₹{it.amount}</span>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-xl">
                    {q.ai_summary}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('workers')}
                    className="min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-bold"
                  >
                    {isHi ? 'सत्यापित टेक्नीशियन बुक करें' : 'Book Verified Technician'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 2. OPEN REQUESTS & LIVE BIDS */}
      {subTab === 'open_request' && (
        <div className="grid lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleCreateOpenRequest}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <h2 className="font-display font-bold text-lg">
              {isHi ? 'ओपन रिक्वेस्ट डालें (कई बोली पाएं)' : 'Post Open Request for Bids'}
            </h2>
            <p className="text-xs text-slate-500">
              {isHi
                ? 'अपनी ज़रूरत व बजट बताएं — सत्यापित कामगार, दुकानदार या टेक्नीशियन कम रेट की बोली भेजेंगे।'
                : 'Describe your task and budget — verified local technicians, sellers, or workers compete with quotes.'}
            </p>
            <input
              type="text"
              value={reqCat}
              onChange={(e) => setReqCat(e.target.value)}
              placeholder="Category (e.g. Electrician, Mobile Repair, Kirana)"
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <input
              type="text"
              required
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
              placeholder={isHi ? 'शीर्षक (जैसे: 2 कमरों की वायरिंग करवानी है)' : 'Title (e.g. Need inverter wiring setup)'}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <textarea
              required
              rows={2}
              value={reqDesc}
              onChange={(e) => setReqDesc(e.target.value)}
              placeholder={isHi ? 'काम का पूरा विवरण...' : 'Describe exact requirement, time, location...'}
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold mb-1">Min Budget (₹)</label>
                <input
                  type="number"
                  min={50}
                  value={reqMin}
                  onChange={(e) => setReqMin(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Max Budget (₹)</label>
                <input
                  type="number"
                  min={100}
                  value={reqMax}
                  onChange={(e) => setReqMax(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={reqBusy}
              className="bir-press w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
            >
              {reqBusy ? '...' : isHi ? 'बोली के लिए पोस्ट करें' : 'Post Open Request'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {requests.length === 0 ? (
              <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
                No open requests posted yet. Be the first to post a requirement and receive competitive bids!
              </div>
            ) : (
              requests.map((r) => {
                const isOwner = user?.id === r.customer_id;
                const bidForm = bidForms[r.id] || { amount: String(r.budget_min), time: 'Same day', message: '' };
                return (
                  <div key={r.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-mono-num text-blue-700 dark:text-blue-400 font-bold">
                          {r.request_code} · {r.category} · <span className="capitalize">{r.status}</span>
                        </div>
                        <h3 className="font-display font-bold text-base">{r.title}</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{r.description}</p>
                        <div className="text-[11px] text-slate-500 mt-1">
                          Budget: <strong className="font-mono-num">₹{r.budget_min}–₹{r.budget_max}</strong> · {r.address}
                        </div>
                      </div>
                      <span className="text-xs font-bold tabular-nums text-slate-600 dark:text-slate-300">
                        {r.bids?.length || 0} {isHi ? 'बोलियाँ' : 'bids'}
                      </span>
                    </div>

                    {r.bids && r.bids.length > 0 && (
                      <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                        {r.bids.map((b) => (
                          <div key={b.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-bold">{b.bidder_name}</span> ({b.estimated_time})
                              {b.message && <div className="text-slate-500">{b.message}</div>}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num font-extrabold text-blue-700 dark:text-blue-400">₹{b.amount}</span>
                              {b.status === 'accepted' ? (
                                <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Awarded
                                </span>
                              ) : isOwner && r.status === 'open' ? (
                                <button
                                  type="button"
                                  onClick={() => handleAwardBid(r.id, b.id)}
                                  className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                                >
                                  Accept Bid
                                </button>
                              ) : (
                                <span className="text-slate-500 capitalize">{b.status}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {isPartnerBidder && !isOwner && r.status === 'open' && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <input
                          type="number"
                          value={bidForm.amount}
                          onChange={(e) =>
                            setBidForms((prev) => ({ ...prev, [r.id]: { ...bidForm, amount: e.target.value } }))
                          }
                          placeholder="Bid ₹"
                          className="w-24 min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                        />
                        <input
                          type="text"
                          value={bidForm.time}
                          onChange={(e) =>
                            setBidForms((prev) => ({ ...prev, [r.id]: { ...bidForm, time: e.target.value } }))
                          }
                          placeholder="ETA (e.g. 2 hrs)"
                          className="w-28 min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                        <input
                          type="text"
                          value={bidForm.message}
                          onChange={(e) =>
                            setBidForms((prev) => ({ ...prev, [r.id]: { ...bidForm, message: e.target.value } }))
                          }
                          placeholder="Short pitch..."
                          className="flex-1 min-h-[38px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handlePlaceBid(r.id)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-bold"
                        >
                          Submit Bid
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 3. PRICE WATCH */}
      {subTab === 'price_watch' && (
        <div className="grid lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!user) return onRequireAuth();
              try {
                const res = await apiRequest<{ watch: PriceWatchItem }>('/api/price-watch', {
                  method: 'POST',
                  body: {
                    targetType: watchType,
                    targetId: `custom_${Date.now()}`,
                    itemTitle: watchTitle,
                    currentPrice: watchCur,
                    targetPrice: watchTarget,
                  },
                });
                setWatches((prev) => [res.watch, ...prev]);
                setWatchTitle('');
                setFeedback({ kind: 'info', text: 'Price Watch alert saved.' });
              } catch (err) {
                setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed.' });
              }
            }}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <h2 className="font-display font-bold text-lg">{isHi ? 'प्राइस ड्रॉप अलर्ट जोड़ें' : 'Add Price Watch Alert'}</h2>
            <select
              value={watchType}
              onChange={(e) => setWatchType(e.target.value as 'shop_product' | 'service' | 'resale')}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="shop_product">Shop Product</option>
              <option value="service">Service / Repair</option>
              <option value="resale">Used Resale Listing</option>
            </select>
            <input
              type="text"
              required
              value={watchTitle}
              onChange={(e) => setWatchTitle(e.target.value)}
              placeholder={isHi ? 'सामान या सेवा का नाम...' : 'Item or service name...'}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold mb-1">Current Price (₹)</label>
                <input
                  type="number"
                  value={watchCur}
                  onChange={(e) => setWatchCur(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Notify Below (₹)</label>
                <input
                  type="number"
                  value={watchTarget}
                  onChange={(e) => setWatchTarget(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                />
              </div>
            </div>
            <button type="submit" className="w-full min-h-[44px] rounded-xl bg-blue-600 text-white text-xs font-bold">
              {user ? (isHi ? 'अलर्ट चालू करें' : 'Start Price Watch') : isHi ? 'साइन इन करें' : 'Sign In'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {watches.length === 0 ? (
              <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
                No active Price Watches yet. Track items and get notified when price hits your target.
              </div>
            ) : (
              watches.map((w) => (
                <div key={w.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm">{w.item_title}</div>
                    <div className="text-xs text-slate-500 font-mono-num">
                      Current ₹{w.current_price} · Target ₹{w.target_price} · <strong className={w.status === 'triggered' ? 'text-emerald-600' : 'text-blue-600'}>{w.status.toUpperCase()}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/price-watch/${w.id}`, { method: 'DELETE' });
                      setWatches((prev) => prev.filter((x) => x.id !== w.id));
                    }}
                    className="p-2 rounded-xl border border-red-200 text-red-600"
                    aria-label="Remove watch"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 4. FAMILY ACCOUNT */}
      {subTab === 'family' && (
        <div className="grid lg:grid-cols-12 gap-5">
          {!user ? (
            <div className="lg:col-span-12 p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
              <button type="button" onClick={onRequireAuth} className="min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-sm font-bold">
                Sign In to Manage Family Account
              </button>
            </div>
          ) : (
            <>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await apiRequest<{ family: FamilyGroup }>('/api/family', {
                    method: 'POST',
                    body: { familyName: familyNameInput, sharedBudget: familyBudgetInput },
                  });
                  setFamily(res.family);
                  setFeedback({ kind: 'info', text: 'Family Account settings saved.' });
                }}
                className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <h2 className="font-display font-bold text-lg">{isHi ? 'परिवार खाता व मासिक बजट' : 'Family Group & Monthly Budget'}</h2>
                <input
                  type="text"
                  required
                  value={familyNameInput}
                  onChange={(e) => setFamilyNameInput(e.target.value)}
                  placeholder="e.g. Sharma Family"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <input
                  type="number"
                  min={500}
                  value={familyBudgetInput}
                  onChange={(e) => setFamilyBudgetInput(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
                />
                <button type="submit" className="w-full min-h-[44px] rounded-xl bg-blue-600 text-white text-xs font-bold">
                  {family ? 'Update Family Budget' : 'Create Family Account'}
                </button>
              </form>

              <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h3 className="font-display font-bold text-base">Family Members ({family?.members?.length || 0})</h3>
                {family && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const res = await apiRequest<{ family: FamilyGroup }>('/api/family/members', {
                          method: 'POST',
                          body: {
                            memberName,
                            memberMobile,
                            relationship: memberRel,
                            spendingLimit: memberLimit,
                          },
                        });
                        setFamily(res.family);
                        setMemberName('');
                        setMemberMobile('');
                        setFeedback({ kind: 'info', text: 'Family member added.' });
                      } catch (err) {
                        setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Failed.' });
                      }
                    }}
                    className="grid sm:grid-cols-4 gap-2"
                  >
                    <input type="text" required value={memberName} onChange={(e) => setMemberName(e.target.value)} placeholder="Name" className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
                    <input type="tel" required value={memberMobile} onChange={(e) => setMemberMobile(e.target.value)} placeholder="10-digit Mobile" className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num" />
                    <input type="number" min={100} value={memberLimit} onChange={(e) => setMemberLimit(Number(e.target.value))} placeholder="Cap ₹" className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num" />
                    <button type="submit" className="min-h-[40px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1">
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </form>
                )}

                <div className="space-y-2">
                  {family?.members?.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold">{m.member_name} ({m.relationship})</div>
                        <div className="font-mono-num text-slate-500">{m.member_mobile} · Limit ₹{m.spending_limit}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ family: FamilyGroup }>(`/api/family/members/${m.id}`, {
                            method: 'PATCH',
                            body: { status: m.status === 'active' ? 'paused' : 'active' },
                          });
                          setFamily(res.family);
                        }}
                        className={`px-3 py-1 rounded-lg font-semibold ${m.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}
                      >
                        {m.status === 'active' ? 'Active' : 'Paused'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 5. REWARDS & TRUST */}
      {subTab === 'rewards' && (
        <div className="grid lg:grid-cols-12 gap-5">
          {!user ? (
            <div className="lg:col-span-12 p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
              <button type="button" onClick={onRequireAuth} className="min-h-[44px] px-5 rounded-xl bg-blue-600 text-white text-sm font-bold">
                Sign In to View BIR Rewards & Trust Score
              </button>
            </div>
          ) : (
            <>
              <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div>
                  <div className="text-xs font-semibold text-slate-500">BIR Points Balance</div>
                  <div className="font-display text-3xl font-extrabold text-blue-700 dark:text-blue-400 tabular-nums mt-1">
                    {rewardBalance} pts <span className="text-sm font-semibold text-slate-500">(≈ ₹{rewardRupees})</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Earn 5% points automatically on every completed booking and delivered shop order. Redeem 100 pts = ₹25 instant coupon.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={rewardBalance < 100}
                  onClick={async () => {
                    try {
                      const res = await apiRequest<{ code: string; rupeeValue: number }>('/api/rewards/redeem', {
                        method: 'POST',
                        body: { points: 100 },
                      });
                      setLastVoucher(res);
                      await loadAll();
                    } catch (err) {
                      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Redeem failed.' });
                    }
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-blue-600 disabled:opacity-50 text-white text-xs font-bold"
                >
                  Redeem 100 Points → ₹25 Coupon
                </button>

                {lastVoucher && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs">
                    Voucher ready! Apply code <strong className="font-mono-num">{lastVoucher.code}</strong> at Booking or Shop checkout for ₹{lastVoucher.rupeeValue} off.
                  </div>
                )}

                {trustScore && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                    <div className="font-bold">Trust Badges Earned</div>
                    <div className="flex flex-wrap gap-1.5">
                      {trustScore.badges.map((b) => (
                        <span key={b} className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 font-semibold">
                          ✓ {b}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <h3 className="font-display font-bold text-base">Points Ledger</h3>
                {rewardTxns.length === 0 ? (
                  <p className="text-xs text-slate-500">Complete a service booking or shop delivery to start earning BIR Points.</p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {rewardTxns.map((tx) => (
                      <div key={tx.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center justify-between">
                        <span>{tx.title}</span>
                        <span className={`font-mono-num font-bold ${tx.points >= 0 ? 'text-emerald-600' : 'text-blue-600'}`}>
                          {tx.points >= 0 ? `+${tx.points}` : tx.points} pts
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
