import { listBusinesses, listPayments, listPlans, today } from "@/server/saas/service";
import { withOperator } from "@/server/saas/http";

export const dynamic = "force-dynamic";

export const GET = withOperator(async () => {
  const [plans, businesses, payments, date] = await Promise.all([listPlans(), listBusinesses(), listPayments(), today()]);
  return Response.json({ plans, businesses, payments, today: date });
});
