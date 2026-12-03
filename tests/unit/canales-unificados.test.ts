import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "..", "..");
const leer = (archivo: string) => readFileSync(path.join(RAIZ, archivo), "utf8");

describe("Canales unificados", () => {
  it("el catálogo incluye todos los canales implementados", () => {
    const catalogo = leer("src/lib/channels.ts");
    for (const canal of [
      "whatsapp",
      "instagram",
      "messenger",
      "tiktok",
      "google_business",
      "comments",
      "mercado_libre",
      "webchat",
    ]) {
      expect(catalogo).toContain(`"${canal}"`);
    }
  });

  it("la bandeja une el correo con el resto de canales", () => {
    const bandeja = leer("src/components/inbox/conversation-list.tsx");
    expect(bandeja).toContain('href="/inbox?channel=email"');
    expect(bandeja).toContain('data-channel={ch}');
    expect(bandeja).toContain('data-channel="email"');
  });

  it("los webhooks de Meta no se abren solo porque TikTok esté encendido", () => {
    for (const archivo of [
      "src/app/api/webhooks/ig/[webhookToken]/route.ts",
      "src/app/api/webhooks/messenger/[webhookToken]/route.ts",
    ]) {
      expect(leer(archivo)).not.toContain('isChannelEnabled("tiktok")');
    }
  });

  it("el ejemplo de entorno documenta las credenciales necesarias", () => {
    const ejemplo = leer(".env.example");
    for (const nombre of [
      "META_APP_SECRET",
      "ZERNIO_BASE_URL",
      "WAHA_BASE_URL",
      "WAHA_API_KEY",
      "IG_GRAPH_BASE_URL",
      "GOOGLE_BUSINESS",
      "AUTH_SMTP_HOST",
      "AUTH_IMAP_HOST",
      "TRUSTED_ORIGINS",
    ]) {
      expect(ejemplo).toContain(nombre);
    }
  });

  it("habilita por defecto los canales en despliegues Compose nuevos", () => {
    const compose = leer("docker-compose.yml");
    const production = leer(".env.production.example");
    const channels = "whatsapp,instagram,messenger,tiktok,comments,mercado_libre,webchat";
    expect(compose).toContain(`CHANNELS: \${CHANNELS:-${channels}}`);
    expect(compose).toContain("GOOGLE_BUSINESS: ${GOOGLE_BUSINESS:-on}");
    expect(production).toContain(`CHANNELS=${channels}`);
    expect(production).toContain("GOOGLE_BUSINESS=on");
  });
});
