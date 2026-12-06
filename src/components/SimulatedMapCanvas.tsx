import React, { useMemo, useState } from 'react';
import { Crosshair, MapPin, Navigation, RefreshCw, Sparkles } from 'lucide-react';

export interface SimulatedMapPin {
  id: string;
  kind: 'pickup' | 'drop' | 'tracker' | 'driver' | 'mechanic' | 'worker' | 'machine';
  label: string;
  subtitle?: string;
  lat: number;
  lng: number;
  etaMinutes?: number;
  badge?: string;
}

interface SimulatedMapCanvasProps {
  title?: string;
  centerLat?: number | null;
  centerLng?: number | null;
  pins: SimulatedMapPin[];
  routeStart?: { lat: number; lng: number } | null;
  routeEnd?: { lat: number; lng: number } | null;
  trackerLatLng?: { lat: number; lng: number } | null;
  etaMinutes?: number | null;
  statusLabel?: string;
  isTestMode?: boolean;
  onSimulateMove?: () => void | Promise<void>;
  simulateMoveLabel?: string;
  onSelectPin?: (pin: SimulatedMapPin) => void;
}

const DEFAULT_LAT = 25.2685; // Chandauli - DDU Nagar corridor
const DEFAULT_LNG = 83.205;

const CHANDAULI_LANDMARKS = [
  { name: 'Chandauli Sadar', lat: 25.2602, lng: 83.2683 },
  { name: 'Pt. DDU Nagar (MGS)', lat: 25.2838, lng: 83.1156 },
  { name: 'Sakaldiha', lat: 25.335, lng: 83.255 },
  { name: 'Chakia', lat: 25.0562, lng: 83.2208 },
  { name: 'Saiyadraja', lat: 25.2498, lng: 83.3773 },
];

