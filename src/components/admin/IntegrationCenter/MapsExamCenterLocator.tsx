/**
 * Google Maps Platform Interactive Exam Center & Board Office Locator
 *
 * Uses @vis.gl/react-google-maps (<APIProvider>, <Map as GoogleMap>, <AdvancedMarker>, <Pin>)
 * with mandatory Demo Map ID (`DEMO_MAP_ID`), attribution ID (`gmp_mcp_codeassist_v1_aistudio`),
 * and server-backed Places API (New) lookup via /api/admin/integrations/google_maps/execute.
 */

import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, MapPin, Search } from 'lucide-react';
import { Component, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { executeIntegrationActionApi } from '../../../services/apiClient.ts';
import { Button } from '../../design-system/Button.tsx';

interface PlaceSearchResult {
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  rating: number | null;
}

class MapRenderBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Google Maps preview unavailable: {this.state.message}</span>
        </div>
      );
    }
    return this.props.children;
  }
}

function MapCameraSync({ target }: { target: { lat: number; lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (map && target) {
      map.panTo(target);
      map.setZoom(13);
    }
  }, [map, target]);
  return null;
}

export function MapsExamCenterLocator({ token }: { token: string }) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
  const [query, setQuery] = useState('CBSE Regional Office Delhi');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [places, setPlaces] = useState<PlaceSearchResult[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<PlaceSearchResult | null>(null);
  const [cameraTarget, setCameraTarget] = useState<{ lat: number; lng: number } | null>(null);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim() || !token) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await executeIntegrationActionApi(token, 'google_maps', {
        moduleId: 'admin_panel',
        actionId: 'search_places_maps',
        input: { query: query.trim() },
      });

      if (!res.ok) {
        setErrorMsg(res.message);
        if (res.quotaExceeded && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        return;
      }

      const dataObj = res.data as { places?: PlaceSearchResult[] } | undefined;
      const found = Array.isArray(dataObj?.places) ? dataObj.places : [];
      if (found.length === 0) {
        setPlaces([]);
        setSelectedPlace(null);
        setErrorMsg('No matching centers found for this search.');
      } else {
        setPlaces(found);
        const firstWithCoords = found.find((p) => p.lat !== null && p.lng !== null);
        if (firstWithCoords && firstWithCoords.lat !== null && firstWithCoords.lng !== null) {
          setCameraTarget({ lat: firstWithCoords.lat, lng: firstWithCoords.lng });
          setSelectedPlace(firstWithCoords);
        } else {
          setSelectedPlace(found[0] ?? null);
        }
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to query Google Places API.');
    } finally {
      setBusy(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1">
        <div className="font-bold flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>VITE_GOOGLE_MAPS_API_KEY is not visible in this browser bundle.</span>
        </div>
        <p>You can still verify server-side Places API (New) via Test Connection.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <form onSubmit={(e) => void handleSearch(e)} className="flex flex-col sm:flex-row gap-2">
        <label htmlFor="maps-place-search" className="sr-only">
          Search Exam Center or Public Library
        </label>
        <input
          id="maps-place-search"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search CBSE office, exam center, or library..."
          className="flex-1 min-h-10 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
        />
        <Button type="submit" variant="secondary" disabled={busy}>
          <Search className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{busy ? 'Searching...' : 'Search Places'}</span>
        </Button>
      </form>

      {errorMsg && (
        <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      <MapRenderBoundary>
        <div className="w-full h-72 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
          <APIProvider
            apiKey={apiKey}
            libraries={['marker', 'places']}
            language="en"
            region="IN"
          >
            <GoogleMap
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultCenter={{ lat: 28.6139, lng: 77.209 }}
              defaultZoom={11}
              gestureHandling="cooperative"
              style={{ width: '100%', height: '100%' }}
            >
              <MapCameraSync target={cameraTarget} />
              {places.map((p, idx) =>
                p.lat !== null && p.lng !== null ? (
                  <AdvancedMarker
                    key={`${p.name}-${idx}`}
                    position={{ lat: p.lat, lng: p.lng }}
                    title={p.name}
                    onClick={() => {
                      setSelectedPlace(p);
                      setCameraTarget({ lat: p.lat!, lng: p.lng! });
                    }}
                  >
                    <Pin background="#1d4ed8" glyphColor="#ffffff" borderColor="#1e3a8a" />
                  </AdvancedMarker>
                ) : null
              )}
            </GoogleMap>
          </APIProvider>
        </div>
      </MapRenderBoundary>

      {places.length === 0 && !busy && !errorMsg && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Click <strong>Search Places</strong> to load live Exam Centers, Regional Offices, or Public Libraries directly from Google Places API (New).
        </p>
      )}

      {selectedPlace && (
        <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 text-xs space-y-0.5">
          <div className="font-bold flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
            <MapPin className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>{selectedPlace.name}</span>
          </div>
          <p className="text-slate-600 dark:text-slate-300">{selectedPlace.address}</p>
          {selectedPlace.rating !== null && (
            <p className="font-mono text-[11px] text-slate-500">Rating: {selectedPlace.rating} / 5</p>
          )}
        </div>
      )}

      {places.length > 0 && (
        <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto">
          {places.map((p, idx) => (
            <button
              key={`${p.name}-${idx}-btn`}
              type="button"
              onClick={() => {
                setSelectedPlace(p);
                if (p.lat !== null && p.lng !== null) {
                  setCameraTarget({ lat: p.lat, lng: p.lng });
                }
              }}
              className="text-left p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs cursor-pointer"
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{p.name}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{p.address}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
