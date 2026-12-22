export const PROMPT_VERSION = "5";
export const ANALYSIS_MODEL = "gemini-3.5-flash-lite";

export class InsightValidationError extends Error {}

export function insightExtra(insight) {
  return {
    satisfaction: insight.satisfaction,
    cancellation_intent: insight.cancellation_intent,
    dissatisfaction_reason: insight.dissatisfaction_reason,
    competitors: insight.competitors,
    follow_up_requested: insight.follow_up_requested,
    escalation_requested: insight.escalation_requested,
  };
}

export function validateInsight(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new InsightValidationError("Analysis must be a JSON object.");
  const requiredText = (item, max, field) => {
    if (typeof item !== "string" || !item.trim() || item.trim().length > max) throw new InsightValidationError(`Invalid ${field}.`);
    return item.trim();
  };
  const optionalText = (item, max, field) => {
    if (item === null) return null;
    return requiredText(item, max, field);
  };
  const dissatisfactionReason = (item) => {
    if (item === null) return null;
    if (item === undefined) throw new InsightValidationError("Invalid dissatisfaction reason: missing field.");
    if (typeof item !== "string") throw new InsightValidationError("Invalid dissatisfaction reason: expected text or null.");
    const reason = item.trim();
    if (!reason) return null;
    if (reason.length > 200) throw new InsightValidationError("Invalid dissatisfaction reason: exceeds 200 characters.");
    return reason;
  };
  const intent = requiredText(value.intent, 120, "intent");
  const enumValue = (item, allowed, field) => {
    if (!allowed.includes(item)) throw new InsightValidationError(`Invalid ${field}.`);
    return item;
  };
  if (!["positive", "neutral", "negative", "mixed", "unknown"].includes(value.sentiment)) throw new InsightValidationError("Invalid sentiment.");
  if (!["resolved", "unresolved", "unknown"].includes(value.resolution_status)) throw new InsightValidationError("Invalid resolution status.");
  if (!Array.isArray(value.summary) || value.summary.length !== 3) throw new InsightValidationError("Summary must have three bullets.");
  if (!Array.isArray(value.competitors) || value.competitors.length > 5) throw new InsightValidationError("Invalid competitors.");
  return {
    intent,
    sentiment: value.sentiment,
    resolution_status: value.resolution_status,
    product: optionalText(value.product, 120, "product"),
    escalation_reason: optionalText(value.escalation_reason, 200, "escalation reason"),
    summary: value.summary.map((bullet) => requiredText(bullet, 500, "summary bullet")),
    satisfaction: enumValue(value.satisfaction, ["very_satisfied", "satisfied", "neutral", "dissatisfied", "very_dissatisfied", "unknown"], "satisfaction"),
    cancellation_intent: enumValue(value.cancellation_intent, ["expressed", "not_expressed", "unknown"], "cancellation intent"),
    dissatisfaction_reason: dissatisfactionReason(value.dissatisfaction_reason),
    competitors: value.competitors.map((name) => requiredText(name, 120, "competitor")),
    follow_up_requested: enumValue(value.follow_up_requested, ["yes", "no", "unknown"], "follow-up request"),
    escalation_requested: enumValue(value.escalation_requested, ["yes", "no", "unknown"], "escalation request"),
  };
}
