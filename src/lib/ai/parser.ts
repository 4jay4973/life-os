import { GoogleGenAI, Type } from "@google/genai";
import { z } from "zod";
import { CATEGORIES } from "@/lib/validation";

export const parsedIntentSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("log_expense"),
    amount: z.number().positive().max(10_000_000),
    category: z.enum(CATEGORIES),
    note: z.string().max(200),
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
    obligation_type: z.enum(["credit_card", "bill", "subscription"]),
    name: z.string().min(1).max(80),
    amount: z.number().min(0).max(10_000_000),
    cycle: z.enum(["monthly", "yearly", "one_time"]),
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
  if (lower.includes("due") || lower.includes("bill")) {
    return { intent: "query_summary", query_type: "due_soon" };
  }
  if (lower.includes("spend") || lower.includes("spent") || lower.includes("budget")) {
    const numMatch = text.match(/(\d+(?:\.\d{1,2})?)/);
    if (!numMatch) {
      return { intent: "query_summary", query_type: "spending" };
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

    if (amount > 0) {
      return { intent: "log_expense", amount, category, note };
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
          "You are a strict JSON extractor for a personal finance and life assistant. " +
          "Categories for expenses must be one of: Food, Travel, Bills, Shopping, Health, Entertainment, Other. " +
          "For birthdays, set repeat_yearly=true and event_type='birthday'. " +
          "Never invent amounts. If unsure, return intent='unknown'.",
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
            event_type: { type: Type.STRING, enum: ["birthday", "task", "expiry"] },
            title: { type: Type.STRING },
            event_date: { type: Type.STRING, description: "YYYY-MM-DD" },
            repeat_yearly: { type: Type.BOOLEAN },
            notes: { type: Type.STRING },
            obligation_type: { type: Type.STRING, enum: ["credit_card", "bill", "subscription"] },
            name: { type: Type.STRING },
            cycle: { type: Type.STRING, enum: ["monthly", "yearly", "one_time"] },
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
