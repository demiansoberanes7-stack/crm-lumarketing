"use client";

import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { isGoogleMapsUrl } from "@/lib/google-maps-location";

export type PropertyLocation = {
  pais: string;
  estado: string;
  municipio: string;
  ciudad: string;
  colonia: string;
  calle: string;
  numeroExterior: string;
  numeroInterior: string;
  codigoPostal: string;
  latitud: string;
  longitud: string;
  googleMapsUrl: string;
};

export const EMPTY_LOCATION: PropertyLocation = {
  pais: "", estado: "", municipio: "", ciudad: "", colonia: "",
  calle: "", numeroExterior: "", numeroInterior: "", codigoPostal: "",
  latitud: "", longitud: "", googleMapsUrl: "",
};

const WEB_LINK = /^https?:\/\/\S+$/i;

type NominatimResult = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: Record<string, string>;
};

function locationFromResult(result: NominatimResult): PropertyLocation {
  const address = result.address ?? {};
  return {
    pais: address.country ?? "",
    estado: address.state ?? "",
    municipio: address.municipality ?? address.county ?? address.city ?? "",
    ciudad: address.city ?? address.town ?? address.village ?? "",
    colonia: address.suburb ?? address.neighbourhood ?? address.quarter ?? "",
    calle: address.road ?? "",
    numeroExterior: address.house_number ?? "",
    numeroInterior: "",
    codigoPostal: address.postcode ?? "",
    latitud: result.lat,
    longitud: result.lon,
    googleMapsUrl: "",
  };
}

export function LocationPicker({
  value,
  onChange,
}: {
  value: PropertyLocation;
  onChange: (next: PropertyLocation) => void;
}) {
  // El campo de búsqueda es también donde vive el enlace guardado de Google Maps.
  const [query, setQuery] = useState(value.googleMapsUrl);
  const latest = useRef(value);
  latest.current = value;
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function search(searchText = query) {
    const raw = searchText.trim();
    if (!raw) return;
    const mapUrl = WEB_LINK.test(raw);
    setBusy(true); setMessage(mapUrl ? "Resolviendo enlace de Google Maps…" : "");
    try {
      let queryText = raw;
      let point: { latitude: string; longitude: string } | null = null;
      if (mapUrl) {
        const resolveResponse = await fetch("/api/catalog/location-from-map-url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url: raw }),
        });
        const resolved = await resolveResponse.json().catch(() => null) as {
          location?: { query: string | null; latitude: string | null; longitude: string | null };
          error?: { message?: string };
        } | null;
        if (!resolveResponse.ok || !resolved?.location) {
          setMessage(resolved?.error?.message ?? "No pude leer el enlace, pero quedó guardado. Completa la dirección a mano.");
          setBusy(false);
          return;
        }
        queryText = resolved.location.query ?? "";
        if (resolved.location.latitude && resolved.location.longitude) {
          point = { latitude: resolved.location.latitude, longitude: resolved.location.longitude };
          onChange({ ...latest.current, latitud: point.latitude, longitud: point.longitude, googleMapsUrl: raw });
        }
        if (!point && !queryText) {
          setMessage("El enlace no contiene una dirección o coordenadas reconocibles. Puedes completar los campos manualmente.");
          setBusy(false);
          return;
        }
      }

      const url = point
        ? `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(point.latitude)}&lon=${encodeURIComponent(point.longitude)}`
        : `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=${mapUrl ? 1 : 5}&q=${encodeURIComponent(queryText)}`;
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("No se pudo consultar el geocodificador.");
      const payload = await response.json() as NominatimResult | NominatimResult[];
      const data = Array.isArray(payload) ? payload : [payload];
      if (mapUrl && data[0]?.lat) {
        choose(point ? { ...data[0], lat: point.latitude, lon: point.longitude } : data[0], raw);
        setMessage("Ubicación cargada. Puedes editar manualmente cualquiera de los campos.");
        return;
      }
      setResults(data);
      if (data.length === 0) setMessage("Sin coincidencias. Ajusta la búsqueda o captura la ubicación manualmente.");
    } catch {
      setMessage("No se pudo consultar el mapa. Puedes completar la dirección y las coordenadas manualmente.");
    } finally {
      setBusy(false);
    }
  }

  function choose(result: NominatimResult, mapsUrl = "") {
    onChange({ ...locationFromResult(result), googleMapsUrl: mapsUrl });
    setResults([]);
    setQuery(mapsUrl || result.display_name.split(",").slice(0, 2).join(",").trim());
  }

  function changeQuery(text: string) {
    setQuery(text);
    const link = WEB_LINK.test(text.trim()) ? text.trim() : "";
    if (link === value.googleMapsUrl) return;
    // Un enlace nuevo deja sin efecto el punto que venía del anterior.
    onChange({ ...value, googleMapsUrl: link, ...(link ? { latitud: "", longitud: "" } : {}) });
  }

  const hasPoint = Boolean(value.latitud && value.longitud);
  const lat = Number(value.latitud || 0);
  const lon = Number(value.longitud || 0);
  const delta = 0.004;
  const mapSrc = hasPoint
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${lon - delta}%2C${lat - delta}%2C${lon + delta}%2C${lat + delta}&layer=mapnik&marker=${lat}%2C${lon}`
    : "";

  return (
    <div className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[240px] flex-1 space-y-1">
          <Label htmlFor="ubicacion-buscar">Pega una URL de Google Maps o busca una dirección</Label>
          <Input
            id="ubicacion-buscar"
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text").trim();
              if (isGoogleMapsUrl(pasted)) {
                event.preventDefault();
                changeQuery(pasted);
                void search(pasted);
              }
            }}
            placeholder="https://maps.app.goo.gl/… o Ej. Verona Residencial, Tijuana"
          />
        </div>
        <Button type="button" onClick={() => void search()} disabled={busy || !query.trim()}>{busy ? "Buscando…" : "Buscar en mapa"}</Button>
      </div>
      {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
      {results.length > 0 && <ul className="max-h-40 overflow-y-auto rounded-lg border">
        {results.map((result) => <li key={result.place_id}>
          <button type="button" onClick={() => choose(result)} className="w-full px-3 py-2 text-left text-xs hover:bg-accent">{result.display_name}</button>
        </li>)}
      </ul>}
      {hasPoint && <iframe title="Mapa de la propiedad" src={mapSrc} className="h-48 w-full rounded-lg border" loading="lazy" />}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="ub-estado">Estado</Label><Input id="ub-estado" value={value.estado} onChange={(e) => onChange({ ...value, estado: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-ciudad">Ciudad</Label><Input id="ub-ciudad" value={value.ciudad} onChange={(e) => onChange({ ...value, ciudad: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-colonia">Colonia / fraccionamiento</Label><Input id="ub-colonia" value={value.colonia} onChange={(e) => onChange({ ...value, colonia: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-calle">Calle</Label><Input id="ub-calle" value={value.calle} onChange={(e) => onChange({ ...value, calle: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-cp">Código postal</Label><Input id="ub-cp" value={value.codigoPostal} onChange={(e) => onChange({ ...value, codigoPostal: e.target.value })} /></div>
      </div>
    </div>
  );
}
