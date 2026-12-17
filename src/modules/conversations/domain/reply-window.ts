export const WINDOW_MS = 24 * 60 * 60 * 1000;
export const TIKTOK_WINDOW_MS = 48 * 60 * 60 * 1000;
export const HUMAN_AGENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type ReplyWindowState = "open" | "human_agent" | "closed";

export function isWindowOpenFor(
  lastInboundAt: Date | null,
  windowMs: number,
  now: Date = new Date()
): boolean {
  if (!lastInboundAt) return false;
  const age = now.getTime() - lastInboundAt.getTime();
  return age >= 0 && age < windowMs;
}

export function isHumanAgentWindowOpen(
  lastInboundAt: Date | null,
  now: Date = new Date()
): boolean {
  return isWindowOpenFor(lastInboundAt, HUMAN_AGENT_WINDOW_MS, now);
}

export function replyWindowState(
  lastInboundAt: Date | null,
  caps: { windowMs: number | null; outsideWindow: "none" | "human_agent_tag" },
  options: { allowHumanAgentTag: boolean },
  now: Date = new Date()
): ReplyWindowState {
  if (caps.windowMs === null) return "open";
  if (isWindowOpenFor(lastInboundAt, caps.windowMs, now)) return "open";
  if (
    caps.outsideWindow === "human_agent_tag" &&
    options.allowHumanAgentTag &&
    isHumanAgentWindowOpen(lastInboundAt, now)
  ) {
    return "human_agent";
  }
  return "closed";
}
