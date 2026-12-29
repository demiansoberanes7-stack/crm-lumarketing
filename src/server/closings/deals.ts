import { sql } from "drizzle-orm";

/**
 * Todos los cierres que cuentan: los registrados y, de respaldo, los contactos
 * marcados por otra puerta (una cotización aceptada) que aún no tienen el suyo.
 * Dashboard, reportes y Comercial leen de aquí para dar siempre el mismo número.
 */
export function closedDeals(organizationId: string) {
  return sql`(
    select k.contact_id, k.closed_at, coalesce(k.advisor_user_id, c.assigned_user_id) as advisor_id, k.amount_cents, k.currency
    from closing k join contact c on c.id = k.contact_id and c.organization_id = k.organization_id and c.archived_at is null
    where k.organization_id = ${organizationId} and k.voided_at is null
    union all
    select c.id, c.closed_at, c.assigned_user_id, null, null from contact c
    where c.organization_id = ${organizationId} and c.archived_at is null and c.closed_at is not null
      and not exists (select 1 from closing k where k.organization_id = c.organization_id and k.contact_id = c.id and k.voided_at is null)
  )`;
}
