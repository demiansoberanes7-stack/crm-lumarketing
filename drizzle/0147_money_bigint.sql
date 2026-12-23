-- Importes en centavos: de integer (tope $21,474,836.47) a bigint.
-- Solo ensancha el tipo; repetirla no cambia nada.
ALTER TABLE IF EXISTS "contact"
  ALTER COLUMN "purchase_amount_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "lead"
  ALTER COLUMN "amount_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "project_item"
  ALTER COLUMN "unit_price" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "catalog_product"
  ALTER COLUMN "price" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "product_cost_line"
  ALTER COLUMN "unit_price_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "quote"
  ALTER COLUMN "subtotal" SET DATA TYPE bigint,
  ALTER COLUMN "discount_value" SET DATA TYPE bigint,
  ALTER COLUMN "discount_amount" SET DATA TYPE bigint,
  ALTER COLUMN "tax_amount" SET DATA TYPE bigint,
  ALTER COLUMN "total" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "quote_item"
  ALTER COLUMN "unit_price" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "rental_contract"
  ALTER COLUMN "monthly_rent" SET DATA TYPE bigint,
  ALTER COLUMN "deposit" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "charge"
  ALTER COLUMN "total_amount" SET DATA TYPE bigint,
  ALTER COLUMN "paid_amount" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "payment"
  ALTER COLUMN "monto" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "expense"
  ALTER COLUMN "monto" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "financial_goal"
  ALTER COLUMN "target_amount" SET DATA TYPE bigint,
  ALTER COLUMN "current_amount" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "company_debt"
  ALTER COLUMN "original_amount" SET DATA TYPE bigint,
  ALTER COLUMN "remaining_amount" SET DATA TYPE bigint,
  ALTER COLUMN "payment_amount" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "company_debt_payment"
  ALTER COLUMN "amount" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "supplier_service"
  ALTER COLUMN "cost_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "campaign"
  ALTER COLUMN "budget_planned_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "offer"
  ALTER COLUMN "discount_value" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "property_offer"
  ALTER COLUMN "asking_price_cents" SET DATA TYPE bigint,
  ALTER COLUMN "current_amount_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "property_offer_event"
  ALTER COLUMN "amount_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "google_ads_metric"
  ALTER COLUMN "cost_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "service_cost"
  ALTER COLUMN "cost_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "experiment"
  ALTER COLUMN "budget_planned_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "experiment_observation"
  ALTER COLUMN "revenue_cents" SET DATA TYPE bigint,
  ALTER COLUMN "cost_cents" SET DATA TYPE bigint,
  ALTER COLUMN "contribution_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "marketplace_order"
  ALTER COLUMN "amount_cents" SET DATA TYPE bigint,
  ALTER COLUMN "commission_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "modulo_insumos_material"
  ALTER COLUMN "unit_price_cents" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE IF EXISTS "modulo_insumos_production"
  ALTER COLUMN "cost_cents" SET DATA TYPE bigint,
  ALTER COLUMN "waste_cost_cents" SET DATA TYPE bigint;
