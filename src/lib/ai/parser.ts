import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";
import { CATEGORIES } from "@/lib/validation";

export const parsedIntentSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("log_expense"),
    amount: z.number().positive().max(10_000_000),
    category: z.enum(CATEGORIES),
    note: z.string().max(200),
    card_hint: z.string().max(60).optional(),
  }),
  z.object({
    intent: z.literal("add_event"),
    event_type: z.enum(["birthday", "task", "expiry"]),
    title: z.string().min(1).max(100),
    event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    repeat_yearly: z.boolean(),
    notes: z.string().max(500),
  }),
  z.object({
    intent: z.literal("add_obligation"),
    obligation_type: z.enum(["credit_card", "bill", "subscription", "emi", "upi_mandate", "insurance", "other"]),
    name: z.string().min(1).max(80),
    amount: z.number().min(0).max(10_000_000),
    cycle: z.enum(["weekly", "monthly", "quarterly", "yearly", "one_time"]),
    due_day: z.number().int().min(1).max(31),
  }),
  z.object({
    intent: z.literal("query_summary"),
    query_type: z.enum(["spending", "due_soon", "events_soon"]),
  }),
  z.object({
    intent: z.literal("unknown"),
    reason: z.string().max(200),
  }),
]);

export type ParsedIntent = z.infer<typeof parsedIntentSchema>;

/**
 * Deterministic fallback parser when GEMINI_API_KEY is not configured.
 * Handles common patterns like "450 coffee" or "spent 1200 uber".
 */
function fallbackParse(text: string): ParsedIntent {
  const lower = text.toLowerCase();
  if (/^(what|show|list|which).*(due|bill)/i.test(lower) || lower === "bills due") {
    return { intent: "query_summary", query_type: "due_soon" };
  }
  if (lower.includes("spend") || lower.includes("spent") || lower.includes("budget")) {
    const numMatch = text.match(/(\d+(?:\.\d{1,2})?)/);
    if (!numMatch) {
      return { intent: "query_summary", query_type: "spending" };
    }
  }

  // Detect recurring subscription / bill / credit card / EMI / UPI mandate
  if (/(subscription|sub|every month|monthly|weekly|quarterly|yearly|annual|due on|credit card|emi|mandate)/i.test(lower)) {
    const amountMatch = text.match(/(\d+(?:\.\d{1,2})?)\s*(?:rs|inr|₹)?/i);
    const dayMatch = text.match(/(?:on|every)\s*(\d{1,2})(?:st|nd|rd|th)?/i);
    if (amountMatch) {
      const amount = Number.parseFloat(amountMatch[1]);
      const due_day = dayMatch ? Math.min(31, Math.max(1, Number.parseInt(dayMatch[1], 10))) : 1;
      const cycle = /weekly/i.test(lower)
        ? "weekly"
        : /quarterly/i.test(lower)
          ? "quarterly"
          : /yearly|annual/i.test(lower)
            ? "yearly"
            : "monthly";
      const obligation_type = /credit card/i.test(lower)
        ? "credit_card"
        : /emi|loan/i.test(lower)
          ? "emi"
          : /upi|mandate/i.test(lower)
            ? "upi_mandate"
            : /subscription|netflix|spotify|prime|youtube|hotstar/i.test(lower)
              ? "subscription"
              : "bill";
      const name =
        text
          .replace(/(subscription|every month|monthly|weekly|quarterly|yearly|annual|rs|inr|₹)/gi, "")
          .replace(/\b\d+(?:\.\d{1,2})?\b/g, "")
          .replace(/\b(on|due)\s*\d{1,2}(?:st|nd|rd|th)?/gi, "")
          .trim() || "Recurring Payment";
      return { intent: "add_obligation", obligation_type, name, amount, cycle, due_day };
    }
  }

  const amountMatch = text.match(/(\d+(?:\.\d{1,2})?)/);
  if (amountMatch) {
    const amount = Number.parseFloat(amountMatch[1]);
    const note = text.replace(amountMatch[0], "").replace(/^(spent|paid|rs|inr|₹)\s*/i, "").trim() || "Expense";
    let category: (typeof CATEGORIES)[number] = "Other";
    if (/coffee|lunch|dinner|food|tea|zomato|swiggy|grocer/i.test(note)) category = "Food";
    else if (/uber|ola|cab|metro|fuel|petrol|flight|train/i.test(note)) category = "Travel";
    else if (/netflix|movie|spotify|prime/i.test(note)) category = "Entertainment";
    else if (/bill|electricity|wifi|rent|recharge/i.test(note)) category = "Bills";

    const cardMatch = text.match(/(?:on|via|using)\s+([a-z0-9\s]{2,30}?)(?:\s+card)?$/i);
    const card_hint = cardMatch ? cardMatch[1].trim() : undefined;

    if (amount > 0) {
      return { intent: "log_expense", amount, category, note, card_hint };
    }
  }

  return { intent: "unknown", reason: "Could not understand input. Try '450 coffee' or 'What bills are due?'" };
}

