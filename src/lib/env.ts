import { z } from "zod";

/**
 * Validación central del entorno.
 *
 * Lazy + memoizada: se evalúa en el primer uso en runtime, nunca al importar.
 * Durante `next build` no hay secretos (la imagen se construye sin ellos), así
 * que en esa fase se aceptan placeholders — los valores reales llegan al boot.
 */

const envSchema = z.object({
  APP_BASE_URL: z.string().url(),
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(16),
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, {
      message:
        "ENCRYPTION_KEY debe ser 32 bytes en base64 (genera con: openssl rand -base64 32)",
    }),
  // `.trim()`: un salto de línea invisible al pegar la variable en el panel del
  // hosting hace que el segmento de la URL no coincida y el webhook responda
  // 404 a TODAS las entregas, sin dejar rastro en la base.
  META_WEBHOOK_VERIFY_TOKEN: z.string().trim().min(8),
  META_APP_SECRET: z.string().optional(),
  REQUIRE_META_SIGNATURE: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  TRUST_PROXY_HEADERS: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  META_GRAPH_API_VERSION: z.string().default("v25.0"),
  META_GRAPH_BASE_URL: z.string().url().default("https://graph.facebook.com"),
  OPENROUTER_API_TOKEN: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api"),
  OPENROUTER_MODEL: z.string().optional(),
  OPENROUTER_JUDGE_MODEL: z.string().optional(),
  /** Modelo de respaldo si el principal falla. Vacío: sin respaldo. */
  OPENROUTER_FALLBACK_MODEL: z.string().optional(),
  // 014/017: canales encendidos, separados por coma. WhatsApp siempre esta on.
  // Ej.: CHANNELS=whatsapp,instagram,messenger. Sin ella, la instancia es solo
  // WhatsApp y las superficies de los demas canales responden 404.
  CHANNELS: z.string().optional(),
  // 015: motor de agenda. Apagado por defecto — sin el, toda la superficie de
  // agenda responde 404 y la UI no la menciona. Ej.: AGENDA=on
  AGENDA: z.string().optional(),
  // Centro de notificaciones (specs/025). Apagado por defecto. Ej.: NOTIFICATIONS=on
  NOTIFICATIONS: z.string().optional(),
  // 016: atribucion de anuncios y reporte a la Conversions API de Meta.
  // Apagada por defecto: sin ella no se captura de que anuncio vino una
  // conversacion, no se le reporta nada a Meta y la superficie da 404.
  // Ej.: ATRIBUCION=on
  ATRIBUCION: z.string().optional(),
  // Reseñas de Google Business Profile: llegan como canal a la Bandeja y se
  // responden desde el compositor. Apagado por defecto (mismo patrón ADR-001):
  // sin la bandera, la superficie responde 404. Ej.: GOOGLE_BUSINESS=on
  GOOGLE_BUSINESS: z.string().optional(),
  // Inteligencia de mercado: tendencias y reportes de búsqueda dentro del CRM.
  // Apagado por defecto (patrón ADR-001): sin la bandera, /inteligencia y
  // /api/intel/* responden 404. Ej.: INTEL=on
  INTEL: z.string().optional(),
  // Monitoreo y Conexión Web (Multi-Instancia): entrega a sitios externos el
  // inventario publicado de TODOS los negocios. Apagado por defecto (ADR-003).
  // Ej.: GLOBAL_CHANNEL=on
  GLOBAL_CHANNEL: z.string().optional(),
  // B4: transcripción de notas de voz. Apagada por defecto; el adaptador
  // acepta proveedores OpenAI-compatible cloud o self-hosted.
  TRANSCRIPTION: z.string().optional(),
  TRANSCRIPTION_PROVIDER: z.enum(["cloud", "self-hosted"]).default("self-hosted"),
  TRANSCRIPTION_BASE_URL: z.string().url().default("http://localhost:8000/v1"),
  TRANSCRIPTION_MODEL: z.string().default("whisper-1"),
  TRANSCRIPTION_API_KEY: z.string().optional(),
  // Código de dos letras (es, en…). Vacío = el proveedor detecta el idioma.
  TRANSCRIPTION_LANGUAGE: z
    .string()
    .trim()
    .regex(/^([a-z]{2})?$/)
    .optional(),
  // 015: bases de los conectores. Solo se sobreescriben para apuntar a los
  // mocks en el self-test; en producción se usan las reales.
  ZOOM_BASE_URL: z.string().url().default("https://api.zoom.us/v2"),
  ZOOM_OAUTH_BASE_URL: z.string().url().default("https://zoom.us"),
  GOOGLE_CAL_BASE_URL: z
    .string()
    .url()
    .default("https://www.googleapis.com/calendar/v3"),
  GOOGLE_OAUTH_BASE_URL: z.string().url().default("https://oauth2.googleapis.com"),
  // Respaldos externos en Google Drive: mismas reglas, solo se tocan en pruebas.
  GOOGLE_ACCOUNTS_BASE_URL: z.string().url().default("https://accounts.google.com"),
  GOOGLE_DRIVE_BASE_URL: z.string().url().default("https://www.googleapis.com"),
  GOOGLE_SHEETS_BASE_URL: z.string().url().default("https://sheets.googleapis.com"),
  // Base abierta de vulnerabilidades (panel de Seguridad); solo se toca en pruebas.
  OSV_BASE_URL: z.string().url().default("https://api.osv.dev"),
  // Términos y avisos públicos; apagados son un borrador que solo ve el operador.
  LEGAL_PAGES: z.string().optional(),
  ALLOW_SIGNUP: z.string().optional(),
  WA_MOCK_ENABLED: z.string().optional(),
  // API key de un cerebro externo que conduzca la conversación por /api/bot/*.
  // Sin ella, toda esa superficie responde 401.
  BOT_API_KEY: z.string().optional(),
  // SMTP global para verificaciones de email de Better Auth.
  AUTH_SMTP_HOST: z.string().optional(),
  AUTH_SMTP_PORT: z.coerce.number().int().positive().default(587),
  AUTH_SMTP_USER: z.string().optional(),
  AUTH_SMTP_PASSWORD: z.string().optional(),
  AUTH_SMTP_FROM: z.string().email().optional(),
  // 008: volumen local de adjuntos (constitución II: sin S3/R2).
  MEDIA_DIR: z.string().default("./.dev-media"),
  // 0088: fotos del catálogo. Se ajustan desde el panel sin tocar código: un
  // negocio con catálogo extenso sube el tope por producto; el de bytes protege
  // el disco compartido, que en hosting de pago único tiene cuota.
  PRODUCT_IMAGE_MAX_BYTES_MB: z.coerce.number().int().min(1).max(40).default(20),
  PRODUCT_IMAGE_MAX_PER_PRODUCT: z.coerce.number().int().min(1).max(30).default(8),
  NODE_ENV: z.string().default("development"),
});

