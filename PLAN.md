# LifeOS — Product, Architecture, Security & MVP Plan

> **Purpose:** Master context document preserving all product, business, architecture, database, compliance, security, and UI/UX decisions made before implementation.

---

## 1. Product Vision & Delivery Model
- **Concept:** A unified **"Personal Life OS"** assistant where money, due dates, and personal events talk to each other proactively (e.g., *Bills + Subscriptions → Safe-to-Spend*; *Birthdays → Gift Notes + Reminders*).
- **Delivery Model (Hybrid):**
  1. **Messaging Bot (Input & Alert Layer):** 2–3 second natural-language logging (`"Spent 450 coffee"`, `"Mom bday 14 Nov"`) + Daily Morning Digest + Due Alerts.
  2. **Mobile-First Web App / PWA (Control Center):** Visual dashboards for budgets, credit card due dates, subscriptions, birthdays/gift notes, and settings.
- **Future Mobile Path:**
  - Keep all business logic, DB, AI, and bot adapters on the backend.
  - Design Web/PWA mobile-first (390px, bottom tab bar).
  - When ready for App Store / Play Store, build a **React Native (Expo)** UI (safer for security & App Store Guideline 4.2 than wrapping with Capacitor) talking to the same backend.

---

## 2. Monetization & Unit Economics
- **Cost Reality:** Meta's WhatsApp Business API charges per proactive **Utility Template Message** (daily digests, bill alerts outside the 24-hour window).
- **Golden Rule:** **Never** give free users proactive daily WhatsApp messages.
  - **Free Tier ($0 messaging cost):** Web/PWA + Push/Email reminders + **Telegram Bot** (free API), capped at e.g. 1–2 cards & 5 subscriptions.
  - **Pro Tier (~$3–$5/mo or ₹149–₹299/mo):** **WhatsApp Assistant** (chat/voice logging + daily WhatsApp briefings + bill alerts), unlimited cards/subs/events, AI receipt/screenshot scanning.
  - **Couples / Family Plan (~$6–$8/mo or ₹349–₹499/mo):** Shared household bills, budgets, and family birthdays.
  - **Secondary Revenue:** High-intent, non-spammy affiliate links (gift ideas on birthday reminders, insurance renewal comparisons).

---

## 3. MVP Scope (4 Connected Modules)
1. **Quick-Capture Bot (Telegram first, WhatsApp-ready):** Log expenses, bills/subs, birthdays, and run quick queries (*"What's due this week?"*).
2. **Credit Cards, Bills & Subscriptions Tracker:** Track nicknames, optional last 4 digits, due dates, cycles, "Mark Paid", and 3-day / 1-day advance alerts.
3. **Expenses & Budget Dashboard:** Monthly budget vs. spent, Safe-to-Spend calculation, category breakdown, searchable transactions.
4. **Birthdays, Document Expiries & Daily Briefing:** Birthday list with Gift Ideas notes, doc expiry alerts, and one **Daily Morning Digest** (e.g. 8:00 AM local time).

**Explicitly Excluded from MVP:** Bank/SMS auto-reading, Gmail statement scraping, investments, multi-currency, native App Store builds.

---

## 4. Tech Stack ($0–$5/mo for 0–500 Users)
- **Frontend (PWA):** Next.js (App Router, TypeScript) + Tailwind CSS (Vercel / Cloudflare)
- **Backend & API:** Next.js API Routes
- **Database & Auth:** Supabase (PostgreSQL + Auth + Row-Level Security)
- **AI Parser:** Gemini Flash / Flash-Lite (structured JSON output via `responseSchema`)
- **Bot Channels:** Channel-agnostic `AssistantService` → Telegram Bot API (MVP) → WhatsApp Cloud API (Pro)
- **Cron & Rate Limiting:** Upstash QStash (hourly timezone-aware digest) + Upstash Redis (rate limiting)

---

## 5. Database Schema (Supabase / PostgreSQL + RLS)
All tables enforce `auth.uid() = user_id` via RLS.

1. **`profiles`** *(1-to-1 with `auth.users`)*
   - `id` (`uuid`, PK, FK → `auth.users`)
   - `timezone` (`text`, default `'Asia/Kolkata'`)
   - `digest_hour` (`smallint`, default `8`)
   - `monthly_budget` (`numeric(12,2)`)
   - `plan_tier` (`text`: `'free'` | `'pro'`)
   - `telegram_chat_id` (`text`, unique, nullable)
   - `whatsapp_phone` (`text`, unique, nullable)
   - `consent_accepted_at` (`timestamptz`)
   - `created_at` (`timestamptz`)

2. **`obligations`** *(Cards, Bills, Subscriptions — NO raw card numbers/CVVs)*
   - `id` (`uuid`, PK)
   - `user_id` (`uuid`, FK → `profiles.id`, indexed)
   - `type` (`text`: `'credit_card'` | `'bill'` | `'subscription'`)
   - `name` (`text`)
   - `last4` (`char(4)`, nullable, display-only)
   - `amount` (`numeric(12,2)`)
   - `cycle` (`text`: `'monthly'` | `'yearly'` | `'one_time'`)
   - `due_day` (`smallint`, 1–31)
   - `next_due_date` (`date`, indexed)
   - `is_paid_current` (`boolean`)

3. **`transactions`**
   - `id` (`uuid`, PK)
   - `user_id` (`uuid`, FK → `profiles.id`, indexed)
   - `obligation_id` (`uuid`, nullable, FK → `obligations.id`)
   - `amount` (`numeric(12,2)`)
   - `category` (`text`)
   - `note` (`text`)
   - `source` (`text`: `'web'` | `'telegram'` | `'whatsapp'`)
   - `occurred_at` (`timestamptz`, indexed)