export function SimulatedMapCanvas({
  title = 'Live Simulated Map · Chandauli & Nearby Corridor',
  centerLat,
  centerLng,
  pins,
  routeStart,
  routeEnd,
  trackerLatLng,
  etaMinutes,
  statusLabel,
  isTestMode = true,
  onSimulateMove,
  simulateMoveLabel = 'Simulate GPS Move',
  onSelectPin,
}: SimulatedMapCanvasProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);

  const bounds = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = [];
    if (centerLat != null && centerLng != null) pts.push({ lat: centerLat, lng: centerLng });
    if (routeStart) pts.push(routeStart);
    if (routeEnd) pts.push(routeEnd);
    if (trackerLatLng) pts.push(trackerLatLng);
    pins.forEach((p) => pts.push({ lat: p.lat, lng: p.lng }));

    if (pts.length === 0) {
      CHANDAULI_LANDMARKS.forEach((l) => pts.push({ lat: l.lat, lng: l.lng }));
    }

    let minLat = Math.min(...pts.map((p) => p.lat));
    let maxLat = Math.max(...pts.map((p) => p.lat));
    let minLng = Math.min(...pts.map((p) => p.lng));
    let maxLng = Math.max(...pts.map((p) => p.lng));

    const latSpan = Math.max(0.06, maxLat - minLat);
    const lngSpan = Math.max(0.08, maxLng - minLng);
    minLat -= latSpan * 0.25;
    maxLat += latSpan * 0.25;
    minLng -= lngSpan * 0.25;
    maxLng += lngSpan * 0.25;

    return { minLat, maxLat, minLng, maxLng };
  }, [centerLat, centerLng, pins, routeStart, routeEnd, trackerLatLng]);

  const project = (lat: number, lng: number) => {
    const xPct = ((lng - bounds.minLng) / Math.max(0.0001, bounds.maxLng - bounds.minLng)) * 100;
    const yPct = (1 - (lat - bounds.minLat) / Math.max(0.0001, bounds.maxLat - bounds.minLat)) * 100;
    return {
      x: Math.max(6, Math.min(94, xPct)),
      y: Math.max(10, Math.min(90, yPct)),
    };
  };

  const selectedPin = pins.find((p) => p.id === selectedId) || null;
  const startPt = routeStart ? project(routeStart.lat, routeStart.lng) : null;
  const endPt = routeEnd ? project(routeEnd.lat, routeEnd.lng) : null;
  const trackerPt = trackerLatLng ? project(trackerLatLng.lat, trackerLatLng.lng) : null;

  const handleMoveClick = async () => {
    if (!onSimulateMove) return;
    setMoving(true);
    try {
      await onSimulateMove();
    } finally {
      setMoving(false);
    }
  };

  const pinColor = (kind: SimulatedMapPin['kind']) => {
    switch (kind) {
      case 'pickup':
        return 'bg-emerald-600 border-white text-white';
      case 'drop':
        return 'bg-red-600 border-white text-white';
      case 'tracker':
        return 'bg-amber-500 border-slate-950 text-slate-950';
      case 'mechanic':
        return 'bg-orange-600 border-white text-white';
      case 'machine':
        return 'bg-teal-600 border-white text-white';
      case 'driver':
      case 'worker':
      default:
        return 'bg-blue-700 border-white text-white';
    }
  };

  const pinShortCode = (kind: SimulatedMapPin['kind']) => {
    switch (kind) {
      case 'pickup':
        return 'P';
      case 'drop':
        return 'D';
      case 'tracker':
        return '★';
      case 'mechanic':
        return 'S';
      case 'machine':
        return 'M';
      case 'driver':
        return 'R';
      default:
        return 'W';
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950">
        <div className="flex items-center gap-2 min-w-0">
          <Navigation className="w-4 h-4 text-blue-600 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{title}</div>
            <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
              <span>{isTestMode ? 'Simulated GPS Radar Active' : 'Offline Fallback Map Grid'}</span>
              {statusLabel && <span className="font-semibold text-blue-700 dark:text-blue-400">· {statusLabel}</span>}
              {etaMinutes !== undefined && etaMinutes !== null && (
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">· ETA ~{etaMinutes} min</span>
              )}
            </div>
          </div>
        </div>
        {onSimulateMove && (
          <button
            type="button"
            disabled={moving}
            onClick={handleMoveClick}
            className="min-h-[34px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${moving ? 'animate-spin' : ''}`} />
            <span>{moving ? 'Updating...' : simulateMoveLabel}</span>
          </button>
        )}
      </div>

      {/* Interactive SVG Map Surface */}
      <div className="relative h-64 sm:h-72 bg-gradient-to-br from-sky-50 via-blue-50/50 to-emerald-50 dark:from-slate-950 dark:via-slate-900 dark:to-blue-950/30 overflow-hidden select-none">
        {/* Coordinate Grid + Highway Corridors */}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          <defs>
            <pattern id="birGridPattern" width="12.5" height="12.5" patternUnits="userSpaceOnUse">
              <path
                d="M 12.5 0 L 0 0 0 12.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.25"
                className="text-slate-300/70 dark:text-slate-700/60"
              />
            </pattern>
          </defs>
          <rect width="100" height="100" fill="url(#birGridPattern)" />

          {/* Simulated Arterial Roads */}
          <path
            d="M 4 58 Q 35 45, 62 49 T 96 38"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            className="text-amber-400/50 dark:text-amber-500/30"
          />
          <path
            d="M 28 8 Q 48 48, 55 92"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.9"
            className="text-slate-300/80 dark:text-slate-700/70"
          />

          {/* Active Route Line */}
          {startPt && endPt && (
            <line
              x1={startPt.x}
              y1={startPt.y}
              x2={endPt.x}
              y2={endPt.y}
              stroke="#2563EB"
              strokeWidth="1.5"
              strokeDasharray="2.5 2"
            />
          )}
        </svg>

        {/* Reference Landmarks inside bounds */}
        {CHANDAULI_LANDMARKS.map((lm) => {
          if (
            lm.lat < bounds.minLat ||
            lm.lat > bounds.maxLat ||
            lm.lng < bounds.minLng ||
            lm.lng > bounds.maxLng
          ) {
            return null;
          }
          const pt = project(lm.lat, lm.lng);
          return (
            <div
              key={lm.name}
              style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center opacity-70"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500" />
              <span className="text-[9px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap bg-white/75 dark:bg-slate-900/75 px-1 rounded">
                {lm.name}
              </span>
            </div>
          );
        })}

        {/* User Center Crosshair */}
        {centerLat != null && centerLng != null && (() => {
          const cpt = project(centerLat, centerLng);
          return (
            <div
              style={{ left: `${cpt.x}%`, top: `${cpt.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
            >
              <span className="w-7 h-7 rounded-full border-2 border-blue-500/40 bg-blue-500/15 flex items-center justify-center">
                <Crosshair className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              </span>
            </div>
          );
        })()}

        {/* Interactive Pins */}
        {pins.map((pin) => {
          const pt = project(pin.lat, pin.lng);
          const isSelected = selectedId === pin.id;
          return (
            <button
              key={pin.id}
              type="button"
              onClick={() => {
                setSelectedId(pin.id);
                onSelectPin?.(pin);
              }}
              style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 group focus:outline-none transition-transform ${
                isSelected ? 'scale-125 z-20' : 'hover:scale-110 z-10'
              }`}
              title={pin.label}
            >
              <div
                className={`w-7 h-7 rounded-full border-2 shadow-md flex items-center justify-center text-[11px] font-extrabold ${pinColor(
                  pin.kind
                )} ${pin.kind === 'tracker' ? 'animate-pulse' : ''}`}
              >
                {pinShortCode(pin.kind)}
              </div>
              <span className="hidden sm:block mt-0.5 px-1.5 py-0.5 rounded bg-slate-900/85 text-white text-[9px] font-bold whitespace-nowrap shadow">
                {pin.label.slice(0, 18)}
              </span>
            </button>
          );
        })}

        {/* Live Moving Tracker Indicator if provided separately */}
        {trackerPt && (
          <div
            style={{ left: `${trackerPt.x}%`, top: `${trackerPt.y}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none"
          >
            <div className="w-8 h-8 rounded-full bg-amber-400 border-2 border-slate-950 shadow-lg flex items-center justify-center animate-bounce text-xs font-extrabold text-slate-950">
              GPS
            </div>
          </div>
        )}

        {/* Coordinates Badge */}
        <div className="absolute bottom-2 left-2 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-[10px] font-mono text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
          <Sparkles className="w-3 h-3 text-blue-600" />
          <span>
            Center: {(centerLat ?? DEFAULT_LAT).toFixed(4)}, {(centerLng ?? DEFAULT_LNG).toFixed(4)}
          </span>
        </div>
      </div>

      {/* Selected Pin Info Footer or Legend */}
      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs flex flex-wrap items-center justify-between gap-2">
        {selectedPin ? (
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-blue-600 shrink-0" />
            <div className="truncate">
              <strong className="text-slate-900 dark:text-white">{selectedPin.label}</strong>
              {selectedPin.subtitle && <span className="text-slate-500"> · {selectedPin.subtitle}</span>}
              {selectedPin.etaMinutes !== undefined && (
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {' '}
                  · ~{selectedPin.etaMinutes} min ETA
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-700" /> Driver / Worker
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-orange-600" /> 24x7 Mechanic
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" /> Pickup
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600" /> Drop
            </span>
          </div>
        )}
        <span className="text-[11px] font-mono text-slate-400">{pins.length} pins</span>
      </div>
    </div>
  );
}
