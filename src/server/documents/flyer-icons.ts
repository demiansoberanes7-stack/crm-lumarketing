import type { PropertySpecKey } from "@/lib/catalog/property-specs";

/** Small monochrome line icons matching the commercial inventory spec cards. */
export function flyerSpecIconSvg(key: PropertySpecKey, stroke: string): string {
  const drawings: Record<PropertySpecKey, string> = {
    surface: '<path d="m4 17 13-13 4 4L8 21H4z"/><path d="m14 7 3 3m-6 0 2 2m-5 1 2 2"/>',
    rooms: '<path d="M3 19v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7"/><path d="M3 15h18M6 10V7a2 2 0 0 1 2-2h3v5m2 0V5h3a2 2 0 0 1 2 2v3M3 19v2m18-2v2"/>',
    bathrooms: '<path d="M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M6 12V7a2 2 0 0 1 4 0v1m-6 4h16M8 20v2m8-2v2"/>',
    parking: '<path d="m3 15 2-6a3 3 0 0 1 3-2h8a3 3 0 0 1 3 2l2 6v4h-2v-2H5v2H3z"/><path d="M5 14h14M7 10h10"/><circle cx="7" cy="16" r="1"/><circle cx="17" cy="16" r="1"/>',
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${drawings[key]}</svg>`;
}
