import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import { LocateFixed, MapPin, Navigation, Search, CheckCircle2, Star } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { IndiaStateNode, LocationSelection, MachineListing, PublicConfig, WorkerListing } from '../types';
import { SimulatedMapCanvas, SimulatedMapPin } from './SimulatedMapCanvas';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

interface LocationMapViewProps {
  lang?: string;
  config?: PublicConfig | null;
  indiaLocations: IndiaStateNode[];
  location: LocationSelection;
  onChangeLocation: (next: LocationSelection) => void;
  workers: WorkerListing[];
  machines: MachineListing[];
  onBookWorker: (w: WorkerListing) => void;
  onBookMachine: (m: MachineListing) => void;
  onRefreshCatalog?: () => Promise<void> | void;
  theme: 'light' | 'dark';
}

type SelectedPin =
  | { kind: 'worker'; item: WorkerListing }
  | { kind: 'machine'; item: MachineListing }
  | null;

interface MapsPlaceResult {
  displayName?: string;
  formattedAddress?: string;
  location?: { lat: () => number; lng: () => number };
}

interface MapsAutocompleteSuggestion {
  placePrediction?: {
    text: { text: string };
    toPlace: () => {
      fetchFields: (opts: { fields: string[] }) => Promise<void>;
    } & MapsPlaceResult;
  };
}

interface MapsPolyline {
  setMap: (map: unknown) => void;
  setOptions: (opts: { strokeColor?: string; strokeWeight?: number }) => void;
}

interface MapsAdvancedMarkerElement {
  position?: unknown;
}

