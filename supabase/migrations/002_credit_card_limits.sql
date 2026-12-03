-- ==========================================================
-- 002: Credit Card Limit & Billing Cycle Support
-- DPDP/RBI Safe: Stores limit & billing day only (no card numbers/CVVs)
-- ==========================================================

alter table public.obligations
  add column if not exists credit_limit numeric(12, 2) check (credit_limit is null or credit_limit >= 0),
  add column if not exists billing_day smallint check (billing_day is null or (billing_day between 1 and 31));
