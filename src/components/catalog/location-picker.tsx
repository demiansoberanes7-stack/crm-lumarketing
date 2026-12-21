"use client";

import { useState } from "react";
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
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function search(searchText = query) {
    const raw = searchText.trim();
    if (!raw) return;
    const mapUrl = isGoogleMapsUrl(raw);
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
          setMessage(resolved?.error?.message ?? "No pude leer el enlace. Pega la URL completa de Google Maps o escribe la dirección.");
          setBusy(false);
          return;
        }
        queryText = resolved.location.query ?? "";
        if (resolved.location.latitude && resolved.location.longitude) {
          point = { latitude: resolved.location.latitude, longitude: resolved.location.longitude };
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
      if (mapUrl && data[0]) {
        choose(data[0], raw);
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

  function choose(result: NominatimResult, originalMapsUrl = "") {
    const location = locationFromResult(result);
    const originalUrl = originalMapsUrl || (isGoogleMapsUrl(query) ? query.trim() : location.googleMapsUrl);
    onChange({ ...location, googleMapsUrl: originalUrl });
    setResults([]);
    setQuery(result.display_name.split(",").slice(0, 2).join(",").trim());
  }

  function updateAddress(next: PropertyLocation) {
    onChange({ ...next, googleMapsUrl: "" });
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
            onChange={(event) => setQuery(event.target.value)}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text").trim();
              if (isGoogleMapsUrl(pasted)) {
                event.preventDefault();
                setQuery(pasted);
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
        <div className="space-y-1"><Label htmlFor="ub-estado">Estado</Label><Input id="ub-estado" value={value.estado} onChange={(e) => updateAddress({ ...value, estado: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-ciudad">Ciudad</Label><Input id="ub-ciudad" value={value.ciudad} onChange={(e) => updateAddress({ ...value, ciudad: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-colonia">Colonia / fraccionamiento</Label><Input id="ub-colonia" value={value.colonia} onChange={(e) => updateAddress({ ...value, colonia: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-calle">Calle</Label><Input id="ub-calle" value={value.calle} onChange={(e) => updateAddress({ ...value, calle: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-cp">Código postal</Label><Input id="ub-cp" value={value.codigoPostal} onChange={(e) => updateAddress({ ...value, codigoPostal: e.target.value })} /></div>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="ub-maps-url">Enlace original de Google Maps</Label><Input id="ub-maps-url" value={value.googleMapsUrl} onChange={(e) => onChange({ ...value, googleMapsUrl: e.target.value })} placeholder="https://maps.app.goo.gl/…" /></div>
      </div>
    </div>
  );
}
