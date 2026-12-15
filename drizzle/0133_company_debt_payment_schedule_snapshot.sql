ALTER TABLE company_debt_payment
  ADD COLUMN IF NOT EXISTS next_payment_date_before date;