4. **`events`** *(Birthdays, Tasks, Document Expiries)*
   - `id` (`uuid`, PK)
   - `user_id` (`uuid`, FK → `profiles.id`, indexed)
   - `type` (`text`: `'birthday'` | `'task'` | `'expiry'`)
   - `title` (`text`)
   - `event_date` (`date`, indexed)
   - `repeat_yearly` (`boolean`)
   - `notes` (`text` — gift ideas, policy notes)

5. **`notification_logs`** *(Idempotency)*
   - `id` (`uuid`, PK)
   - `user_id` (`uuid`)
   - `notif_type` (`text`: `'morning_digest'` | `'due_alert'` | `'bday_alert'`)
   - `ref_id` (`uuid`, nullable)
   - `sent_date` (`date`)
   - Unique constraint on `(user_id, notif_type, ref_id, sent_date)`

---

## 6. Planned Project Structure
```text
life-os/
├── src/
│   ├── app/
│   │   ├── (auth)/login/page.tsx
│   │   ├── (dashboard)/
│   │   │   ├── page.tsx                   # Home: Safe-to-spend, Today's briefing
│   │   │   ├── expenses/page.tsx          # Budget & Transactions
│   │   │   ├── bills/page.tsx             # Cards, Bills & Subscriptions
│   │   │   ├── events/page.tsx            # Birthdays, Gift notes & Expiries
│   │   │   └── settings/page.tsx          # Link Telegram, Timezone, Export/Delete
│   │   └── api/
│   │       ├── webhooks/telegram/route.ts
│   │       ├── webhooks/whatsapp/route.ts # Phase 2
│   │       ├── cron/digest/route.ts
│   │       └── account/route.ts           # DPDP Export & Delete
│   ├── services/
│   │   ├── assistant.service.ts
│   │   ├── finance.service.ts
│   │   ├── obligation.service.ts
│   │   └── digest.service.ts
│   └── lib/
│       ├── env.ts                         # Zod startup env validation
│       ├── ai/parser.ts                   # Gemini Flash PII-stripped JSON parser
│       ├── channels/
│       │   ├── types.ts
│       │   ├── telegram.ts
│       │   └── whatsapp.ts                # Phase 2
│       └── supabase/
│           ├── client.ts
│           ├── server.ts
│           └── admin.ts                   # Service-role (webhooks/cron only)
├── supabase/migrations/001_initial_schema.sql
├── PLAN.md
└── .env.example
```

---

## 7. India Compliance & Privacy Guardrails
- **RBI / PCI-DSS Avoidance:** **Never** collect or store 16-digit card numbers, CVVs, expiry dates, or bank passwords. Only card nicknames, optional last 4 digits, due dates, and statement totals.
- **DPDP Act (2023) Readiness:**
  - Explicit opt-in consent + 18+ confirmation at signup (`consent_accepted_at`).
  - Data minimization (no Aadhaar/PAN).
  - Working **Export My Data** and **Delete Account & All Data** endpoints.
  - Strip all PII (name, email, phone) before sending text to Gemini AI.

---

## 8. Security & Hardening Checklist
- [ ] **Secrets & Env:** Never prefix server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `CRON_SECRET`) with `NEXT_PUBLIC_`. Validate with Zod in `src/lib/env.ts`.
- [ ] **Git Hygiene:** Strict `.gitignore` + `gitleaks` check so no secrets ever enter git history. Keep `public/` clean of sensitive files.
- [ ] **Auth & Passwords:** Supabase Auth only (bcrypt/Argon2, email verification, session rotation, min 10-char passwords).
- [ ] **Authorization (Anti-IDOR):** RLS enabled on 100% of tables; derive `user_id` exclusively from verified server JWT (`supabase.auth.getUser()`), never from request body.
- [ ] **Admin/Cron Protection:** `/api/cron/*` verifies `CRON_SECRET` via `crypto.timingSafeEqual`.
- [ ] **Webhook Verification:** Verify Telegram `X-Telegram-Bot-Api-Secret-Token` (and WhatsApp `X-Hub-Signature-256` in Phase 2).
- [ ] **Bot Linking Security:** 6-digit linking code expires in 5 mins, single-use, max 3 failed attempts.
- [ ] **Rate Limiting:** Upstash Redis rate limits on auth, bot linking, AI parsing, and webhooks.
- [ ] **Validation & XSS:** Zod `safeParse` on all API inputs; ban `dangerouslySetInnerHTML`.
- [ ] **Headers & CORS:** Strict `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and strict origin CORS.
- [ ] **AI Hardening:** Force Gemini `responseSchema` + re-validate with Zod; never let AI generate SQL or set `user_id`.
- [ ] **Production & Audit:** Generic error messages in production (`requestId` logged server-side), `npm audit` + Dependabot, manual cross-user IDOR test, webhook spoof test, and `securityheaders.com` scan before launch.

---

## 9. Current Status & Next Step
- **Current Step:** Designing the **6 MVP screens in Google Stitch** (390px mobile-first):
  1. Login / Signup + DPDP Consent
  2. Home ("Today's Briefing")
  3. Expenses & Budget
  4. Cards, Bills & Subscriptions
  5. Birthdays, Gift Notes & Expiries
  6. Settings & Privacy
- **Next Step:** Once Stitch designs are ready, scaffold the Next.js + Supabase project in `/Users/green/.gemini/antigravity/scratch/life-os` and implement the SQL migration, security middleware, and UI.
