CREATE TABLE IF NOT EXISTS company_debt (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  concept varchar(255) NOT NULL,
  creditor varchar(255) NOT NULL,
  original_amount integer NOT NULL CHECK (original_amount > 0),
  remaining_amount integer NOT NULL CHECK (remaining_amount >= 0),
  currency varchar(10) NOT NULL DEFAULT 'MXN',
  payment_amount integer NOT NULL CHECK (payment_amount > 0),
  start_date date,
  next_payment_date date,
  due_date date,
  frequency varchar(20) NOT NULL DEFAULT 'monthly',
  custom_interval integer,
  custom_interval_unit varchar(10),
  total_payments integer,
  payments_made integer NOT NULL DEFAULT 0,
  indefinite boolean NOT NULL DEFAULT false,
  payment_day integer CHECK (payment_day BETWEEN 1 AND 31),
  responsible_user_id varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  status varchar(20) NOT NULL DEFAULT 'pendiente',
  notes text,
  evidence_path varchar(512),
  created_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS company_debt_org_idx ON company_debt (organization_id);
CREATE INDEX IF NOT EXISTS company_debt_org_status_idx ON company_debt (organization_id, status);
CREATE INDEX IF NOT EXISTS company_debt_org_next_payment_idx ON company_debt (organization_id, next_payment_date);

CREATE TABLE IF NOT EXISTS company_debt_payment (
  id varchar(255) PRIMARY KEY,
  organization_id varchar(255) NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  debt_id varchar(255) NOT NULL REFERENCES company_debt(id) ON DELETE CASCADE,
  amount integer NOT NULL CHECK (amount > 0),
  paid_at timestamp NOT NULL DEFAULT now(),
  method varchar(50) NOT NULL DEFAULT 'transferencia',
  notes text,
  expense_id varchar(255) REFERENCES expense(id) ON DELETE SET NULL,
  request_id varchar(255) NOT NULL,
  recorded_by varchar(255) REFERENCES "user"(id) ON DELETE SET NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  CONSTRAINT company_debt_payment_request_uq UNIQUE (organization_id, request_id)
);

CREATE INDEX IF NOT EXISTS company_debt_payment_debt_idx ON company_debt_payment (organization_id, debt_id);
