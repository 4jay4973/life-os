-- ==========================================================
-- 004: Credit Card Linkage & Liability Settlement Tracking
-- Enables single-source-of-truth across Expenses, Recurring
-- Commitments, and Credit Card Statements without double counting.
-- ==========================================================

-- 1. Link recurring obligations (EMIs, Bills, Subs) to a saved Credit Card
alter table public.obligations
  add column if not exists credit_card_id uuid references public.obligations(id) on delete set null;

-- 2. Link transactions to a Credit Card ID and classify entry_type
alter table public.transactions
  add column if not exists credit_card_id uuid references public.obligations(id) on delete set null,
  add column if not exists entry_type text not null default 'expense'
    check (entry_type in ('expense', 'card_settlement', 'refund'));

create index if not exists idx_transactions_credit_card
  on public.transactions(credit_card_id, occurred_at desc);

-- 3. Backfill existing credit card transactions where obligation_id pointed to a credit_card
update public.transactions t
set credit_card_id = t.obligation_id
from public.obligations o
where t.obligation_id = o.id
  and o.type = 'credit_card'
  and t.credit_card_id is null;
