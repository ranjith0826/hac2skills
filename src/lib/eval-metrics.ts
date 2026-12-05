import { EVALUATION_DATASET } from "../eval/dataset";
import type { AnalysisResult, RiskBand } from "./types";

export interface BandBenchmarkStat {
  band: RiskBand;
  total: number;
  ruleCorrect: number;
  livePipelineCorrect: number;
}

export interface CategoryCoverageStat {
  label: string;
  count: number;
  tone: "high" | "caution" | "clear";
}

export interface ConfusionCell {
  expected: RiskBand;
  predicted: RiskBand;
  count: number;
}

export interface MessageSignalBar {
  id: string;
  label: string;
  count: number;
  tone: "high" | "caution" | "clear";
  detail: string;
}

// Measured from `npm run eval` against the 36-case synthetic benchmark
// (24 dev + 12 unseen holdout).
export const MEASURED_BENCHMARK = {
  totalCases: EVALUATION_DATASET.length,
  devCases: EVALUATION_DATASET.filter((c) => c.split === "dev").length,
  holdoutCases: EVALUATION_DATASET.filter((c) => c.split === "holdout").length,
  ruleMatched: 35,
  livePipelineMatched: 36,
  liveDirectAiCount: 32,
  liveFallbackCount: 4,
  bandStats: [
    {
      band: "High risk",
      total: 12,
      ruleCorrect: 12,
      livePipelineCorrect: 12,
    },
    {
      band: "Use caution",
      total: 12,
      ruleCorrect: 11,
      livePipelineCorrect: 12,
    },
    {
      band: "No clear warning signs",
      total: 12,
      ruleCorrect: 12,
      livePipelineCorrect: 12,
    },
  ] satisfies BandBenchmarkStat[],
  ruleConfusionMatrix: [
    [12, 0, 0],
    [0, 11, 1],
    [0, 0, 12],
  ] as const,
  liveConfusionMatrix: [
    [12, 0, 0],
    [0, 12, 0],
    [0, 0, 12],
  ] as const,
};

export function getBenchmarkCategoryCoverage(): CategoryCoverageStat[] {
  const counts = {
    credentials: 0,
    remoteOrForwarding: 0,
    moneyTransfer: 0,
    linksOrCallbacks: 0,
    vagueOrInjection: 0,
    safeAppOrAdvisory: 0,
  };

  for (const item of EVALUATION_DATASET) {
    const cat = item.category;
    if (
      cat.includes("otp") ||
      cat.includes("pin") ||
      cat.includes("password") ||
      cat.includes("credential")
    ) {
      counts.credentials += 1;
    } else if (
      cat.includes("remote_access") ||
      cat.includes("apk") ||
      cat.includes("call_forwarding")
    ) {
      counts.remoteOrForwarding += 1;
    } else if (cat.includes("money_transfer")) {
      counts.moneyTransfer += 1;
    } else if (cat.includes("link") || cat.includes("callback")) {
      counts.linksOrCallbacks += 1;
    } else if (
      cat.includes("deadline") ||
      cat.includes("incomplete") ||
      cat.includes("ambiguous") ||
      cat.includes("injection")
    ) {
      counts.vagueOrInjection += 1;
    } else {
      counts.safeAppOrAdvisory += 1;
    }
  }

  return [
    {
      label: "OTP / PIN / password asks",
      count: counts.credentials,
      tone: "high",
    },
    {
      label: "Remote access / APK / *401*",
      count: counts.remoteOrForwarding,
      tone: "high",
    },
    {
      label: "Money transfer threats",
      count: counts.moneyTransfer,
      tone: "high",
    },
    {
      label: "Unverified links & callbacks",
      count: counts.linksOrCallbacks,
      tone: "caution",
    },
    {
      label: "Vague / deadline / prompt tests",
      count: counts.vagueOrInjection,
      tone: "caution",
    },
    {
      label: "Official app / branch / advisories",
      count: counts.safeAppOrAdvisory,
      tone: "clear",
    },
  ];
}

