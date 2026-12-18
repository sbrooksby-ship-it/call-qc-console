export const PROMPT_VERSION = "1";
export const ANALYSIS_MODEL = "gemini-3.5-flash-lite";

export function validateInsight(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Analysis must be a JSON object.");
  const requiredText = (item, max, field) => {
    if (typeof item !== "string" || !item.trim() || item.trim().length > max) throw new Error(`Invalid ${field}.`);
    return item.trim();
  };
  const optionalText = (item, max, field) => {
    if (item === null) return null;
    return requiredText(item, max, field);
  };
  const intent = requiredText(value.intent, 120, "intent");
  if (!["positive", "neutral", "negative", "mixed", "unknown"].includes(value.sentiment)) throw new Error("Invalid sentiment.");
  if (!["resolved", "unresolved", "unknown"].includes(value.resolution_status)) throw new Error("Invalid resolution status.");
  if (!Array.isArray(value.summary) || value.summary.length !== 3) throw new Error("Summary must have three bullets.");
  return {
    intent,
    sentiment: value.sentiment,
    resolution_status: value.resolution_status,
    product: optionalText(value.product, 120, "product"),
    escalation_reason: optionalText(value.escalation_reason, 200, "escalation reason"),
    summary: value.summary.map((bullet) => requiredText(bullet, 500, "summary bullet")),
  };
}
