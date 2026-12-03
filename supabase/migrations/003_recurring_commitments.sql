-- ==========================================================
-- 003: Recurring Payments, EMIs, UPI Mandates & Occurrences
-- Separates recurring schedules (obligations) from actual
-- payment instances (obligation_occurrences).
-- ==========================================================

-- 1. Expand obligations type & add recurring/EMI/UPI/card fields
alter table public.obligations
  drop constraint if exists obligations_type_check,
  drop constraint if exists obligations_cycle_check;

alter table public.obligations
  add constraint obligations_type_check
    check (type in ('credit_card', 'bill', 'subscription', 'emi', 'upi_mandate', 'other')),
  add constraint obligations_cycle_check
    check (cycle in ('weekly', 'monthly', 'quarterly', 'yearly', 'one_time'));

alter table public.obligations
  add column if not exists category text not null default 'Bills',
  add column if not exists is_variable boolean not null default false,
  add column if not exists start_date date not null default current_date,
  add column if not exists end_date date,
  add column if not exists payment_method text not null default 'upi'
    check (payment_method in ('upi', 'bank_transfer', 'credit_card', 'cash', 'auto_debit')),
  add column if not exists linked_account text,
  add column if not exists status text not null default 'active'
    check (status in ('active', 'paused', 'completed', 'cancelled')),
  -- EMI specific
  add column if not exists total_loan_amount numeric(12, 2) check (total_loan_amount is null or total_loan_amount >= 0),
  add column if not exists total_installments integer check (total_installments is null or total_installments > 0),
  add column if not exists paid_installments integer not null default 0 check (paid_installments >= 0),
  add column if not exists interest_rate numeric(5, 2) check (interest_rate is null or interest_rate >= 0),
  -- Credit Card specific
  add column if not exists min_amount_due numeric(12, 2) check (min_amount_due is null or min_amount_due >= 0);

-- 2. Actual payment occurrences (one row per scheduled due date)
create table if not exists public.obligation_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  obligation_id uuid not null references public.obligations(id) on delete cascade,
  due_date date not null,
  expected_amount numeric(12, 2) not null default 0 check (expected_amount >= 0),
  actual_amount numeric(12, 2) check (actual_amount is null or actual_amount >= 0),
  status text not null default 'upcoming' check (status in ('upcoming', 'paid', 'skipped')),
  paid_at date,
  installment_number integer,
  transaction_id uuid references public.transactions(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_occurrence_per_due_date
  on public.obligation_occurrences(obligation_id, due_date);

create index if not exists idx_occurrences_user_due
  on public.obligation_occurrences(user_id, due_date);

-- 3. Row-Level Security for obligation_occurrences
alter table public.obligation_occurrences enable row level security;

create policy "Users manage own obligation occurrences"
  on public.obligation_occurrences for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
