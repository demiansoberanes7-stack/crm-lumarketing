import { sql } from "drizzle-orm";
import { schema } from "@/lib/db";
import { PUBLIC_CHANNELS } from "@/lib/channels";

/**
 * Quien solo dejó un comentario o una reseña pública no es un prospecto: se
 * atiende en la Bandeja y no entra a las listas ni a las cifras. Cuenta desde
 * que alguien del equipo le abre una oportunidad o lo hace cliente, o cuando
 * escribe por mensaje, que ya es otra ficha.
 */
const publicOnes = sql.raw(PUBLIC_CHANNELS.map((channel) => `'${channel}'`).join(", "));

/** Para consultas con `schema.contact`. */
export const reachedUs = () => sql`(${schema.contact.channel} not in (${publicOnes}) or ${schema.contact.customerSince} is not null
  or exists (select 1 from lead own_lead where own_lead.contact_id = ${schema.contact.id} and own_lead.organization_id = ${schema.contact.organizationId} and own_lead.archived_at is null))`;

/** Lo mismo, donde el contacto se llama `c`. */
export const reachedUsAsC = sql`(c.channel not in (${publicOnes}) or c.customer_since is not null
  or exists (select 1 from lead own_lead where own_lead.contact_id = c.id and own_lead.organization_id = c.organization_id and own_lead.archived_at is null))`;
