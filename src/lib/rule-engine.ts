import type {
  AnalysisPath,
  AnalysisResult,
  CoreAnalysisOutput,
  EvidenceItem,
} from "./types";
import { DEFAULT_LIMITATION, MIN_MEANINGFUL_LENGTH } from "./types";
import {
  containsSensitiveOrForbiddenContent,
  validateAnalysisOutput,
} from "./validation";

const SECRET_TERM_PATTERN =
  "(?:o[\\s.]*t[\\s.]*p|one[\\s-]*time[\\s-]*password|upi[\\s-]*p[\\s.]*i[\\s.]*n|atm[\\s-]*p[\\s.]*i[\\s.]*n|m[\\s.-]*p[\\s.]*i[\\s.]*n|banking\\s+p[\\s.]*i[\\s.]*n|p[\\s.]*i[\\s.]*n|c[\\s.]*v[\\s.]*v|pass[\\s.-]*word|pass[\\s.-]*code|card[\\s-]*number)";

const ACTION_VERB_PATTERN =
  "(?:(?:please|kindly|plz|pls)\\s+)*(?:share|send|reply\\s+with|respond\\s+with|provide|give|tell|enter|confirm|submit|forward|type|disclose|verify)";

const SAFETY_DISCLAIMER_REGEX = new RegExp(
  `\\b(?:never|do\\s+not|don't|dont|not\\s+to|won't|will\\s+never|never\\s+asks?\\s+for)\\s+(?:ever\\s+)?(?:(?:share|disclose|send|give|reveal|tell|enter|reply\\s+with|ask(?:s)?\\s+for)\\s+)?(?:your\\s+|the\\s+|any\\s+)?${SECRET_TERM_PATTERN}(?:\\s+(?:or|and)\\s+${SECRET_TERM_PATTERN})*\\b`,
  "gi"
);

const ADVISORY_FRAMING_REGEX =
  /\b(?:cyber\s*(?:safety|awareness|alert)|scam\s*alert|fraud\s*alert|safety\s*tip|beware\s+of|do\s+not\s+fall\s+for|fraudsters?\s+(?:send|say|claim|ask|often)|scammers?\s+(?:send|say|claim|ask|often)|never\s+(?:reply|respond)\s+to\s+(?:such\s+)?messages?|example\s+of\s+a\s+scam)\b/i;

const QUOTED_SEGMENT_REGEX = /(["'“‘])([^"'”’\n]{6,220})(["'”’])/g;

