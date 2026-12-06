import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  FlaskConical,
  ShieldCheck,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

export interface RazorpaySandboxOrderSession {
  kind: 'booking' | 'shop_order' | 'ride' | 'delivery';
  orderId: string;
  amountPaise: number;
  keyId: string;
  preferredMethod: 'upi' | 'razorpay';
  title: string;
  subtitle?: string;
}

interface RazorpayTestModalProps {
  session: RazorpaySandboxOrderSession | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onFailed: (message: string) => void;
}

export function RazorpayTestModal({ session, onClose, onSuccess, onFailed }: RazorpayTestModalProps) {
  const [selectedInstrument, setSelectedInstrument] = useState<'upi' | 'card' | 'netbanking'>(
    session?.preferredMethod === 'upi' ? 'upi' : 'upi'
  );
  const [busyAction, setBusyAction] = useState<'success' | 'failed' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!session) return null;

  const amountInr = Math.round(session.amountPaise / 100);

  const handleSimulate = async (outcome: 'success' | 'failed') => {
    setBusyAction(outcome);
    setLocalError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        simulatedOutcome: 'success' | 'failed';
        razorpay_payment_id?: string;
        razorpay_order_id?: string;
        payment?: { receipt_number?: string; transaction_id?: string };
        order?: { receipt_number?: string; order_code?: string };
        ride?: { receipt_number?: string; ride_code?: string };
        delivery?: { receipt_number?: string; tracking_code?: string };
      }>('/api/sandbox/razorpay/simulate', {
        method: 'POST',
        body: {
          kind: session.kind,
          orderId: session.orderId,
          preferredMethod: selectedInstrument === 'upi' ? 'upi' : 'razorpay',
          methodDetail: selectedInstrument,
          outcome,
        },
      });

      if (outcome === 'failed' || !res.ok) {
        onFailed(`Simulated payment declined for ${session.title} (${session.orderId}). You can retry anytime.`);
        onClose();
        return;
      }

      const receipt =
        res.payment?.receipt_number ||
        res.order?.receipt_number ||
        res.ride?.receipt_number ||
        res.delivery?.receipt_number ||
        res.razorpay_payment_id ||
        'TEST-PAID';
      onSuccess(`Razorpay Test Payment Verified! Receipt: ${receipt} (Sandbox Pay ID: ${res.razorpay_payment_id || 'test'})`);
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to complete simulated test payment.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Razorpay Sandbox Branded Header */}
        <div className="bg-gradient-to-r from-[#0B132B] via-[#172554] to-[#1D4ED8] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide mb-1">
              <FlaskConical className="w-3 h-3" />
              <span>Razorpay Test Mode · Sandbox</span>
            </div>
            <h3 className="font-display font-extrabold text-base truncate">BIR (SANDBOX TEST)</h3>
            <p className="text-[11px] text-blue-100 truncate">
              {session.title} {session.subtitle ? `· ${session.subtitle}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close test payment checkout"
            className="min-h-[36px] min-w-[36px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Amount & Order Metadata */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-slate-500 font-semibold">Test Order ID</div>
              <div className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200">{session.orderId}</div>
              <div className="text-[10px] text-slate-400 font-mono mt-0.5">Key: {session.keyId}</div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-500 font-semibold">Payable (Test)</div>
              <div className="font-display font-extrabold text-2xl tabular-nums text-blue-700 dark:text-blue-400">
                ₹{amountInr}
              </div>
            </div>
          </div>

          {/* Test Payment Method Selector */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Select Test Instrument</div>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setSelectedInstrument('upi')}
                className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                  selectedInstrument === 'upi'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <Smartphone className="w-5 h-5 text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Test UPI ID</div>
                  <div className="text-[11px] font-mono text-slate-500">success@razorpay (Instant Test Verify)</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setSelectedInstrument('card')}
                className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                  selectedInstrument === 'card'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <CreditCard className="w-5 h-5 text-indigo-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Test Visa Card</div>
                  <div className="text-[11px] font-mono text-slate-500">4111 •••• •••• 1111 · Exp 12/30</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setSelectedInstrument('netbanking')}
                className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                  selectedInstrument === 'netbanking'
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <Building2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Test NetBanking</div>
                  <div className="text-[11px] text-slate-500">State Bank of India (Sandbox Simulator)</div>
                </div>
              </button>
            </div>
          </div>

          {localError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {localError}
            </div>
          )}

          {/* Security Guarantee Banner */}
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 text-amber-600" />
            <span>No real money is charged. Server verifies HMAC test signature and updates only marketplace_test.db.</span>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleSimulate('success')}
              className="bir-press min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{busyAction === 'success' ? 'Verifying...' : 'Simulate Success'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleSimulate('failed')}
              className="bir-press min-h-[46px] px-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950 disabled:opacity-60 text-red-700 dark:text-red-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
            >
              <XCircle className="w-4 h-4" />
              <span>{busyAction === 'failed' ? 'Simulating...' : 'Simulate Failure'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
