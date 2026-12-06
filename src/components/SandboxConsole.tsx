import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CarFront,
  CheckCircle2,
  Cpu,
  Database,
  Flame,
  FlaskConical,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tractor,
  Truck,
  User as UserIcon,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest, BirEnvMode, setAuthToken } from '../lib/api';
import { getFirebaseProjectId, isFirebaseReady, testFirestoreConnection } from '../lib/firebase';
import { PublicConfig, User } from '../types';

interface SandboxPersona {
  key: string;
  userId: string;
  role: string;
  label: string;
  mobile: string;
  hint: string;
}

interface SandboxStateResponse {
  mode: 'test';
  dbFile: string;
  liveDbProtected: boolean;
  razorpayTestMode: boolean;
  summary: Record<string, number>;
  personas: SandboxPersona[];
}

interface SandboxConsoleProps {
  open: boolean;
  onClose: () => void;
  config: PublicConfig | null;
  user: User | null;
  envMode: BirEnvMode;
  onSwitchEnvMode: (nextMode: BirEnvMode) => Promise<void>;
  onUserSwitched: (user: User) => Promise<void> | void;
  onRefreshData: () => Promise<void> | void;
  onNavigateTab: (tab: string) => void;
}

export function SandboxConsole({
  open,
  onClose,
  config,
  user,
  envMode,
  onSwitchEnvMode,
  onUserSwitched,
  onRefreshData,
  onNavigateTab,
}: SandboxConsoleProps) {
  const [stateData, setStateData] = useState<SandboxStateResponse | null>(null);
  const [loadingState, setLoadingState] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmSwitchLive, setConfirmSwitchLive] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [latestIds, setLatestIds] = useState<{
    orderId?: string;
    rideId?: string;
    deliveryId?: string;
    bookingId?: string;
  }>({});
  const [firebaseStatus, setFirebaseStatus] = useState<string | null>(null);

  const loadSandboxState = useCallback(async () => {
    if (envMode !== 'test') return;
    setLoadingState(true);
    try {
      const res = await apiRequest<SandboxStateResponse>('/api/sandbox/state');
      setStateData(res);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load sandbox status.',
      });
    } finally {
      setLoadingState(false);
    }
  }, [envMode]);

  useEffect(() => {
    if (open && envMode === 'test') {
      void loadSandboxState();
    }
  }, [open, envMode, loadSandboxState]);

  if (!open) return null;

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    setFeedback(null);
    try {
      await fn();
      await loadSandboxState();
      await onRefreshData();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Sandbox action failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSwitchPersona = async (persona: SandboxPersona) => {
    await runAction(`role-${persona.key}`, async () => {
      const res = await apiRequest<{ token: string; user: User; switchedPersona: SandboxPersona }>(
        '/api/sandbox/switch-role',
        {
          method: 'POST',
          body: { roleKey: persona.key, userId: persona.userId },
        }
      );
      if (res.token) setAuthToken(res.token, 'test');
      await onUserSwitched(res.user);
      setFeedback({
        kind: 'info',
        text: `Switched to ${persona.label} (${res.user.full_name} · OTP: 123456).`,
      });
    });
  };

  const handleResetSandbox = async () => {
    setConfirmReset(false);
    await runAction('reset', async () => {
      const res = await apiRequest<{ ok: boolean; message: string; wipedTables: number }>('/api/sandbox/reset', {
        method: 'POST',
      });
      setLatestIds({});
      setFeedback({
        kind: 'info',
        text: `${res.message} (${res.wipedTables} tables refreshed).`,
      });
    });
  };

  const handleCheckFirebase = async () => {
    setBusyAction('firebase');
    setFeedback(null);
    try {
      const probe = await testFirestoreConnection();
      const proj = getFirebaseProjectId();
      if (probe.ok) {
        setFirebaseStatus(`Connected to Firestore (${proj || 'active'}) & Test Auth ready`);
        setFeedback({
          kind: 'info',
          text: `Firebase Firestore health probe passed (Project: ${proj || 'configured'}).`,
        });
      } else {
        setFirebaseStatus(probe.error || 'Probe warning');
        setFeedback({ kind: 'error', text: probe.error || 'Firestore probe failed.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const personaIcon = (key: string) => {
    switch (key) {
      case 'customer':
        return UserIcon;
      case 'service_provider':
        return Wrench;
      case 'technician':
        return Cpu;
      case 'ride_driver':
        return CarFront;
      case 'mechanic':
        return ShieldAlert;
      case 'delivery_partner':
        return Truck;
      case 'seller':
        return Store;
      case 'machine_owner':
        return Tractor;
      case 'manager':
        return Users;
      case 'admin':
      default:
        return UserCog;
    }
  };

  return (
    <div className="fixed inset-0 z-[65] bg-slate-950/70 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        {/* Sticky Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-amber-500 via-amber-400 to-orange-500 text-slate-950 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-950 text-amber-400 flex items-center justify-center shrink-0">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-extrabold text-base truncate">BIR Sandbox Testing Console</h2>
              <p className="text-[11px] font-bold text-slate-900/80 truncate">
                {envMode === 'test'
                  ? `Isolated Test DB: ${config?.dbLabel || 'marketplace_test.db'} · LIVE Data Protected`
                  : `LIVE Mode Active: ${config?.dbLabel || 'marketplace.db'}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sandbox Console"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-950/15 hover:bg-slate-950/25 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {feedback && (
            <div
              className={`p-3 rounded-2xl border text-xs font-medium flex items-start gap-2 ${
                feedback.kind === 'error'
                  ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Environment Guard & Controls */}
          <section className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-600" />
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  Environment Isolation & DB Status
                </span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold ${
                  envMode === 'test'
                    ? 'bg-amber-200 text-amber-950'
                    : 'bg-emerald-200 text-emerald-950'
                }`}
              >
                {envMode === 'test' ? 'TEST SANDBOX' : 'LIVE PROTECTED'}
              </span>
            </div>

            {envMode === 'test' && stateData?.summary && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {[
                  ['Users', stateData.summary.users],
                  ['Bookings', stateData.summary.bookings],
                  ['Orders', stateData.summary.shopOrders],
                  ['Rides', stateData.summary.rides],
                  ['Parcels', stateData.summary.deliveries],
                ].map(([lbl, val]) => (
                  <div
                    key={String(lbl)}
                    className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center"
                  >
                    <div className="text-[10px] font-semibold text-slate-500">{lbl}</div>
                    <div className="font-mono-num font-extrabold text-sm text-slate-900 dark:text-white">{val}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {envMode === 'test' && (
                <>
                  {!confirmReset ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setConfirmReset(true)}
                      className="min-h-[38px] px-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset & Re-Seed Test DB</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-2.5 py-1 rounded-xl">
                      <span className="text-[11px] font-bold text-red-700 dark:text-red-300">Wipe TEST DB only?</span>
                      <button
                        type="button"
                        onClick={handleResetSandbox}
                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold"
                      >
                        Confirm Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </>
              )}

              {config?.allowEnvSwitch && (
                <>
                  {envMode === 'test' ? (
                    !confirmSwitchLive ? (
                      <button
                        type="button"
                        onClick={() => setConfirmSwitchLive(true)}
                        className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Switch to LIVE Mode</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-xl">
                        <span className="text-[11px] font-bold">Enter LIVE DB?</span>
                        <button
                          type="button"
                          onClick={async () => {
                            setConfirmSwitchLive(false);
                            await onSwitchEnvMode('live');
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                        >
                          Confirm LIVE
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmSwitchLive(false)}
                          className="px-2 py-1 rounded-lg text-[11px] font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await onSwitchEnvMode('test');
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span>Return to TEST Sandbox</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </section>

          {envMode !== 'test' ? (
            <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200 space-y-2">
              <div className="font-extrabold">Sandbox Simulators Disabled in LIVE Mode</div>
              <p>
                LIVE mode protects real user data (`marketplace.db`) and disables all dummy order generators, role switchers,
                and mock driver controls. Switch back to TEST Sandbox above to test safely.
              </p>
            </div>
          ) : (
            <>
              {/* 10-Role One-Tap Persona Switcher */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-extrabold text-sm text-slate-900 dark:text-white">
                    One-Tap Role Switcher (All 10 Roles · OTP: 123456)
                  </h3>
                  <button
                    type="button"
                    onClick={loadSandboxState}
                    disabled={loadingState}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingState ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(stateData?.personas || []).map((p) => {
                    const Icon = personaIcon(p.key);
                    const isCurrent = user?.id === p.userId;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleSwitchPersona(p)}
                        className={`p-3 rounded-2xl border text-left transition-all flex items-start gap-2.5 ${
                          isCurrent
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 ring-1 ring-blue-600'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-blue-400'
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            isCurrent ? 'bg-blue-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{p.label}</span>
                            {isCurrent && (
                              <span className="text-[10px] font-extrabold text-blue-700 dark:text-blue-300 shrink-0">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">{p.mobile} · role: {p.role}</div>
                          <div className="text-[10px] text-slate-500 truncate mt-0.5">{p.hint}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Module End-to-End Simulators */}
              <section className="space-y-3">
                <h3 className="font-display font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  <span>Module Simulators & Live State Steppers</span>
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Shopping Order Simulator */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold flex items-center gap-1.5">
                        <ShoppingBag className="w-4 h-4 text-emerald-600" /> BIR Shopping
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab('shop');
                          onClose();
                        }}
                        className="text-[11px] font-bold text-blue-600 hover:underline"
                      >
                        Open →
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          runAction('sim-order-create', async () => {
                            const res = await apiRequest<{ order: { id: string; order_code: string } }>(
                              '/api/sandbox/simulate/order',
                              { method: 'POST', body: { action: 'create' } }
                            );
                            setLatestIds((p) => ({ ...p, orderId: res.order.id }));
                            setFeedback({ kind: 'info', text: `Created dummy order ${res.order.order_code}.` });
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold"
                      >
                        + Dummy Order
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null || !latestIds.orderId}
                        onClick={() =>
                          runAction('sim-order-adv', async () => {
                            const res = await apiRequest<{ order: { order_code: string; order_status: string } }>(
                              '/api/sandbox/simulate/order',
                              { method: 'POST', body: { action: 'advance', orderId: latestIds.orderId } }
                            );
                            setFeedback({
                              kind: 'info',
                              text: `Order ${res.order.order_code} -> ${res.order.order_status}.`,
                            });
                          })
                        }
                        className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 disabled:opacity-40 text-[11px] font-bold"
                      >
                        Advance Order
                      </button>
                    </div>
                  </div>

                  {/* Ride Simulator */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold flex items-center gap-1.5">
                        <CarFront className="w-4 h-4 text-blue-600" /> BIR Ride Tracking
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab('ride');
                          onClose();
                        }}
                        className="text-[11px] font-bold text-blue-600 hover:underline"
                      >
                        Open →
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          runAction('sim-ride-create', async () => {
                            const res = await apiRequest<{ ride: { id: string; ride_code: string } }>(
                              '/api/sandbox/simulate/ride',
                              { method: 'POST', body: { action: 'create', vehicleType: 'auto' } }
                            );
                            setLatestIds((p) => ({ ...p, rideId: res.ride.id }));
                            setFeedback({ kind: 'info', text: `Created dummy ride ${res.ride.ride_code} (mock driver assigned).` });
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold"
                      >
                        + Dummy Ride
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          runAction('sim-ride-adv', async () => {
                            const targetId = latestIds.rideId || 'ride_test_01';
                            const res = await apiRequest<{ ride: { ride_code: string; status: string } }>(
                              '/api/sandbox/simulate/ride',
                              { method: 'POST', body: { action: 'advance', rideId: targetId } }
                            );
                            setFeedback({
                              kind: 'info',
                              text: `Ride ${res.ride.ride_code} moved to "${res.ride.status}" with GPS update.`,
                            });
                          })
                        }
                        className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                      >
                        Step Ride GPS
                      </button>
                    </div>
                  </div>

                  {/* Delivery Simulator */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-indigo-600" /> Parcel Delivery
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab('delivery');
                          onClose();
                        }}
                        className="text-[11px] font-bold text-blue-600 hover:underline"
                      >
                        Open →
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          runAction('sim-del-create', async () => {
                            const res = await apiRequest<{ delivery: { id: string; tracking_code: string } }>(
                              '/api/sandbox/simulate/delivery',
                              { method: 'POST', body: { action: 'create' } }
                            );
                            setLatestIds((p) => ({ ...p, deliveryId: res.delivery.id }));
                            setFeedback({ kind: 'info', text: `Created dummy parcel ${res.delivery.tracking_code}.` });
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-bold"
                      >
                        + Dummy Parcel
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          runAction('sim-del-adv', async () => {
                            const targetId = latestIds.deliveryId || 'del_test_01';
                            const res = await apiRequest<{ delivery: { tracking_code: string; status: string; eta_minutes: number } }>(
                              '/api/sandbox/simulate/delivery',
                              { method: 'POST', body: { action: 'advance', deliveryId: targetId } }
                            );
                            setFeedback({
                              kind: 'info',
                              text: `Parcel ${res.delivery.tracking_code} -> ${res.delivery.status} (ETA ${res.delivery.eta_minutes}m).`,
                            });
                          })
                        }
                        className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                      >
                        Step Delivery ETA
                      </button>
                    </div>
                  </div>

                  {/* Repair / Home / Emergency Booking Simulator */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold flex items-center gap-1.5">
                        <Wrench className="w-4 h-4 text-orange-600" /> Repair / Home / SOS
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab('bookings');
                          onClose();
                        }}
                        className="text-[11px] font-bold text-blue-600 hover:underline"
                      >
                        Open →
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(['repair', 'home', 'emergency'] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            runAction(`sim-bk-${k}`, async () => {
                              const res = await apiRequest<{ booking: { id: string; booking_code: string } }>(
                                '/api/sandbox/simulate/booking',
                                { method: 'POST', body: { action: 'create', kind: k } }
                              );
                              setLatestIds((p) => ({ ...p, bookingId: res.booking.id }));
                              setFeedback({
                                kind: 'info',
                                text: `Created ${k} booking ${res.booking.booking_code} (ready for Razorpay Test Payment).`,
                              });
                            })
                          }
                          className="px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-bold capitalize"
                        >
                          + {k}
                        </button>
                      ))}
                      {latestIds.bookingId && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            runAction('sim-bk-adv', async () => {
                              const res = await apiRequest<{ booking: { booking_code: string; status: string } }>(
                                '/api/sandbox/simulate/booking',
                                { method: 'POST', body: { action: 'advance', bookingId: latestIds.bookingId } }
                              );
                              setFeedback({
                                kind: 'info',
                                text: `Booking ${res.booking.booking_code} -> ${res.booking.status}.`,
                              });
                            })
                          }
                          className="px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                        >
                          Advance
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Maps, Notifications & Firebase Quick Probes */}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runAction('mock-drivers', async () => {
                        const res = await apiRequest<{ updated: Array<{ id: string }> }>(
                          '/api/sandbox/simulate/mock-drivers',
                          { method: 'POST', body: { lat: 25.2602, lng: 83.2683 } }
                        );
                        setFeedback({
                          kind: 'info',
                          text: `Updated GPS coordinates for ${res.updated.length} mock Chandauli drivers/mechanics.`,
                        });
                      })
                    }
                    className="min-h-[38px] px-3.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Move Mock Drivers GPS</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      runAction('ping-notif', async () => {
                        await apiRequest('/api/sandbox/simulate/notification', {
                          method: 'POST',
                          body: {
                            title: 'Sandbox SSE Test Notification',
                            body: 'Live notification channel, badge count, and SSE listener verified.',
                          },
                        });
                        setFeedback({ kind: 'info', text: 'Sent real-time SSE notification ping to active user.' });
                      })
                    }
                    className="min-h-[38px] px-3.5 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-200 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Test Push Notification</span>
                  </button>

                  {isFirebaseReady() && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleCheckFirebase}
                      className="min-h-[38px] px-3.5 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-200 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>Verify Firebase / Firestore</span>
                    </button>
                  )}
                </div>

                {firebaseStatus && (
                  <div className="text-[11px] font-semibold text-orange-700 dark:text-orange-300">
                    Firebase: {firebaseStatus}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