export type Env = z.infer<typeof envSchema>;

const BUILD_PLACEHOLDERS: Record<string, string> = {
  APP_BASE_URL: "http://localhost:3000",
  DATABASE_URL: "postgres://build:build@localhost:5432/build",
  BETTER_AUTH_SECRET: "placeholder-build-secret",
  ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
  META_WEBHOOK_VERIFY_TOKEN: "placeholder-verify-token",
};

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const isBuild = process.env.NEXT_PHASE === "phase-production-build";
  // Los strings vacíos cuentan como ausentes: los compose/paneles suelen
  // inyectar VAR="" para opcionales y eso debe activar los defaults.
  const source = isBuild
    ? { ...BUILD_PLACEHOLDERS, ...stripEmpty(process.env) }
    : stripEmpty(process.env);
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("\n  ");
    throw new Error(
      `Variables de entorno inválidas o faltantes:\n  ${missing}\n` +
        "Revisa .env.example para la guía de cada variable."
    );
  }
  cached = parsed.data;
  return cached;
}

function stripEmpty(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && v !== "") out[k] = v;
  }
  return out;
}

/** true si el entorno de pruebas interno (mocks) está habilitado y NO es producción. */
export function isMockEnabled(): boolean {
  return (
    process.env.WA_MOCK_ENABLED === "true" &&
    process.env.NODE_ENV !== "production"
  );
}

/** B4: la ausencia de la bandera mantiene la transcripción completamente inerte. */
export function isTranscriptionEnabled(): boolean {
  return process.env.TRANSCRIPTION === "on" || process.env.TRANSCRIPTION === "true";
}

/**
 * true si hay proveedor de IA configurado.
 * Accepts an optional DB-stored token as fallback.
 */
export function isAiConfigured(dbToken?: string): boolean {
  const token = process.env.OPENROUTER_API_TOKEN || dbToken;
  return typeof token === "string" && token.trim().length > 0;
}

/**
 * Resolve AI provider token: env var takes priority, DB token as fallback.
 */
export function resolveAiToken(dbToken?: string): string | undefined {
  return process.env.OPENROUTER_API_TOKEN?.trim() || dbToken?.trim() || undefined;
}

/**
 * Resolve AI model: env var takes priority, DB model as fallback.
 */
export function resolveAiModel(dbModel?: string): string | undefined {
  return process.env.OPENROUTER_MODEL?.trim() || dbModel?.trim() || undefined;
}
