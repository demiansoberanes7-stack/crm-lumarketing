import { eq, inArray } from "drizzle-orm";
import { apiError, withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

export const DELETE = withAuth(async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const db = getDb();
  const contract = await db
    .select({ id: schema.rentalContract.id })
    .from(schema.rentalContract)
    .where(
      scoped(
        schema.rentalContract.organizationId,
        session.organizationId,
        eq(schema.rentalContract.id, id)
      )
    )
    .limit(1);
  if (!contract[0]) return apiError(404, "not_found", "Crédito no encontrado");

  const charges = await db
    .select({ id: schema.charge.id })
    .from(schema.charge)
    .where(
      scoped(
        schema.charge.organizationId,
        session.organizationId,
        eq(schema.charge.rentalContractId, id)
      )
    );
  const chargeIds = charges.map((row) => row.id);

  await db.transaction(async (tx) => {
    if (chargeIds.length > 0) {
      await tx
        .delete(schema.payment)
        .where(
          scoped(
            schema.payment.organizationId,
            session.organizationId,
            inArray(schema.payment.chargeId, chargeIds)
          )
        );
      await tx
        .delete(schema.charge)
        .where(
          scoped(
            schema.charge.organizationId,
            session.organizationId,
            inArray(schema.charge.id, chargeIds)
          )
        );
    }
    await tx
      .delete(schema.rentalContract)
      .where(
        scoped(
          schema.rentalContract.organizationId,
          session.organizationId,
          eq(schema.rentalContract.id, id)
        )
      );
  });

  return Response.json({ ok: true, deletedCharges: chargeIds.length });
});
