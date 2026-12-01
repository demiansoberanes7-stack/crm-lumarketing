CREATE TABLE IF NOT EXISTS property_offer (
  id varchar(255) PRIMARY KEY NOT NULL,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  code varchar(40) NOT NULL,
  contact_id varchar(255) NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  property_id varchar(255) NOT NULL REFERENCES catalog_product(id) ON DELETE RESTRICT,
  advisor_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  status varchar(20) NOT NULL DEFAULT 'negociacion',
  currency varchar(10) NOT NULL DEFAULT 'MXN',
  asking_price_cents integer NOT NULL,
  current_amount_cents integer NOT NULL,
  notes text,
  created_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS property_offer_org_code_uq ON property_offer (organization_id, code);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS property_offer_org_updated_idx ON property_offer (organization_id, updated_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS property_offer_contact_idx ON property_offer (organization_id, contact_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS property_offer_property_idx ON property_offer (organization_id, property_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS property_offer_event (
  id varchar(255) PRIMARY KEY NOT NULL,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  offer_id varchar(255) NOT NULL REFERENCES property_offer(id) ON DELETE CASCADE,
  kind varchar(24) NOT NULL,
  amount_cents integer,
  message text,
  actor_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS property_offer_event_org_offer_created_idx ON property_offer_event (organization_id, offer_id, created_at);
