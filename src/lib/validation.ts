import type {
  CoreAnalysisOutput,
  EvidenceItem,
  RiskBand,
} from "./types";
import { MAX_MESSAGE_LENGTH, RISK_BANDS } from "./types";

export interface InputValidationSuccess {
  ok: true;
  message: string;
}

export interface InputValidationFailure {
  ok: false;
  error: string;
}

export type InputValidationResult =
  | InputValidationSuccess
  | InputValidationFailure;

// Sensitive data detectors so neither AI nor rules can repeat secrets, account
// numbers, phone numbers, PANs, confidence scores, or sender certifications.
const LONG_DIGIT_RUN_REGEX = /\b\d{8,18}\b/;
const GROUPED_ID_DIGITS_REGEX = /\b\d{4}[\s-]\d{4}[\s-]\d{4}(?:[\s-]\d{4})?\b/;
const PHONE_NUMBER_REGEX = /(?:\+?\d{1,3}[\s-]?)?(?:[6-9]\d{4}[\s-]?\d{5}|\d{3}[\s-]\d{3}[\s-]\d{4})\b/;
const PAN_REGEX = /\b[A-Z]{5}\d{4}[A-Z]\b/;
const SECRET_VALUE_REGEX =
  /\b(?:otp|pin|mpin|upi\s*pin|atm\s*pin|cvv|passcode|password)\s*(?:is|=|:|#|-)?\s*[0-9]{3,8}\b/i;
const CONFIDENCE_PERCENT_REGEX =
  /(?:\b\d{1,3}\s*%\s*(?:confidence|certain|sure|likely|probability|chance|scam|risk|safe)\b|\bconfidence\s*(?:score|level|is|:)?\s*\d{1,3}\s*%)/i;
const SENDER_CERTIFICATION_REGEX =
  /\b(?:sender\s+is\s+(?:genuine|verified|authentic|real|official)|message\s+is\s+(?:genuine|verified|authentic)|guaranteed\s+(?:safe|legitimate)|certified\s+genuine|100%\s+safe)\b/i;
const NEGATED_AUTH_CLAIM_REGEX =
  /\b(?:cannot|can't|unable\s+to|does\s+not|doesn't|never)[^.;]{0,50}?\b(?:verify|prove|confirm|tell|know)\s+(?:if|whether|that)?\s*(?:a|the|this)?\s*(?:sender|message)(?:\s+or\s+(?:sender|message))?\s+(?:is|are|was|were)\s+(?:genuine|verified|authentic|real|official)\b/gi;
const HTML_TAG_REGEX = /<\/?[a-z][^>]*>/i;

export function sanitizeUntrustedText(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

export function validateMessageInput(raw: unknown): InputValidationResult {
  if (typeof raw !== "string") {
    return {
      ok: false,
      error: "Please paste a text message to check.",
    };
  }

  const sanitized = sanitizeUntrustedText(raw);
  const trimmed = sanitized.trim();

  if (!trimmed) {
    return {
      ok: false,
      error: "Paste a bank or KYC message first before checking.",
    };
  }

  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `That message is too long (${trimmed.length} characters). Please shorten it to ${MAX_MESSAGE_LENGTH} characters or less and remove personal details.`,
    };
  }

  return {
    ok: true,
    message: trimmed,
  };
}

export function containsSensitiveOrForbiddenContent(text: string): boolean {
  const withoutNegatedAuth = text.replace(NEGATED_AUTH_CLAIM_REGEX, " ");
  return (
    LONG_DIGIT_RUN_REGEX.test(text) ||
    GROUPED_ID_DIGITS_REGEX.test(text) ||
    PHONE_NUMBER_REGEX.test(text) ||
    PAN_REGEX.test(text) ||
    SECRET_VALUE_REGEX.test(text) ||
    CONFIDENCE_PERCENT_REGEX.test(text) ||
    SENDER_CERTIFICATION_REGEX.test(withoutNegatedAuth) ||
    HTML_TAG_REGEX.test(text)
  );
}

function isRiskBand(value: unknown): value is RiskBand {
  return (
    typeof value === "string" &&
    (RISK_BANDS as readonly string[]).includes(value)
  );
}

function cleanTextField(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const cleaned = sanitizeUntrustedText(value).replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length > maxLength) {
    return null;
  }
  if (containsSensitiveOrForbiddenContent(cleaned)) {
    return null;
  }
  return cleaned;
}

function validateEvidenceItem(
  rawItem: unknown,
  originalMessage: string | null
): EvidenceItem | null {
  if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
    return null;
  }
  const record = rawItem as Record<string, unknown>;
  if (typeof record.quote !== "string") {
    return null;
  }

  const quote = sanitizeUntrustedText(record.quote);
  if (!quote.trim() || quote.length > 180) {
    return null;
  }

  // Exact substring verification against the original input message when checking text.
  if (originalMessage !== null && !originalMessage.includes(quote)) {
    return null;
  }

  if (containsSensitiveOrForbiddenContent(quote)) {
    return null;
  }

  const explanation = cleanTextField(record.explanation, 260);
  if (!explanation) {
    return null;
  }

  return {
    quote,
    explanation,
  };
}

export function validateAnalysisOutput(
  candidate: unknown,
  originalMessage: string | null
): CoreAnalysisOutput | null {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return null;
  }

  const record = candidate as Record<string, unknown>;
  if (!isRiskBand(record.risk_band)) {
    return null;
  }

  const immediate_action = cleanTextField(record.immediate_action, 240);
  const limitation = cleanTextField(record.limitation, 320);
  if (!immediate_action || !limitation) {
    return null;
  }

  // Limitation must acknowledge that text cannot verify/prove sender identity.
  if (
    !/(?:(?:cannot|can't|does\s+not|doesn't|unable\s+to|not\s+able\s+to|impossible\s+to)\s+(?:verify|prove|confirm|tell|know|determine|certify)|(?:unverified|not\s+verified))/i.test(
      limitation
    )
  ) {
    return null;
  }

  if (!Array.isArray(record.evidence) || record.evidence.length > 4) {
    return null;
  }

  const evidence: EvidenceItem[] = [];
  for (const rawItem of record.evidence) {
    const validatedItem = validateEvidenceItem(rawItem, originalMessage);
    if (!validatedItem) {
      return null;
    }
    evidence.push(validatedItem);
  }

  return {
    risk_band: record.risk_band,
    immediate_action,
    evidence,
    limitation,
  };
}

function extractJsonObjectText(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

export function parseAndValidateModelOutput(
  rawText: string,
  originalMessage: string | null
): CoreAnalysisOutput | null {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObjectText(rawText));
  } catch {
    return null;
  }

  return validateAnalysisOutput(parsed, originalMessage);
}
