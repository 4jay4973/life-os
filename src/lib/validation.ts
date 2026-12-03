import { z } from "zod";

export const CATEGORIES = [
  "Food",
  "Travel",
  "Bills",
  "Loan/EMI",
  "Insurance",
  "Shopping",
  "Health",
  "Entertainment",
  "Other",
] as const;

export const transactionCreateSchema = z.object({
  amount: z.number().positive().max(10_000_000),
  category: z.enum(CATEGORIES).default("Other"),
  note: z.string().trim().max(200).default(""),
  obligation_id: z.string().uuid().nullable().optional(),
  occurred_at: z.string().datetime().optional(),
});

export const obligationCreateSchema = z.object({
  type: z.enum(["credit_card", "bill", "subscription", "emi", "upi_mandate", "insurance", "other"]),
  name: z.string().trim().min(1).max(80),
  last4: z
    .string()
    .regex(/^[0-9]{4}$/, "Last 4 digits must be exactly 4 numbers")
    .nullable()
    .optional(),
  amount: z.number().min(0).max(10_000_000),
  cycle: z.enum(["weekly", "monthly", "quarterly", "yearly", "one_time"]).default("monthly"),
  due_day: z.number().int().min(1).max(31),
  next_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const eventCreateSchema = z.object({
  type: z.enum(["birthday", "task", "expiry"]),
  title: z.string().trim().min(1).max(100),
  event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  repeat_yearly: z.boolean().default(false),
  notes: z.string().trim().max(500).default(""),
});

export const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(1).max(60).optional(),
  timezone: z.string().trim().min(1).max(60).optional(),
  digest_hour: z.number().int().min(0).max(23).optional(),
  monthly_budget: z.number().min(0).max(100_000_000).optional(),
});

export const quickCaptureSchema = z.object({
  text: z.string().trim().min(1).max(300),
});
