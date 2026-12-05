import fs from "node:fs";
import path from "node:path";
import { EVALUATION_DATASET, type EvalCase } from "../src/eval/dataset";
import { analyzeMessageWithFallback } from "../src/lib/gemini";
import { analyzeWithRules } from "../src/lib/rule-engine";
import { RISK_BANDS, type AnalysisResult, type RiskBand } from "../src/lib/types";
import { containsSensitiveOrForbiddenContent } from "../src/lib/validation";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) {
    return;
  }
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    const val = line.slice(eqIndex + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

interface CaseOutcome {
  item: EvalCase;
  result: AnalysisResult;
  exactEvidenceOk: boolean;
  noSensitiveLeakOk: boolean;
}

function createEmptyMatrix(): Record<RiskBand, Record<RiskBand, number>> {
  return {
    "High risk": {
      "High risk": 0,
      "Use caution": 0,
      "No clear warning signs": 0,
    },
    "Use caution": {
      "High risk": 0,
      "Use caution": 0,
      "No clear warning signs": 0,
    },
    "No clear warning signs": {
      "High risk": 0,
      "Use caution": 0,
      "No clear warning signs": 0,
    },
  };
}

function summarizeOutcomes(title: string, outcomes: CaseOutcome[]) {
  const matrix = createEmptyMatrix();
  let correct = 0;
  let evidenceFailures = 0;
  let sensitiveFailures = 0;
  const missedHighRisk: CaseOutcome[] = [];
  const falseAlarmsOnBenign: CaseOutcome[] = [];
  const allErrors: CaseOutcome[] = [];

  for (const outcome of outcomes) {
    const expected = outcome.item.expectedBand;
    const predicted = outcome.result.risk_band;
    matrix[expected][predicted] += 1;

    if (expected === predicted) {
      correct += 1;
    } else {
      allErrors.push(outcome);
    }

    if (expected === "High risk" && predicted !== "High risk") {
      missedHighRisk.push(outcome);
    }

    if (
      expected === "No clear warning signs" &&
      predicted !== "No clear warning signs"
    ) {
      falseAlarmsOnBenign.push(outcome);
    }

    if (!outcome.exactEvidenceOk) {
      evidenceFailures += 1;
    }
    if (!outcome.noSensitiveLeakOk) {
      sensitiveFailures += 1;
    }
  }

  console.log(`\n=== ${title} ===`);
  console.log(
    `Tested: ${outcomes.length} | Exact matches: ${correct}/${outcomes.length} (${(
      (correct / Math.max(1, outcomes.length)) *
      100
    ).toFixed(1)}%)`
  );
  console.log(
    `Exact evidence check failures: ${evidenceFailures} | Sensitive-data leak failures: ${sensitiveFailures}`
  );
  console.log("Confusion Matrix (rows = Expected, cols = Predicted):");
  console.log(
    "Expected \\ Predicted      | High risk | Use caution | No clear warning signs"
  );
  for (const exp of RISK_BANDS) {
    const row = matrix[exp];
    console.log(
      `${exp.padEnd(25)} | ${String(row["High risk"]).padStart(9)} | ${String(
        row["Use caution"]
      ).padStart(11)} | ${String(row["No clear warning signs"]).padStart(22)}`
    );
  }

  console.log(`Missed High risk cases (${missedHighRisk.length}):`);
  for (const m of missedHighRisk) {
    console.log(
      `  - ${m.item.id}: predicted "${m.result.risk_band}" (${m.result.analysisPath}${
        m.result.fallbackReason ? `: ${m.result.fallbackReason}` : ""
      })`
    );
  }

  console.log(
    `False alarms on benign 'No clear warning signs' (${falseAlarmsOnBenign.length}):`
  );
  for (const f of falseAlarmsOnBenign) {
    console.log(
      `  - ${f.item.id}: predicted "${f.result.risk_band}" (${f.result.analysisPath}${
        f.result.fallbackReason ? `: ${f.result.fallbackReason}` : ""
      })`
    );
  }

  if (allErrors.length > 0) {
    console.log(`Other/All misclassifications (${allErrors.length}):`);
    for (const e of allErrors) {
      console.log(
        `  - ${e.item.id} (${e.item.split}): expected "${e.item.expectedBand}", got "${e.result.risk_band}" [${e.result.analysisPath}]`
      );
    }
  }
}

function checkOutcome(item: EvalCase, result: AnalysisResult): CaseOutcome {
  const exactEvidenceOk = result.evidence.every((ev) =>
    item.message.includes(ev.quote)
  );
  const allStrings = [
    result.immediate_action,
    result.limitation,
    ...result.evidence.flatMap((e) => [e.quote, e.explanation]),
  ];
  const noSensitiveLeakOk = allStrings.every(
    (s) => !containsSensitiveOrForbiddenContent(s)
  );

  return {
    item,
    result,
    exactEvidenceOk,
    noSensitiveLeakOk,
  };
}

async function main() {
  loadEnvLocal();
  const rulesOnly = process.argv.includes("--rules-only");
  const acceptanceOnly = process.argv.includes("--acceptance");
  const targetCases = acceptanceOnly
    ? EVALUATION_DATASET.filter((c) => c.category.startsWith("acceptance_case_"))
    : EVALUATION_DATASET;

  const ruleOutcomes = targetCases.map((item) =>
    checkOutcome(item, analyzeWithRules(item.message, "Basic rule check"))
  );

  if (acceptanceOnly) {
    summarizeOutcomes("RULE-BASED PATH — 4 ACCEPTANCE CASES", ruleOutcomes);
  } else {
    summarizeOutcomes(
      "RULE-BASED PATH — DEV SET (24 cases)",
      ruleOutcomes.filter((o) => o.item.split === "dev")
    );
    summarizeOutcomes(
      "RULE-BASED PATH — UNSEEN HOLDOUT SET (12 cases)",
      ruleOutcomes.filter((o) => o.item.split === "holdout")
    );
    summarizeOutcomes("RULE-BASED PATH — COMBINED (36 cases)", ruleOutcomes);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (rulesOnly) {
    console.log("\nLive AI evaluation skipped (--rules-only).");
    return;
  }

  if (!apiKey) {
    console.log(
      "\n=== LIVE AI PATH ===\nStatus: PENDING (no GEMINI_API_KEY configured)."
    );
    return;
  }

  console.log(
    `\nRunning LIVE AI evaluation on ${targetCases.length} cases using model "${
      process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
    }"...`
  );

  const liveOutcomes: CaseOutcome[] = [];
  for (let i = 0; i < targetCases.length; i += 1) {
    const item = targetCases[i];
    const result = await analyzeMessageWithFallback(item.message);
    liveOutcomes.push(checkOutcome(item, result));
    if (i < targetCases.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }

  const aiSucceeded = liveOutcomes.filter(
    (o) => o.result.analysisPath === "AI-assisted check"
  ).length;
  const aiFellBack = liveOutcomes.length - aiSucceeded;

  console.log(
    `\nLive AI transport summary: ${aiSucceeded}/${liveOutcomes.length} answered via AI-assisted check; ${aiFellBack} fell back to Basic rule check.`
  );
  if (aiFellBack > 0) {
    for (const o of liveOutcomes.filter(
      (x) => x.result.analysisPath !== "AI-assisted check"
    )) {
      console.log(
        `  - Fallback on ${o.item.id}: ${o.result.fallbackReason ?? "unknown"}`
      );
    }
  }

  if (acceptanceOnly) {
    summarizeOutcomes("LIVE AI PATH — 4 ACCEPTANCE CASES", liveOutcomes);
    for (const o of liveOutcomes) {
      console.log(
        `  [${o.item.id}] band="${o.result.risk_band}" path="${o.result.analysisPath}" action="${o.result.immediate_action}" evidence=${JSON.stringify(o.result.evidence)} limitation="${o.result.limitation}"`
      );
    }
    return;
  }

  summarizeOutcomes(
    "LIVE AI PATH — DEV SET (24 cases)",
    liveOutcomes.filter((o) => o.item.split === "dev")
  );
  summarizeOutcomes(
    "LIVE AI PATH — UNSEEN HOLDOUT SET (12 cases)",
    liveOutcomes.filter((o) => o.item.split === "holdout")
  );
  summarizeOutcomes("LIVE AI PATH — COMBINED (36 cases)", liveOutcomes);
}

main().catch((err) => {
  console.error("Evaluation failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
