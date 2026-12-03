-- ==========================================================
-- 005: Add Insurance as a Recurring Commitment Type
-- ==========================================================

alter table public.obligations
  drop constraint if exists obligations_type_check;

alter table public.obligations
  add constraint obligations_type_check
    check (type in ('credit_card', 'bill', 'subscription', 'emi', 'upi_mandate', 'insurance', 'other'));
