import type { PriorityValue } from "@/lib/types";

export const PRIORITY_VALUES: readonly PriorityValue[] = ["alta", "media", "baja"];

export const PRIORITY_LABELS: Record<PriorityValue, string> = {
  alta: "Alta",
  media: "Media",
  baja: "Baja",
};

const RANK: Record<PriorityValue, number> = { alta: 0, media: 1, baja: 2 };

export function isPriority(value: unknown): value is PriorityValue {
  return typeof value === "string" && (PRIORITY_VALUES as readonly string[]).includes(value);
}

export function priorityRank(value: PriorityValue | null): number {
  return value ? RANK[value] : 3;
}

export function byPriority<T extends { priority: PriorityValue | null }>(
  leads: readonly T[]
): T[] {
  return [...leads].sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority));
}
