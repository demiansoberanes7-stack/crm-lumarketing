/**
 * Proveedores de IA que el CRM sabe usar como respaldo: todos hablan el formato
 * de OpenAI. La lista es cerrada a propósito: una dirección escrita a mano
 * dejaría que alguien apuntara el servidor a la red interna.
 */
export const AI_PROVIDERS = {
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai", keysUrl: "https://console.groq.com/keys", modelHint: "openai/gpt-oss-120b" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api", keysUrl: "https://openrouter.ai/keys", modelHint: "proveedor/modelo" },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com", keysUrl: "https://platform.openai.com/api-keys", modelHint: "el nombre exacto del modelo" },
  mistral: { label: "Mistral", baseUrl: "https://api.mistral.ai", keysUrl: "https://console.mistral.ai/api-keys", modelHint: "mistral-small-latest" },
} as const;
export type AiProviderId = keyof typeof AI_PROVIDERS;

/** El que definió quien instaló el CRM con `AI_BACKUP_BASE_URL` (un modelo propio, por ejemplo). */
export const SERVER_PROVIDER = "servidor";
export const AI_BACKUP_PROVIDERS = ["groq", "openrouter", "openai", "mistral", SERVER_PROVIDER] as const satisfies readonly (AiProviderId | typeof SERVER_PROVIDER)[];
export type AiBackupProvider = (typeof AI_BACKUP_PROVIDERS)[number];

export type AiBackupSummary = {
  configured: boolean;
  /** Hay datos, pero se cifraron con otra llave: hay que volver a guardarlos. */
  unreadable: boolean;
  provider: AiBackupProvider | null;
  model: string;
  last4: string | null;
  enabled: boolean;
  /** El respaldo contesta primero y el principal queda de reserva. */
  primary: boolean;
  options: { id: AiBackupProvider; label: string; keysUrl: string | null; modelHint: string }[];
};
