import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Banknote,
  Building2,
  CheckCircle2,
  Clock,
  IndianRupee,
  RefreshCw,
  Smartphone,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { PartnerEarningsSummary, User } from '../types';

interface PartnerPayoutSectionProps {
  user: User;
  lang?: string;
}

export function PartnerPayoutSection({ user, lang = 'en' }: PartnerPayoutSectionProps) {
  const isHi = lang === 'hi';
  const [summary, setSummary] = useState<PartnerEarningsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState('');
  const [holderName, setHolderName] = useState(user.full_name || '');
  const [ifscCode, setIfscCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<PartnerEarningsSummary>('/api/partner/earnings');
      setSummary(res);
      if (res.payoutUpi) {
        setDestination((prev) => prev || res.payoutUpi);
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load earnings ledger.',
      });
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const numAmt = Math.round(Number(amount));
    if (!Number.isFinite(numAmt) || numAmt < 100) {
      setFeedback({
        kind: 'error',
        text: isHi ? 'न्यूनतम निकासी राशि ₹100 है।' : 'Minimum payout withdrawal is ₹100.',
      });
      return;
    }
    if (summary && numAmt > summary.withdrawableBalance) {
      setFeedback({
        kind: 'error',
        text: isHi
          ? `निकासी योग्य बैलेंस ₹${summary.withdrawableBalance} से अधिक नहीं हो सकती।`
          : `Requested ₹${numAmt} exceeds your withdrawable balance of ₹${summary.withdrawableBalance}.`,
      });
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ ledger: PartnerEarningsSummary }>('/api/partner/payouts', {
        method: 'POST',
        body: {
          amount: numAmt,
          payoutMethod: method,
          payoutDestination: destination.trim(),
          accountHolderName: holderName.trim() || user.full_name,
          ifscCode: method === 'bank' ? ifscCode.trim().toUpperCase() : '',
        },
      });
      setSummary(res.ledger);
      setAmount('');
      setShowForm(false);
      setFeedback({
        kind: 'info',
        text: isHi
          ? `₹${numAmt} का पेआउट अनुरोध सफलतापूर्वक सबमिट हो गया।`
          : `Payout request for ₹${numAmt} submitted. Admin will settle with UTR reference.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not submit payout request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
            <Wallet className="w-4 h-4" />
            <span>{isHi ? 'कमाई व बैंक/UPI निकासी' : 'Earnings Ledger & Bank / UPI Payouts'}</span>
          </div>
          <h2 className="font-display font-bold text-lg text-[#0B132B] dark:text-white mt-0.5">
            {isHi ? 'पार्टनर वॉलेट और पेआउट हिस्ट्री' : 'Partner Wallet & Settlements'}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadLedger}
            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isHi ? 'रिफ्रेश' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowForm((prev) => !prev);
              if (summary?.payoutUpi && method === 'upi' && !destination) {
                setDestination(summary.payoutUpi);
              }
            }}
            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <ArrowDownToLine className="w-4 h-4" />
            <span>{showForm ? (isHi ? 'फॉर्म बंद करें' : 'Close Form') : isHi ? 'पैसे निकालें' : 'Request Payout'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            feedback.kind === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading && !summary ? (
        <div className="py-6 text-center text-xs text-slate-500">
          {isHi ? 'कमाई का विवरण लोड हो रहा है...' : 'Loading earnings ledger...'}
        </div>
      ) : summary ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900">
              <div className="text-[11px] font-semibold text-blue-800 dark:text-blue-300">
                {isHi ? 'निकासी योग्य बैलेंस' : 'Withdrawable Balance'}
              </div>
              <div className="font-display font-extrabold text-xl font-mono-num text-blue-700 dark:text-blue-300 mt-1 flex items-center">
                <IndianRupee className="w-4 h-4" />
                <span>{summary.withdrawableBalance}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{isHi ? 'कुल शुद्ध कमाई' : 'Net Earned'}</div>
              <div className="font-display font-bold text-lg font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">
                ₹{summary.totalNetEarned}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">
                {isHi ? 'प्लेटफॉर्म शुल्क' : 'Commission'} ({summary.commissionRatePct}%)
              </div>
              <div className="font-display font-bold text-lg font-mono-num text-slate-700 dark:text-slate-300 mt-1">
                ₹{summary.totalCommission}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{isHi ? 'भेजा गया पेआउट' : 'Paid Out'}</div>
              <div className="font-display font-bold text-lg font-mono-num text-slate-900 dark:text-white mt-1">
                ₹{summary.totalPaidOut}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{isHi ? 'प्रक्रियाधीन' : 'Pending Payout'}</div>
              <div className="font-display font-bold text-lg font-mono-num text-amber-600 dark:text-amber-400 mt-1">
                ₹{summary.pendingPayouts}
              </div>
            </div>
          </div>

          {/* Breakdown Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 flex items-center justify-between">
              <span className="text-slate-500">Service Bookings ({summary.breakdown.bookingsCount})</span>
              <span className="font-mono-num font-bold text-slate-800 dark:text-slate-200">
                ₹{summary.breakdown.bookingsNet}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 flex items-center justify-between">
              <span className="text-slate-500">Rides ({summary.breakdown.ridesCount})</span>
              <span className="font-mono-num font-bold text-slate-800 dark:text-slate-200">
                ₹{summary.breakdown.ridesNet}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 flex items-center justify-between">
              <span className="text-slate-500">Deliveries ({summary.breakdown.deliveriesCount})</span>
              <span className="font-mono-num font-bold text-slate-800 dark:text-slate-200">
                ₹{summary.breakdown.deliveriesNet}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 flex items-center justify-between">
              <span className="text-slate-500">Shop Orders ({summary.breakdown.shopOrdersCount})</span>
              <span className="font-mono-num font-bold text-slate-800 dark:text-slate-200">
                ₹{summary.breakdown.shopOrdersNet}
              </span>
            </div>
          </div>

          {showForm && (
            <form
              onSubmit={handleRequestPayout}
              className="p-4 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-slate-950 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm text-[#0B132B] dark:text-white">
                  {isHi ? 'नया पेआउट अनुरोध (न्यूनतम ₹100)' : 'Withdraw Earnings (Min ₹100)'}
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMethod('upi');
                      if (summary.payoutUpi) setDestination(summary.payoutUpi);
                    }}
                    className={`min-h-[34px] px-3 rounded-lg font-semibold inline-flex items-center gap-1 ${
                      method === 'upi' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" /> UPI ID
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMethod('bank');
                      setDestination('');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg font-semibold inline-flex items-center gap-1 ${
                      method === 'bank' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" /> Bank Account
                  </button>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">{isHi ? 'राशि (₹) *' : 'Amount (₹) *'}</label>
                  <input
                    type="number"
                    min={100}
                    max={Math.max(100, summary.withdrawableBalance)}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={`Max ₹${summary.withdrawableBalance}`}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {method === 'upi' ? 'UPI ID *' : 'Bank Account Number *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder={method === 'upi' ? 'e.g. ramesh@ybl' : '6-20 digit account number'}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Account Holder Name *</label>
                  <input
                    type="text"
                    required
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>

              {method === 'bank' && (
                <div className="max-w-xs">
                  <label className="block font-semibold mb-1">IFSC Code *</label>
                  <input
                    type="text"
                    required
                    maxLength={11}
                    value={ifscCode}
                    onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SBIN0001234"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono-num uppercase"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={submitting || summary.withdrawableBalance < 100}
                  className="min-h-[42px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold inline-flex items-center gap-1.5"
                >
                  <Banknote className="w-4 h-4" />
                  <span>{submitting ? 'Submitting...' : 'Submit Withdrawal Request'}</span>
                </button>
                {summary.withdrawableBalance < 100 && (
                  <span className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                    At least ₹100 withdrawable balance is required to request a payout.
                  </span>
                )}
              </div>
            </form>
          )}

          {/* Payout History */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
              {isHi ? 'पेआउट इतिहास' : 'Recent Payout Requests'} ({summary.payouts.length})
            </h3>
            {summary.payouts.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                {isHi
                  ? 'अभी तक कोई पेआउट अनुरोध नहीं किया गया है।'
                  : 'No payout withdrawals requested yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {summary.payouts.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-num font-extrabold text-sm text-[#0B132B] dark:text-white">
                          ₹{p.amount}
                        </span>
                        <span className="font-semibold uppercase text-blue-700 dark:text-blue-400">
                          {p.payout_method}
                        </span>
                        <span className="font-mono-num text-slate-600 dark:text-slate-300">
                          {p.payout_destination}
                          {p.ifsc_code ? ` · ${p.ifsc_code}` : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {p.account_holder_name} · {new Date(p.created_at).toLocaleDateString()}
                        {p.utr_number ? ` · UTR: ${p.utr_number}` : ''}
                        {p.admin_notes ? ` · ${p.admin_notes}` : ''}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold capitalize ${
                        p.status === 'paid'
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                          : p.status === 'rejected'
                            ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {p.status === 'paid' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : p.status === 'rejected' ? (
                        <XCircle className="w-3.5 h-3.5" />
                      ) : (
                        <Clock className="w-3.5 h-3.5" />
                      )}
                      <span>{p.status}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
