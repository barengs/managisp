import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, RotateCcw } from 'lucide-react';

interface MapPickerProps {
  lat: string;
  lang: string;
  onChange: (lat: string, lang: string) => void;
}

// Palengaan Dajah, Kec. Palengaan, Kab. Pamekasan, Jawa Timur
const DEFAULT_CENTER: [number, number] = [-7.0331, 113.42];
const DEFAULT_ZOOM = 14;

function createPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'managisp-map-pin',
    html: `<div style="width:24px;height:24px;display:flex;align-items:center;justify-content:center;transform:translate(-12px,-24px);">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="#0ea5e9" stroke="#ffffff" stroke-width="2">
        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
        <circle cx="12" cy="9" r="2.5" fill="#ffffff" stroke="none"/>
      </svg>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export const MapPicker: React.FC<MapPickerProps> = ({ lat, lang, onChange }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const parsedLat = lat.trim() !== '' ? Number(lat) : NaN;
  const parsedLng = lang.trim() !== '' ? Number(lang) : NaN;
  const hasCoords = Number.isFinite(parsedLat) && Number.isFinite(parsedLng);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = hasCoords ? [parsedLat, parsedLng] : DEFAULT_CENTER;
    const initialZoom = hasCoords ? 16 : DEFAULT_ZOOM;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const setOrMoveMarker = (latVal: number, lngVal: number, notify: boolean) => {
      if (!markerRef.current) {
        const m = L.marker([latVal, lngVal], {
          draggable: true,
          icon: createPinIcon(),
        }).addTo(map);
        m.on('dragend', () => {
          const pos = m.getLatLng();
          onChangeRef.current(pos.lat.toFixed(6), pos.lng.toFixed(6));
        });
        markerRef.current = m;
      } else {
        markerRef.current.setLatLng([latVal, lngVal]);
      }
      if (notify) {
        onChangeRef.current(latVal.toFixed(6), lngVal.toFixed(6));
      }
    };

    if (hasCoords) {
      setOrMoveMarker(parsedLat, parsedLng, false);
    }

    map.on('click', (e: L.LeafletMouseEvent) => {
      setOrMoveMarker(e.latlng.lat, e.latlng.lng, true);
    });

    mapRef.current = map;
    const timer = window.setTimeout(() => map.invalidateSize(), 120);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (hasCoords) {
      if (!markerRef.current) {
        const m = L.marker([parsedLat, parsedLng], {
          draggable: true,
          icon: createPinIcon(),
        }).addTo(map);
        m.on('dragend', () => {
          const pos = m.getLatLng();
          onChangeRef.current(pos.lat.toFixed(6), pos.lng.toFixed(6));
        });
        markerRef.current = m;
      } else {
        const curr = markerRef.current.getLatLng();
        if (Math.abs(curr.lat - parsedLat) > 1e-6 || Math.abs(curr.lng - parsedLng) > 1e-6) {
          markerRef.current.setLatLng([parsedLat, parsedLng]);
          map.panTo([parsedLat, parsedLng]);
        }
      }
    } else if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
  }, [hasCoords, parsedLat, parsedLng]);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation || !mapRef.current) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = pos.coords.latitude;
        const ln = pos.coords.longitude;
        onChange(la.toFixed(6), ln.toFixed(6));
        mapRef.current?.setView([la, ln], 16);
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  return (
    <div className="flex flex-col h-full gap-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-slate-400">Klik peta atau geser pin untuk lat/lang</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUseMyLocation}
            title="Gunakan lokasi GPS saat ini"
            className="flex items-center gap-1 px-2 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" /> GPS
          </button>
          {hasCoords && (
            <button
              type="button"
              onClick={() => onChange('', '')}
              title="Kosongkan koordinat"
              className="flex items-center gap-1 px-2 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>
      </div>
      <div
        ref={containerRef}
        className="w-full h-64 lg:flex-1 lg:min-h-[290px] rounded-xs overflow-hidden border border-slate-700 bg-slate-950 z-0"
      />
      <div className="text-[11px] text-slate-400 flex items-center justify-between">
        <span>
          {hasCoords ? `Titik terpilih: ${parsedLat.toFixed(6)}, ${parsedLng.toFixed(6)}` : 'Belum ada titik lokasi dipilih'}
        </span>
      </div>
    </div>
  );
};
