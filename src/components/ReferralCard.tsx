import React, { useState } from 'react';
import { Check, Copy, Gift, Share2, Sparkles, Tag, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ReferralSummary } from '../types';

interface ReferralCardProps {
  summary: ReferralSummary | null;
  discountDefault: number;
  onRefresh: () => void;
  onBookNow?: () => void;
}

export function ReferralCard({ summary, discountDefault, onRefresh, onBookNow }: ReferralCardProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [claimCode, setClaimCode] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  if (!summary) return null;

  const rewardAmount = summary.discountAmount || discountDefault || 100;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const inviteLink = `${origin}/?ref=${encodeURIComponent(summary.referralCode)}`;
  const shareText = `Join BIR ("One App. Everything You Need.") using my referral code ${summary.referralCode} and we both get ₹${rewardAmount} off our next booking! ${inviteLink}`;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(summary.referralCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'BIR — Invite & Earn',
          text: shareText,
          url: inviteLink,
        });
        return;
      } catch {
        // user cancelled or share unavailable
      }
    }
    await handleCopyLink();
    setFeedback({ kind: 'info', text: 'Invite link copied! Share it with your friends via WhatsApp or SMS.' });
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimCode.trim()) return;
    setClaiming(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ discountAmount: number; referrerFirstName: string }>('/api/referrals/claim', {
        method: 'POST',
        body: { referralCode: claimCode.trim().toUpperCase() },
      });
      setClaimCode('');
      setFeedback({
        kind: 'info',
        text: `Applied ${res.referrerFirstName}'s referral code! You both received ₹${res.discountAmount} off your next booking.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof Error ? err.message : 'Could not apply referral code.' });
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-800 to-emerald-600 text-white flex items-center justify-center shrink-0">
            <Gift className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Refer Friends & Both Get ₹{rewardAmount} Off
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-xl">
              Share your unique referral code with friends. When they sign up with your code, both of you receive a ₹{rewardAmount} discount voucher for your next worker or machine booking.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 font-mono-num font-bold text-sm text-blue-900 dark:text-blue-300 tracking-wider">
            {summary.referralCode}
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Invite Friend</span>
          </button>
        </div>
      </div>

      {/* Invite Link Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
        <span className="font-mono-num text-slate-600 dark:text-slate-300 truncate max-w-full sm:max-w-md">
          {inviteLink}
        </span>
        <button
          type="button"
          onClick={handleCopyLink}
          className="text-blue-800 dark:text-blue-400 font-semibold hover:underline inline-flex items-center gap-1 shrink-0"
        >
          {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedLink ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
        </button>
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

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Friends Invited</div>
          <div className="font-display font-bold text-lg font-mono-num text-slate-900 dark:text-white mt-0.5">
            {summary.stats.invitedCount}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
          <div className="text-[11px] text-emerald-800 dark:text-emerald-300">Available Discounts</div>
          <div className="font-display font-bold text-lg font-mono-num text-emerald-700 dark:text-emerald-400 mt-0.5">
            {summary.stats.availableCount} (₹{summary.stats.availableDiscountTotal})
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Discounts Used</div>
          <div className="font-display font-bold text-lg font-mono-num text-slate-900 dark:text-white mt-0.5">
            {summary.stats.redeemedCount}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900">
          <div className="text-[11px] text-blue-800 dark:text-blue-300">Total Saved</div>
          <div className="font-display font-bold text-lg font-mono-num text-blue-800 dark:text-blue-400 mt-0.5">
            ₹{summary.stats.totalSaved}
          </div>
        </div>
      </div>

      {/* Claim Friend's Code (only before first booking if not yet referred) */}
      {summary.canClaimCode && (
        <form onSubmit={handleClaim} className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 space-y-2">
          <div className="text-xs font-semibold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Invited by a friend? Enter their referral code before your first booking:</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
              placeholder="e.g. AISM7K2P9Q"
              maxLength={20}
              className="flex-1 min-w-[160px] min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num uppercase"
            />
            <button
              type="submit"
              disabled={claiming || !claimCode.trim()}
              className="min-h-[40px] px-4 rounded-xl bg-blue-800 hover:bg-blue-900 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {claiming ? 'Applying...' : 'Apply Code'}
            </button>
          </div>
        </form>
      )}

      {/* Available Rewards & Invited Friends */}
      <div className="grid md:grid-cols-2 gap-4 text-xs">
        <div className="space-y-2">
          <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-emerald-600" />
            <span>Your Available Booking Vouchers</span>
          </div>
          {summary.availableRewards.length === 0 ? (
            <p className="text-slate-500 p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
              No active discount vouchers yet. Invite a friend to unlock ₹{rewardAmount} off!
            </p>
          ) : (
            <div className="space-y-2">
              {summary.availableRewards.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-bold text-emerald-900 dark:text-emerald-200 font-mono-num">
                      ₹{r.discount_amount} Off Next Booking
                    </div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {r.role_side === 'referred' ? 'Welcome Referral Bonus' : 'Friend Referral Reward'} (up to {summary.maxDiscountPct}% of booking)
                    </div>
                  </div>
                  {onBookNow && (
                    <button
                      type="button"
                      onClick={onBookNow}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold shrink-0"
                    >
                      Use Now
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-blue-700" />
            <span>Invited Friends ({summary.invitedFriends.length})</span>
          </div>
          {summary.invitedFriends.length === 0 ? (
            <p className="text-slate-500 p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
              No friends have joined with your code yet.
            </p>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {summary.invitedFriends.map((f) => (
                <div
                  key={f.id}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{f.referred_name}</div>
                    <div className="text-[11px] text-slate-500 font-mono-num">
                      Joined {new Date(f.created_at).toLocaleDateString('en-IN')}
                    </div>
                  </div>
                  <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                    +₹{f.discount_amount}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
