-- El hueco es de quien atiende: dos asesores pueden tener cita a la misma hora.
-- Las que no tienen responsable no chocan aquí (al dar de baja a una persona sus
-- citas quedan sin él): de esas se encarga el candado de la reserva.
CREATE UNIQUE INDEX IF NOT EXISTS "booking_org_user_active_slot_idx" ON "booking" USING btree ("organization_id","scheduled_at",(coalesce("user_id", "id"))) WHERE "booking"."status" = 'agendada' AND "booking"."is_test" = false;
--> statement-breakpoint
DROP INDEX IF EXISTS "booking_org_active_slot_idx";
