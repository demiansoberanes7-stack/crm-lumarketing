export const CHANNEL_PREFIXES = {
  whatsapp: "bsuid:",
  instagram: "ig:",
  messenger: "fb:",
  tiktok: "tt:",
  webchat: "web:",
} as const;

export type IdentityChannel = keyof typeof CHANNEL_PREFIXES;

export function identityPrefixFor(channel: string): string | null {
  return channel in CHANNEL_PREFIXES
    ? CHANNEL_PREFIXES[channel as IdentityChannel]
    : null;
}

export function looksLikeChannelIdentity(identity: string, channel: string): boolean {
  if (channel === "whatsapp") {
    return /^\d+$/.test(identity) || identity.startsWith(CHANNEL_PREFIXES.whatsapp);
  }
  const prefix = identityPrefixFor(channel);
  return prefix ? identity.startsWith(prefix) : false;
}