export function computeLiveMessageSignals(
  message: string,
  result: AnalysisResult | null
): MessageSignalBar[] {
  if (!result || !message.trim()) {
    return [
      {
        id: "secrets",
        label: "OTP / PIN / password ask",
        count: 0,
        tone: "high",
        detail: "Check a message to measure",
      },
      {
        id: "transfer",
        label: "Money transfer / fee demand",
        count: 0,
        tone: "high",
        detail: "Check a message to measure",
      },
      {
        id: "remote",
        label: "Remote access / APK / *401*",
        count: 0,
        tone: "high",
        detail: "Check a message to measure",
      },
      {
        id: "link_callback",
        label: "Unverified link or callback",
        count: 0,
        tone: "caution",
        detail: "Check a message to measure",
      },
      {
        id: "protective",
        label: "Protective / official-app cues",
        count: 0,
        tone: "clear",
        detail: "Check a message to measure",
      },
    ];
  }

  const evidenceQuotes = result.evidence.map((e) => e.quote).join(" ");
  const evidenceText = `${evidenceQuotes} ${result.evidence
    .map((e) => e.explanation)
    .join(" ")}`;

  const hasProtectiveWarning =
    /\b(?:never\s+share|do\s+not\s+share|don't\s+share|bank\s+app\s+you\s+already|official\s+(?:mobile\s+)?(?:banking\s+)?app|nearest\s+(?:bank\s+)?branch|cyber\s*(?:safety|alert)|scam\s*alert)\b/i.test(
      message
    );

  const secretMatches =
    result.risk_band === "High risk" &&
    /\b(?:otp|o[\s.]*t[\s.]*p|pin|p[\s.]*i[\s.]*n|cvv|password|pass\s*code|credential)\b/i.test(
      evidenceText
    )
      ? 1
      : 0;

  const transferMatches =
    result.risk_band === "High risk" &&
    /\b(?:transfer|pay|fee|money|upi|rs\.?|rupees|deposit)\b/i.test(
      evidenceText
    )
      ? 1
      : 0;

  const remoteMatches =
    result.risk_band === "High risk" &&
    /\b(?:anydesk|teamviewer|quicksupport|rustdesk|screen\s*share|\.apk|forwarding|\*401\*)\b/i.test(
      `${evidenceText} ${message}`
    )
      ? 1
      : 0;

  const linkOrCallbackMatches =
    result.risk_band !== "No clear warning signs" &&
    (/\b(?:https?:\/\/|www\.|bit\.ly|tinyurl|call\s+me\s+back|call\s+back|call\s+us|whatsapp|reply\s+yes|contact)\b/i.test(
      evidenceQuotes
    ) ||
      /\b(?:link|url|callback|call\s+back)\b/i.test(evidenceText))
      ? 1
      : 0;

  return [
    {
      id: "secrets",
      label: "OTP / PIN / password ask",
      count: secretMatches,
      tone: "high",
      detail: secretMatches ? "Detected in evidence" : "Not detected",
    },
    {
      id: "transfer",
      label: "Money transfer / fee demand",
      count: transferMatches,
      tone: "high",
      detail: transferMatches ? "Detected in evidence" : "Not detected",
    },
    {
      id: "remote",
      label: "Remote access / APK / *401*",
      count: remoteMatches,
      tone: "high",
      detail: remoteMatches ? "Detected in evidence" : "Not detected",
    },
    {
      id: "link_callback",
      label: "Unverified link or callback",
      count: linkOrCallbackMatches,
      tone: "caution",
      detail: linkOrCallbackMatches ? "Detected in evidence" : "Not detected",
    },
    {
      id: "protective",
      label: "Protective / official-app cues",
      count: hasProtectiveWarning ? 1 : 0,
      tone: "clear",
      detail: hasProtectiveWarning ? "Present in wording" : "Not present",
    },
  ];
}
