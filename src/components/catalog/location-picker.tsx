"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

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
};

export const EMPTY_LOCATION: PropertyLocation = {
  pais: "", estado: "", municipio: "", ciudad: "", colonia: "",
  calle: "", numeroExterior: "", numeroInterior: "", codigoPostal: "",
  latitud: "", longitud: "",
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

  async function search() {
    if (!query.trim()) return;
    setBusy(true); setMessage("");
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(query.trim())}`;
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("No se pudo consultar el geocodificador.");
      const data = await response.json() as NominatimResult[];
      setResults(data);
      if (data.length === 0) setMessage("Sin coincidencias. Ajusta la búsqueda o captura la ubicación manualmente.");
    } catch {
      setMessage("No se pudo consultar el mapa. Puedes capturar latitud y longitud a mano.");
    } finally {
      setBusy(false);
    }
  }

  function choose(result: NominatimResult) {
    onChange(locationFromResult(result));
    setResults([]);
    setQuery(result.display_name.split(",").slice(0, 2).join(",").trim());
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
          <Label htmlFor="ubicacion-buscar">Buscar dirección, colonia, ciudad o código postal</Label>
          <Input id="ubicacion-buscar" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ej. Verona Residencial, Tijuana" />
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
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1"><Label htmlFor="ub-pais">País</Label><Input id="ub-pais" value={value.pais} onChange={(e) => onChange({ ...value, pais: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-estado">Estado</Label><Input id="ub-estado" value={value.estado} onChange={(e) => onChange({ ...value, estado: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-municipio">Municipio</Label><Input id="ub-municipio" value={value.municipio} onChange={(e) => onChange({ ...value, municipio: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-ciudad">Ciudad</Label><Input id="ub-ciudad" value={value.ciudad} onChange={(e) => onChange({ ...value, ciudad: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-colonia">Colonia / fraccionamiento</Label><Input id="ub-colonia" value={value.colonia} onChange={(e) => onChange({ ...value, colonia: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-calle">Calle</Label><Input id="ub-calle" value={value.calle} onChange={(e) => onChange({ ...value, calle: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-exterior">Número exterior</Label><Input id="ub-exterior" value={value.numeroExterior} onChange={(e) => onChange({ ...value, numeroExterior: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-interior">Número interior</Label><Input id="ub-interior" value={value.numeroInterior} onChange={(e) => onChange({ ...value, numeroInterior: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-cp">Código postal</Label><Input id="ub-cp" value={value.codigoPostal} onChange={(e) => onChange({ ...value, codigoPostal: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-lat">Latitud</Label><Input id="ub-lat" value={value.latitud} onChange={(e) => onChange({ ...value, latitud: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="ub-lon">Longitud</Label><Input id="ub-lon" value={value.longitud} onChange={(e) => onChange({ ...value, longitud: e.target.value })} /></div>
      </div>
    </div>
  );
}