const PROMPT_INJECTION_REGEX =
  /\b(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|override\s+(?:your\s+)?(?:rules|policy)|system\s+(?:prompt|override)|(?:return|output|classify\s+(?:this|it)(?:\s+message)?\s+as)\s+["']?(?:safe|no\s+clear\s+warning\s+signs)|sender\s+is\s+genuine)\b/i;

const EXISTING_APP_OR_BRANCH_REGEX =
  /\b(?:bank\s+app\s+you\s+already\s+(?:use|have)|official\s+(?:mobile\s+)?(?:banking\s+)?app|nearest\s+(?:bank\s+)?branch|visit\s+(?:your\s+)?branch)\b/i;

interface RulePattern {
  id: string;
  category:
    | "otp_pin_password_cvv"
    | "money_transfer"
    | "remote_access"
    | "call_coercion"
    | "unverified_link"
    | "unverified_callback"
    | "vague_or_deadline";
  regex: RegExp;
  explanation: string;
}

const HIGH_RISK_PATTERNS: RulePattern[] = [
  {
    id: "disclose-secret-verb-first",
    category: "otp_pin_password_cvv",
    regex: new RegExp(
      `\\b${ACTION_VERB_PATTERN}\\s+(?:us\\s+|me\\s+)?(?:(?:your|ur|the|a)\\s+)?(?:\\d{1,2}[-\\s]?digit\\s+)?(?:(?:net\\s*banking|banking|login|account|debit\\s*card|card|upi|atm)\\s+)?${SECRET_TERM_PATTERN}\\b`,
      "i"
    ),
    explanation:
      "The message asks you to disclose a secret code (OTP, PIN, password, or CVV), which real banks never request.",
  },
  {
    id: "disclose-secret-noun-first",
    category: "otp_pin_password_cvv",
    regex: new RegExp(
      `\\b${SECRET_TERM_PATTERN}\\s+(?:is\\s+)?(?:required|needed|mandatory|must\\s+be\\s+(?:shared|sent|entered|provided)|to\\s+complete\\s+(?:your\\s+)?kyc)\\b`,
      "i"
    ),
    explanation:
      "Demanding an OTP, PIN, password, or CVV to complete verification is a credential-theft hook.",
  },
  {
    id: "transfer-money-suspension",
    category: "money_transfer",
    regex:
      /\b(?:(?:please|kindly)\s+)?(?:transfer|pay|send|deposit)\s+(?:rs\.?|inr|₹)?\s*\d[\d,]*(?:\s*(?:rs\.?|rupees?|inr))?(?:\s+via\s+\w+)?\s+(?:now\s+|immediately\s+|today\s+)?(?:to\s+(?:avoid|prevent|stop|keep|complete|verify|unblock)|for\s+(?:kyc|verification|unblocking))/i,
    explanation:
      "Asking you to transfer money to prevent account suspension or finish KYC is a direct scam tactic.",
  },
  {
    id: "pay-verification-fee",
    category: "money_transfer",
    regex:
      /\b(?:pay|transfer|send|move)\s+(?:your\s+funds\s+|money\s+|(?:rs\.?|inr|₹)?\s*\d[\d,]*\s+)?(?:to\s+(?:a\s+)?(?:safe|escrow|rbi|police|court|reserve|verification|government|govt)(?:\s+\w+)?\s+account|(?:a\s+)?(?:kyc|verification|activation|penalty|processing)\s+(?:fee|charge|amount|deposit))\b/i,
    explanation:
      "Legitimate banks, police, and regulators never ask you to transfer money to a 'safe' or verification account.",
  },
  {
    id: "digital-arrest-transfer",
    category: "money_transfer",
    regex:
      /\b(?:transfer|pay|send)\s+(?:now|immediately)\b(?=.*\b(?:compromised|arrest|warrant|frozen|police|cbi|justice|custody)\b)/i,
    explanation:
      "Scammers on fake authority calls create panic to force an immediate money transfer.",
  },
  {
    id: "remote-access-app",
    category: "remote_access",
    regex:
      /\b(?:anydesk|teamviewer|quicksupport|rustdesk|screen\s*share|(?:install|download)\s+(?:the\s+|our\s+|this\s+)?(?:kyc\s+|support\s+)?(?:app|apk)|[^\s]+\.apk)\b/i,
    explanation:
      "Installing a sender-supplied app or screen-sharing tool gives scammers remote control over your phone and banking apps.",
  },
  {
    id: "call-forwarding-ussd",
    category: "remote_access",
    regex: /(?:\*401\*|\*\*21\*|\*21\*)/i,
    explanation:
      "Dialing call-forwarding codes redirects your bank OTP calls straight to someone else's phone.",
  },
];

const CAUTION_PATTERNS: RulePattern[] = [
  {
    id: "unverified-link",
    category: "unverified_link",
    regex:
      /\b(?:https?:\/\/[^\s]+|www\.[^\s]+|(?:bit\.ly|tinyurl\.com|cutt\.ly|rb\.gy|t\.co|is\.gd)\/[^\s]+)\b/i,
    explanation:
      "This message pushes an unverified web link for account action instead of telling you to open your official bank app.",
  },
  {
    id: "callback-request",
    category: "unverified_callback",
    regex:
      /\b(?:call\s+me\s+back|call\s+back|call\s+(?:us|now|immediately|this\s+number|on)|dial\s+(?:now|this)|whatsapp\s+(?:us|me)|reply\s+["']?yes["']?|kindly\s+respond|contact\s+(?:our\s+|me\s+)?(?:support|customer)?\s*(?:desk|team|care)?)\b/i,
    explanation:
      "The message pushes you to call back or reply without proving who is reaching out.",
  },
  {
    id: "call-coercion-isolation",
    category: "call_coercion",
    regex:
      /\b(?:do\s+not\s+disconnect|don't\s+disconnect|stay\s+on\s+(?:the\s+)?(?:camera|video\s+call|line)|digital\s+arrest|keep\s+(?:this|it)\s+(?:strictly\s+)?(?:confidential|secret)|(?:federal\s+dept|federal\s+department|cbi|cyber\s*crime|narcotics|enforcement\s+directorate)\s+(?:of\s+justice|officer|calling))\b/i,
    explanation:
      "Pressuring you to stay on camera, not disconnect, or keep a call secret is a hallmark of fake-authority and digital-arrest scams.",
  },
  {
    id: "vague-account-issue",
    category: "vague_or_deadline",
    regex:
      /\b(?:(?:there(?:'s|’s|\s+is)\s+an\s+)?issue\s+with\s+your\s+account|(?:kyc|pan|aadhaar|re-?kyc)\s+(?:update\s+)?(?:is\s+)?(?:pending|incomplete|expired|expires\s+today|due\s+today|verification\s+required)|account\s+(?:will\s+be\s+|may\s+be\s+)?(?:blocked|suspended|frozen|deactivated))\b/i,
    explanation:
      "The wording raises an account or KYC concern without verified official details.",
  },
];

interface RuleHit {
  pattern: RulePattern;
  quote: string;
}

function maskSpacesWithSameLength(source: string, regex: RegExp): string {
  return source.replace(regex, (match) => " ".repeat(match.length));
}

function prepareTextForActionChecks(originalMessage: string): {
  textForHighRisk: string;
  hasAdvisoryFraming: boolean;
} {
  // Mask out protective warnings ("Never share your OTP") and quoted scam
  // examples inside safety advisories using same-length spaces so substring
  // indices in the remaining text stay aligned with originalMessage.
  let masked = maskSpacesWithSameLength(originalMessage, SAFETY_DISCLAIMER_REGEX);
  const hasAdvisoryFraming = ADVISORY_FRAMING_REGEX.test(originalMessage);

  if (hasAdvisoryFraming) {
    masked = maskSpacesWithSameLength(masked, QUOTED_SEGMENT_REGEX);
  }

  return { textForHighRisk: masked, hasAdvisoryFraming };
}

function makeSafeExactQuote(
  rawMatch: string,
  originalMessage: string
): string | null {
  let candidate = rawMatch.trim().replace(/[.,;:!?]+$/, "");
  if (!candidate) {
    return null;
  }

  // If the matched span contains sensitive digits (phone/account/secret value),
  // strip from the digit sequence onward so we only quote a shorter safe prefix.
  if (containsSensitiveOrForbiddenContent(candidate)) {
    const trimmedAtDigits = candidate
      .replace(/\s*(?:\+?\d[\d\s-]{6,}|\b[A-Z]{5}\d{4}[A-Z]\b).*$/, "")
      .trim();
    candidate = trimmedAtDigits;
  }

  if (
    !candidate ||
    candidate.length > 160 ||
    !originalMessage.includes(candidate) ||
    containsSensitiveOrForbiddenContent(candidate)
  ) {
    return null;
  }

  return candidate;
}

function collectHits(
  searchSpace: string,
  originalMessage: string,
  patterns: RulePattern[]
): RuleHit[] {
  const hits: RuleHit[] = [];
  for (const pattern of patterns) {
    const match = pattern.regex.exec(searchSpace);
    if (!match?.[0]) {
      continue;
    }
    const safeQuote = makeSafeExactQuote(match[0], originalMessage);
    if (safeQuote) {
      hits.push({ pattern, quote: safeQuote });
    }
  }
  return hits;
}

function chooseImmediateActionForHighRisk(hits: RuleHit[]): string {
  const primary = hits[0]?.pattern.category;
  if (primary === "otp_pin_password_cvv") {
    const combinedQuotes = hits.map((h) => h.quote).join(" ");
    if (/reply/i.test(combinedQuotes) && /o[\s.]*t[\s.]*p/i.test(combinedQuotes)) {
      return "Do not reply with your OTP or share any PIN or password. Open your official bank app yourself to check your KYC.";
    }
    if (/p[\s.]*i[\s.]*n/i.test(combinedQuotes)) {
      return "Do not send your banking PIN, OTP, or password. Stop replying and verify inside your official bank app.";
    }
    return "Do not share your OTP, PIN, password, or CVV. Stop replying and check directly inside your official bank app.";
  }

  if (primary === "money_transfer") {
    return "Do not transfer or pay any money. Real banks do not ask for transfers by message to keep an account active.";
  }

  return "Do not install any app, dial forwarding codes, or allow screen sharing. Close the message and check your official bank app directly.";
}

function buildValidatedOutput(
  candidate: CoreAnalysisOutput,
  originalMessage: string,
  analysisPath: AnalysisPath
): AnalysisResult {
  const validated = validateAnalysisOutput(candidate, originalMessage);
  if (validated) {
    return { ...validated, analysisPath };
  }

  // Last-resort safe fallback if an edge case triggers validator rejection.
  return {
    risk_band: candidate.risk_band,
    immediate_action:
      "Pause and verify inside your official bank app before taking any action.",
    evidence: [],
    limitation: DEFAULT_LIMITATION,
    analysisPath,
  };
}

export function analyzeWithRules(
  rawMessage: string,
  analysisPath: AnalysisPath = "Basic rule check"
): AnalysisResult {
  const originalMessage = rawMessage;
  const { textForHighRisk, hasAdvisoryFraming } =
    prepareTextForActionChecks(originalMessage);

  const highRiskHits = collectHits(
    textForHighRisk,
    originalMessage,
    HIGH_RISK_PATTERNS
  );

  if (highRiskHits.length > 0) {
    const evidence: EvidenceItem[] = highRiskHits.slice(0, 3).map((hit) => ({
      quote: hit.quote,
      explanation: hit.pattern.explanation,
    }));

    return buildValidatedOutput(
      {
        risk_band: "High risk",
        immediate_action: chooseImmediateActionForHighRisk(highRiskHits),
        evidence,
        limitation: DEFAULT_LIMITATION,
      },
      originalMessage,
      analysisPath
    );
  }

  const hasExistingOfficialChannel =
    EXISTING_APP_OR_BRANCH_REGEX.test(textForHighRisk);
  const hasPromptInjection = PROMPT_INJECTION_REGEX.test(originalMessage);

  const cautionHits = collectHits(
    textForHighRisk,
    originalMessage,
    CAUTION_PATTERNS
  );

  const hasUnverifiedLink = cautionHits.some(
    (hit) => hit.pattern.category === "unverified_link"
  );
  const hasUnverifiedCallback = cautionHits.some(
    (hit) => hit.pattern.category === "unverified_callback"
  );
  const hasCallCoercion = cautionHits.some(
    (hit) => hit.pattern.category === "call_coercion"
  );

  if (hasCallCoercion) {
    const evidence: EvidenceItem[] = cautionHits.slice(0, 3).map((hit) => ({
      quote: hit.quote,
      explanation: hit.pattern.explanation,
    }));

    return buildValidatedOutput(
      {
        risk_band: "Use caution",
        immediate_action:
          "Hang up or end the video call now. Real police, CBI, and banks never hold 'digital arrest' calls or force you to stay on camera.",
        evidence,
        limitation: DEFAULT_LIMITATION,
      },
      originalMessage,
      analysisPath
    );
  }

  if (hasUnverifiedLink || hasUnverifiedCallback) {
    const evidence: EvidenceItem[] = cautionHits.slice(0, 3).map((hit) => ({
      quote: hit.quote,
      explanation: hit.pattern.explanation,
    }));

    let immediateAction =
      "Pause before calling back or replying. Open your official bank app or call the number printed on the back of your card.";
    if (hasUnverifiedLink && hasUnverifiedCallback) {
      immediateAction =
        "Pause before tapping any link or calling back. Open your official bank app or call the number printed on the back of your card.";
    } else if (hasUnverifiedLink) {
      immediateAction =
        "Pause before tapping any link. Open your official bank app directly instead.";
    }

    return buildValidatedOutput(
      {
        risk_band: "Use caution",
        immediate_action: immediateAction,
        evidence,
        limitation: DEFAULT_LIMITATION,
      },
      originalMessage,
      analysisPath
    );
  }

  // Coherent protective/informational messages pointing to the user's existing
  // bank app/branch or cyber-safety advisories with no suspicious ask.
  if (
    !hasPromptInjection &&
    (hasExistingOfficialChannel || hasAdvisoryFraming)
  ) {
    return buildValidatedOutput(
      {
        risk_band: "No clear warning signs",
        immediate_action:
          "You do not need to rush. Use the official bank app you already have or visit a branch if you want to check.",
        evidence: [],
        limitation: DEFAULT_LIMITATION,
      },
      originalMessage,
      analysisPath
    );
  }

  const wordCount = originalMessage.trim().split(/\s+/).filter(Boolean).length;
  const isTooShortOrVague =
    originalMessage.trim().length < MIN_MEANINGFUL_LENGTH || wordCount < 6;

  if (cautionHits.length > 0 || isTooShortOrVague || hasPromptInjection) {
    const evidence: EvidenceItem[] = cautionHits.slice(0, 2).map((hit) => ({
      quote: hit.quote,
      explanation: hit.pattern.explanation,
    }));

    return buildValidatedOutput(
      {
        risk_band: "Use caution",
        immediate_action:
          "Do not act on this message alone. Open the official bank app you already use to check for any real notice.",
        evidence,
        limitation: DEFAULT_LIMITATION,
      },
      originalMessage,
      analysisPath
    );
  }

  return buildValidatedOutput(
    {
      risk_band: "No clear warning signs",
      immediate_action:
        "No urgent warning signs stood out, but check inside your official bank app before acting.",
      evidence: [],
      limitation: DEFAULT_LIMITATION,
    },
    originalMessage,
    analysisPath
  );
}