/**
 * Parses PII-stripped user text into a strict, Zod-validated intent.
 * Never pass user_id, email, name, or phone to this function.
 */
export async function parseNaturalLanguage(rawText: string, todayIso: string): Promise<ParsedIntent> {
  const text = rawText.trim().slice(0, 300);
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return fallbackParse(text);
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `Today is ${todayIso}. Classify and extract structured data from this personal assistant command:\n"${text}"`,
      config: {
        systemInstruction:
          "You are a strict JSON intent classifier and extractor for a personal finance and life assistant. " +
          "CRITICAL GLOBAL RULES: " +
          "1. RECURRING / UPCOMING OBLIGATIONS (intent='add_obligation'): Any message describing a subscription, recurring payment, credit card due date, or upcoming bill (keywords like 'subscription', 'every month', 'monthly', 'yearly', 'annual', 'renew', 'due on', 'due date', 'EMI', 'rent', 'credit card') MUST use intent='add_obligation' with obligation_type ('subscription' | 'bill' | 'credit_card'), cycle ('monthly' | 'yearly' | 'one_time'), and due_day (1-31). " +
          "2. ONE-OFF PAST/PRESENT SPENDING (intent='log_expense'): Only use intent='log_expense' when the user already spent/paid money right now (e.g. '450 coffee', 'spent 1200 uber', 'paid electricity bill 1500', '450 coffee on HDFC'). Categories: Food, Travel, Bills, Shopping, Health, Entertainment, Other. If they mention a credit card name (like 'on HDFC' or 'via ICICI'), extract card_hint='HDFC'. " +
          "3. DATES, BIRTHDAYS & EXPIRIES (intent='add_event'): Birthdays/anniversaries (repeat_yearly=true, event_type='birthday'), document/policy expiries without payment (event_type='expiry'), or one-off tasks/reminders (event_type='task'). " +
          "4. QUESTIONS (intent='query_summary'): Asking about spending, budget, upcoming bills, or upcoming events. " +
          "5. Never invent amounts. If unsure, return intent='unknown'.",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            intent: {
              type: Type.STRING,
              enum: ["log_expense", "add_event", "add_obligation", "query_summary", "unknown"],
            },
            amount: { type: Type.NUMBER },
            category: { type: Type.STRING, enum: [...CATEGORIES] },
            note: { type: Type.STRING },
            card_hint: { type: Type.STRING, description: "Optional card name if spent on a credit card" },
            event_type: { type: Type.STRING, enum: ["birthday", "task", "expiry"] },
            title: { type: Type.STRING },
            event_date: { type: Type.STRING, description: "YYYY-MM-DD" },
            repeat_yearly: { type: Type.BOOLEAN },
            notes: { type: Type.STRING },
            obligation_type: { type: Type.STRING, enum: ["credit_card", "bill", "subscription", "emi", "upi_mandate", "insurance", "other"] },
            name: { type: Type.STRING },
            cycle: { type: Type.STRING, enum: ["weekly", "monthly", "quarterly", "yearly", "one_time"] },
            due_day: { type: Type.INTEGER },
            query_type: { type: Type.STRING, enum: ["spending", "due_soon", "events_soon"] },
            reason: { type: Type.STRING },
          },
          required: ["intent"],
        },
      },
    });

    const jsonText = response.text;
    if (!jsonText) return fallbackParse(text);

    const parsedJson = JSON.parse(jsonText);
    const validated = parsedIntentSchema.safeParse(parsedJson);
    if (!validated.success) {
      return fallbackParse(text);
    }
    return validated.data;
  } catch {
    return fallbackParse(text);
  }
}