function PlacesSearchBox({
  onSelectPlace,
}: {
  onSelectPlace: (place: { label: string; lat: number; lng: number }) => void;
}) {
  const placesLib = useMapsLibrary('places') as unknown as {
    AutocompleteSessionToken: new () => unknown;
    AutocompleteSuggestion: {
      fetchAutocompleteSuggestions: (req: unknown) => Promise<{ suggestions?: MapsAutocompleteSuggestion[] }>;
    };
  } | null;
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<MapsAutocompleteSuggestion[]>([]);
  const sessionTokenRef = useRef<unknown>(null);

  useEffect(() => {
    if (!placesLib || !query.trim()) {
      setSuggestions([]);
      return;
    }
    const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new AutocompleteSessionToken();
    }
    let cancelled = false;
    AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: query,
      includedRegionCodes: ['in'],
      sessionToken: sessionTokenRef.current,
    })
      .then((res: { suggestions?: MapsAutocompleteSuggestion[] }) => {
        if (!cancelled) setSuggestions(res.suggestions || []);
      })
      .catch((err: unknown) => {
        const msg = String(err || '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429') || msg.toLowerCase().includes('quota')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [placesLib, query]);

  const handlePick = async (suggestion: MapsAutocompleteSuggestion) => {
    if (!suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      if (place.location) {
        onSelectPlace({
          label: place.formattedAddress || place.displayName || query,
          lat: place.location.lat(),
          lng: place.location.lng(),
        });
      }
      setQuery('');
      setSuggestions([]);
      sessionTokenRef.current = null;
    } catch (err) {
      const msg = String(err || '');
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429') || msg.toLowerCase().includes('quota')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  return (
    <div className="relative">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Indian village, city, landmark or PIN..."
          className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>
      {suggestions.length > 0 && (
        <ul className="absolute z-30 mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-56 overflow-y-auto">
          {suggestions.map((s, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => handlePick(s)}
                className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-blue-50 dark:hover:bg-slate-800 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
              >
                {s.placePrediction?.text.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoutePolylineLayer({
  origin,
  destination,
  onRouteInfo,
}: {
  origin: { lat: number; lng: number } | null;
  destination: { lat: number; lng: number } | null;
  onRouteInfo: (info: { distanceKm: string; durationMins: string } | null) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes') as unknown as {
    Route: {
      computeRoutes: (r: unknown) => Promise<{
        routes: Array<{
          distanceMeters?: number;
          durationMillis?: number;
          viewport?: unknown;
          createPolylines: () => MapsPolyline[];
        }>;
      }>;
    };
  } | null;
  const polylinesRef = useRef<MapsPolyline[]>([]);

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    if (!map || !routesLib || !origin || !destination) {
      onRouteInfo(null);
      return;
    }

    let cancelled = false;
    const req = {
      origin,
      destination,
      travelMode: 'DRIVING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    routesLib.Route.computeRoutes(req)
      .then(({ routes }) => {
        if (cancelled || !routes?.length) return;
        const primary = routes[0];
        const lines = primary.createPolylines();
        lines.forEach((p) => {
          p.setOptions({ strokeColor: '#1E40AF', strokeWeight: 5 });
          p.setMap(map);
        });
        polylinesRef.current = lines;
        if (primary.viewport) map.fitBounds(primary.viewport as Parameters<typeof map.fitBounds>[0]);
        onRouteInfo({
          distanceKm: ((primary.distanceMeters ?? 0) / 1000).toFixed(1),
          durationMins: String(Math.max(1, Math.round((primary.durationMillis ?? 0) / 60000))),
        });
      })
      .catch((err: unknown) => {
        const msg = String(err || '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429') || msg.toLowerCase().includes('quota')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!cancelled) onRouteInfo(null);
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, routesLib, origin, destination, onRouteInfo]);

  return null;
}

function InteractivePin({
  position,
  background,
  borderColor,
  glyph,
  onClick,
}: {
  position: { lat: number; lng: number };
  background: string;
  borderColor: string;
  glyph: string;
  onClick: (anchor: MapsAdvancedMarkerElement | null) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  return (
    <AdvancedMarker ref={markerRef} position={position} onClick={() => onClick(marker as MapsAdvancedMarkerElement | null)}>
      <Pin background={background} borderColor={borderColor} glyphColor="#FFFFFF">
        <span className="text-[11px] font-bold">{glyph}</span>
      </Pin>
    </AdvancedMarker>
  );
}

export function LocationMapView({
  lang = 'en',
  config,
  indiaLocations,
  location,
  onChangeLocation,
  workers,
  machines,
  onBookWorker,
  onBookMachine,
  onRefreshCatalog,
  theme,
}: LocationMapViewProps) {
  const isHi = lang === 'hi';
  const [selectedPin, setSelectedPin] = useState<SelectedPin>(null);
  const [infoAnchor, setInfoAnchor] = useState<MapsAdvancedMarkerElement | null>(null);
  const [routeTarget, setRouteTarget] = useState<{ lat: number; lng: number } | null>(null);
  const [routeInfo, setRouteInfo] = useState<{ distanceKm: string; durationMins: string } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [showGpsConsent, setShowGpsConsent] = useState(false);
  const [simSelectedPin, setSimSelectedPin] = useState<SimulatedMapPin | null>(null);

  const center = {
    lat: location.lat ?? 21.1458,
    lng: location.lng ?? 79.0882,
  };

  const stateNode = indiaLocations.find((s) => s.state === location.state);
  const districts = stateNode?.districts || [];
  const districtNode = districts.find((d) => d.district === location.district);
  const villages = districtNode?.villagesAndTowns || [];

  const handleRequestGps = () => {
    setShowGpsConsent(false);
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation is not supported by your browser.');
      return;
    }
    setGpsStatus('Detecting your current location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus('Current GPS location locked.');
        onChangeLocation({
          ...location,
          label: 'Current GPS Location',
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        setGpsStatus('Location permission denied. You can select State, District & PIN manually.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleRouteInfo = useCallback((info: { distanceKm: string; durationMins: string } | null) => {
    setRouteInfo(info);
  }, []);

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-lg sm:text-xl text-slate-900 dark:text-white">
              {isHi ? 'अपना इलाका चुनें और नज़दीकी सेवाएँ देखें' : 'Choose Your Area & Nearby Map'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {isHi
                ? 'राज्य, जिला, गाँव या पिन कोड चुनें या GPS बटन दबाएँ।'
                : 'Select State, District, Village/Town, PIN Code or tap Use My GPS.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowGpsConsent(true)}
            className="bir-press min-h-[46px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors"
          >
            <LocateFixed className="w-4 h-4" />
            <span>{isHi ? 'मेरा GPS स्थान लें' : 'Use My Current GPS'}</span>
          </button>
        </div>

        {showGpsConsent && (
          <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs space-y-2">
            <div className="font-bold text-blue-900 dark:text-blue-200">
              {isHi ? 'लोकेशन अनुमति दें?' : 'Allow Location Access?'}
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {isHi
                ? 'BIR केवल आपके नज़दीकी कामगार, मशीनें और दुकानें दिखाने के लिए एक बार आपका GPS स्थान मांगेगा।'
                : 'BIR requests your current GPS coordinates once to discover nearby technicians, shops, and machinery. You can also choose State/District manually below.'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleRequestGps}
                className="px-3.5 py-1.5 rounded-lg bg-blue-700 text-white font-bold"
              >
                {isHi ? 'GPS अनुमति दें' : 'Allow GPS'}
              </button>
              <button
                type="button"
                onClick={() => setShowGpsConsent(false)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
              >
                {isHi ? 'रद्द करें' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {gpsStatus && <p className="text-xs sm:text-sm text-blue-700 dark:text-blue-400 font-medium">{gpsStatus}</p>}

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">{isHi ? 'राज्य (State)' : 'State'}</label>
            <select
              value={location.state}
              onChange={(e) => {
                const stName = e.target.value;
                const st = indiaLocations.find((x) => x.state === stName);
                const d = st?.districts[0];
                const v = d?.villagesAndTowns[0];
                onChangeLocation({
                  state: stName,
                  district: d?.district || '',
                  village: v?.name || '',
                  pinCode: v?.pin || '',
                  lat: v?.lat ?? null,
                  lng: v?.lng ?? null,
                  label: v ? `${v.name}, ${d?.district}` : stName || 'All India',
                  radiusKm: location.radiusKm,
                });
              }}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="">All India</option>
              {indiaLocations.map((s) => (
                <option key={s.state} value={s.state}>
                  {s.state}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">District</label>
            <select
              value={location.district}
              onChange={(e) => {
                const distName = e.target.value;
                const d = districts.find((x) => x.district === distName);
                const v = d?.villagesAndTowns[0];
                onChangeLocation({
                  ...location,
                  district: distName,
                  village: v?.name || '',
                  pinCode: v?.pin || '',
                  lat: v?.lat ?? location.lat,
                  lng: v?.lng ?? location.lng,
                  label: v ? `${v.name}, ${distName}` : distName || location.state,
                });
              }}
              disabled={!location.state}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-50"
            >
              <option value="">All Districts</option>
              {districts.map((d) => (
                <option key={d.district} value={d.district}>
                  {d.district}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Village / City</label>
            <select
              value={location.village}
              onChange={(e) => {
                const vName = e.target.value;
                const v = villages.find((x) => x.name === vName);
                onChangeLocation({
                  ...location,
                  village: vName,
                  pinCode: v?.pin || location.pinCode,
                  lat: v?.lat ?? location.lat,
                  lng: v?.lng ?? location.lng,
                  label: vName ? `${vName}, ${location.district}` : location.district,
                });
              }}
              disabled={!location.district}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-50"
            >
              <option value="">All Villages / Towns</option>
              {villages.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.pin})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">PIN Code</label>
            <input
              type="text"
              maxLength={6}
              value={location.pinCode}
              onChange={(e) => onChangeLocation({ ...location, pinCode: e.target.value })}
              placeholder="e.g. 413102"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono-num"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Service Radius</label>
            <select
              value={location.radiusKm}
              onChange={(e) => onChangeLocation({ ...location, radiusKm: Number(e.target.value) })}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value={15}>Within 15 km</option>
              <option value={30}>Within 30 km</option>
              <option value={60}>Within 60 km</option>
              <option value={0}>All India</option>
            </select>
          </div>
        </div>
      </div>

      {MAPS_API_KEY && !config?.simulatedMapsActive ? (
        <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <PlacesSearchBox
              onSelectPlace={(pl) => {
                setRouteTarget(null);
                onChangeLocation({
                  ...location,
                  label: pl.label,
                  lat: pl.lat,
                  lng: pl.lng,
                });
              }}
            />

            {routeInfo && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-xs">
                <div className="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200">
                  <Navigation className="w-4 h-4" />
                  <span>
                    Route Distance: <span className="font-mono-num">{routeInfo.distanceKm} km</span> · Estimated Travel Time:{' '}
                    <span className="font-mono-num">{routeInfo.durationMins} mins</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setRouteTarget(null)}
                  className="text-blue-700 dark:text-blue-300 font-semibold hover:underline"
                >
                  Clear Route
                </button>
              </div>
            )}

            <div className="w-full h-[420px] sm:h-[500px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
              <GoogleMap
                mapId="DEMO_MAP_ID"
                defaultCenter={center}
                center={center}
                defaultZoom={location.lat ? 10 : 5}
                gestureHandling="greedy"
                colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
              >
                {location.lat !== null && location.lng !== null && (
                  <AdvancedMarker position={{ lat: location.lat, lng: location.lng }}>
                    <Pin background="#0F172A" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                  </AdvancedMarker>
                )}

                {workers
                  .filter((w) => w.lat !== null && w.lng !== null)
                  .map((w) => (
                    <InteractivePin
                      key={w.id}
                      position={{ lat: w.lat!, lng: w.lng! }}
                      background="#1E40AF"
                      borderColor="#FFFFFF"
                      glyph="W"
                      onClick={(anchor) => {
                        setInfoAnchor(anchor);
                        setSelectedPin({ kind: 'worker', item: w });
                      }}
                    />
                  ))}

                {machines
                  .filter((m) => m.lat !== null && m.lng !== null)
                  .map((m) => (
                    <InteractivePin
                      key={m.id}
                      position={{ lat: m.lat!, lng: m.lng! }}
                      background="#059669"
                      borderColor="#FFFFFF"
                      glyph="M"
                      onClick={(anchor) => {
                        setInfoAnchor(anchor);
                        setSelectedPin({ kind: 'machine', item: m });
                      }}
                    />
                  ))}

                {selectedPin && infoAnchor && (
                  <InfoWindow anchor={infoAnchor} onCloseClick={() => setSelectedPin(null)}>
                    <div className="p-1 max-w-[230px] text-slate-900 space-y-1.5">
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{selectedPin.kind === 'worker' ? 'Verified Worker' : 'Available Machine'}</span>
                      </div>
                      <div className="font-bold text-sm">
                        {selectedPin.kind === 'worker' ? selectedPin.item.fullName : selectedPin.item.machineName}
                      </div>
                      <div className="text-xs text-slate-600">
                        {selectedPin.item.village}, {selectedPin.item.district}
                      </div>
                      <div className="text-xs font-semibold text-blue-800">
                        {selectedPin.kind === 'worker'
                          ? `₹${selectedPin.item.hourlyRate}/hr · ₹${selectedPin.item.dailyRate}/day`
                          : `₹${selectedPin.item.hourlyRate}/hr · ₹${selectedPin.item.dailyRate}/day`}
                      </div>
                      {selectedPin.item.ratingAvg > 0 && (
                        <div className="inline-flex items-center gap-1 text-xs text-amber-600 font-semibold">
                          <Star className="w-3 h-3 fill-amber-500" />
                          <span>{selectedPin.item.ratingAvg}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedPin.kind === 'worker') onBookWorker(selectedPin.item);
                            else onBookMachine(selectedPin.item);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-800 text-white text-xs font-semibold"
                        >
                          Book Now
                        </button>
                        {location.lat !== null && location.lng !== null && selectedPin.item.lat !== null && (
                          <button
                            type="button"
                            onClick={() =>
                              setRouteTarget({ lat: selectedPin.item.lat!, lng: selectedPin.item.lng! })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
                          >
                            Directions
                          </button>
                        )}
                      </div>
                    </div>
                  </InfoWindow>
                )}

                <RoutePolylineLayer
                  origin={location.lat !== null && location.lng !== null ? { lat: location.lat, lng: location.lng } : null}
                  destination={routeTarget}
                  onRouteInfo={handleRouteInfo}
                />
              </GoogleMap>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-blue-700" /> Royal Blue Pin (W): Verified Workers ({workers.length})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-emerald-600" /> Emerald Pin (M): Available Machines ({machines.length})
              </span>
            </div>
          </div>
        </APIProvider>
      ) : (
        <div className="space-y-3">
          <SimulatedMapCanvas
            title={
              config?.sandboxEnabled
                ? 'Sandbox Simulated Live Map · Chandauli & Selected Area'
                : 'BIR Simulated Area Map · Chandauli & India'
            }
            centerLat={location.lat ?? 25.2602}
            centerLng={location.lng ?? 83.2683}
            isTestMode={Boolean(config?.sandboxEnabled)}
            pins={[
              ...workers
                .filter((w) => w.lat !== null && w.lng !== null)
                .map((w): SimulatedMapPin => ({
                  id: `w-${w.id}`,
                  kind: w.emergencyReady ? 'mechanic' : (w.workerCategory || '').toLowerCase().includes('driver') ? 'driver' : 'worker',
                  label: w.fullName,
                  subtitle: `${w.workerCategory || 'Partner'} · ₹${w.hourlyRate}/hr`,
                  lat: w.lat!,
                  lng: w.lng!,
                })),
              ...machines
                .filter((m) => m.lat !== null && m.lng !== null)
                .map((m): SimulatedMapPin => ({
                  id: `m-${m.id}`,
                  kind: 'machine',
                  label: m.machineName,
                  subtitle: `${m.district} · ₹${m.dailyRate}/day`,
                  lat: m.lat!,
                  lng: m.lng!,
                })),
            ]}
            onSelectPin={(pin) => setSimSelectedPin(pin)}
            onSimulateMove={
              config?.sandboxEnabled
                ? async () => {
                    await apiRequest('/api/sandbox/simulate/mock-drivers', {
                      method: 'POST',
                      body: { lat: location.lat ?? 25.2602, lng: location.lng ?? 83.2683 },
                    });
                    await onRefreshCatalog?.();
                  }
                : undefined
            }
            simulateMoveLabel="Move Mock Providers GPS"
          />

          {simSelectedPin && (
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">{simSelectedPin.label}</div>
                <div className="text-[11px] text-slate-500">{simSelectedPin.subtitle}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (simSelectedPin.id.startsWith('w-')) {
                    const wid = simSelectedPin.id.slice(2);
                    const found = workers.find((w) => w.id === wid);
                    if (found) onBookWorker(found);
                  } else if (simSelectedPin.id.startsWith('m-')) {
                    const mid = simSelectedPin.id.slice(2);
                    const found = machines.find((m) => m.id === mid);
                    if (found) onBookMachine(found);
                  }
                }}
                className="min-h-[38px] px-4 rounded-xl bg-blue-600 text-white text-xs font-bold"
              >
                Book Selected
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
