import type { FichaDesign } from "@/lib/business-settings";
import { isCoordinateKey } from "@/lib/catalog/property-specs";

/** Fields safe to include in public fichas and flyers, honoring business visibility settings. */
export function publicCharacteristics(value: Record<string, unknown>, design: FichaDesign) {
  const privateKey = /(asesor.?id|supplier.?id|comisi[oó]n|honorario|propietario|nota.?interna|observaci[oó]n.?interna|documento|^rd[a-z0-9]{10,}$)/i;
  return Object.fromEntries(Object.entries(value).filter(([key]) => {
    if (privateKey.test(key) || isCoordinateKey(key)) return false;
    const normalized = key.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!design.showAdvisor && /(asesor|advisor|agente)/.test(normalized)) return false;
    if (!design.showLocation && /(ubicacion|colonia|ciudad|calle|codigo postal|estado|municipio)/.test(normalized)) return false;
    if (!design.showRooms && /(recamara|recamaras)/.test(normalized)) return false;
    if (!design.showBathrooms && /(bano|banos|medio bano)/.test(normalized)) return false;
    if (!design.showParking && /(auto|estacionamiento|parking)/.test(normalized)) return false;
    if (!design.showSurface && /(superficie|terreno|construccion|m2|m²)/.test(normalized)) return false;
    if (!design.showFinancing && /(financiamiento|financing)/.test(normalized)) return false;
    if (!design.showCode && /(codigo|code)/.test(normalized)) return false;
    return true;
  }));
}
