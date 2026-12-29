import { listProjectMembers } from "@/server/projects/members";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";
import { advisorOwnSchema, DEFAULT_ADVISOR, readDistribution, type Distribution } from "@/lib/lead-distribution";
import type { z } from "zod";

/** Reglas del reparto, en la configuración del negocio: sin tabla propia. Nace apagado. */
const KEY = "leadDistribution";

export async function getDistribution(organizationId: string): Promise<Distribution> {
  return readDistribution((await readOrganizationMetadata(organizationId))?.[KEY]);
}

const OWN = ["available", "zones", "specialties", "hours"] as const;

/**
 * `before` son los asesores como los tenía abiertos la pantalla: si uno se puso
 * «No disponible» mientras tanto, guardar otra cosa no se lo quita.
 */
export async function saveDistribution(organizationId: string, next: Distribution, before: Distribution["advisors"] = {}): Promise<void> {
  const members = new Set((await listProjectMembers(organizationId)).map((member) => member.userId));
  await updateOrganizationMetadata(organizationId, (metadata) => {
    const stored = readDistribution(metadata[KEY]).advisors;
    const advisors = Object.entries(next.advisors).filter(([userId]) => members.has(userId)).map(([userId, rules]) => {
      const current = stored[userId];
      const seen = before[userId];
      const untouched = current && seen ? OWN.filter((key) => JSON.stringify(rules[key]) === JSON.stringify(seen[key])) : [];
      return [userId, { ...rules, ...Object.fromEntries(untouched.map((key) => [key, current![key]])) }];
    });
    metadata[KEY] = { ...next, advisors: Object.fromEntries(advisors) };
  });
}

export async function saveOwnAdvisorRules(organizationId: string, userId: string, own: z.output<typeof advisorOwnSchema>): Promise<void> {
  await updateOrganizationMetadata(organizationId, (metadata) => {
    const current = readDistribution(metadata[KEY]);
    current.advisors[userId] = { ...DEFAULT_ADVISOR, ...current.advisors[userId], ...own };
    metadata[KEY] = current;
  });
}
