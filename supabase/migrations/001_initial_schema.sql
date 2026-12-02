-- ==========================================================
-- LifeOS Initial Schema + Row-Level Security (RLS)
-- DPDP-Compliant by Design:
--   - NO raw card numbers, CVVs, expiry dates, or bank passwords
--   - Strict per-user RLS on every table
-- ==========================================================

-- 1. Profiles (1-to-1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  timezone text not null default 'Asia/Kolkata',
  digest_hour smallint not null default 8 check (digest_hour >= 0 and digest_hour <= 23),
  monthly_budget numeric(12, 2) not null default 40000 check (monthly_budget >= 0),
  plan_tier text not null default 'free' check (plan_tier in ('free', 'pro')),
  telegram_chat_id text unique,
  whatsapp_phone text unique,
  consent_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Obligations (Credit Cards, Bills & Subscriptions)
create table if not exists public.obligations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('credit_card', 'bill', 'subscription')),
  name text not null check (char_length(name) between 1 and 80),
  last4 char(4) check (last4 is null or last4 ~ '^[0-9]{4}$'),
  amount numeric(12, 2) not null default 0 check (amount >= 0),
  cycle text not null default 'monthly' check (cycle in ('monthly', 'yearly', 'one_time')),
  due_day smallint not null check (due_day between 1 and 31),
  next_due_date date not null,
  is_paid_current boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_obligations_user_due
  on public.obligations(user_id, next_due_date);

-- 3. Transactions (Expenses)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  obligation_id uuid references public.obligations(id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  category text not null default 'Other' check (char_length(category) between 1 and 40),
  note text not null default '' check (char_length(note) <= 200),
  source text not null default 'web' check (source in ('web', 'telegram', 'whatsapp')),
  occurred_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_occurred
  on public.transactions(user_id, occurred_at desc);

-- 4. Events (Birthdays, Tasks, Document Expiries)
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('birthday', 'task', 'expiry')),
  title text not null check (char_length(title) between 1 and 100),
  event_date date not null,
  repeat_yearly boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_events_user_date
  on public.events(user_id, event_date);

-- 5. Notification Logs (Idempotency for Digest & Due Alerts)
create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  notif_type text not null check (notif_type in ('morning_digest', 'due_alert', 'bday_alert')),
  ref_id uuid,
  sent_date date not null default current_date,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_notification_logs_daily
  on public.notification_logs(user_id, notif_type, coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid), sent_date);

-- 6. Bot Link Codes (One-time 6-digit Telegram linking codes with brute-force protection)
create table if not exists public.bot_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  code char(6) not null unique,
  attempts smallint not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- ==========================================================
-- Row-Level Security (RLS) Policies
-- ==========================================================
alter table public.profiles enable row level security;
alter table public.obligations enable row level security;
alter table public.transactions enable row level security;
alter table public.events enable row level security;
alter table public.notification_logs enable row level security;
alter table public.bot_link_codes enable row level security;

-- Profiles
create policy "Users can view own profile"
  on public.profiles for select using (auth.uid() = id);
create policy "Users can update own profile"
  on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Obligations
create policy "Users manage own obligations"
  on public.obligations for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Transactions
create policy "Users manage own transactions"
  on public.transactions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Events
create policy "Users manage own events"
  on public.events for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Notification Logs (read-only for user)
create policy "Users can view own notification logs"
  on public.notification_logs for select using (auth.uid() = user_id);

-- Bot Link Codes
create policy "Users manage own bot link codes"
  on public.bot_link_codes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ==========================================================
-- Trigger: Auto-create profile when a user signs up
-- ==========================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, consent_accepted_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    case
      when (new.raw_user_meta_data->>'consent_accepted')::boolean is true then now()
      else null
    end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
