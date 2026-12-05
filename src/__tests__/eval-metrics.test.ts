import { describe, expect, it } from "vitest";
import {
  computeLiveMessageSignals,
  getBenchmarkCategoryCoverage,
  MEASURED_BENCHMARK,
} from "@/lib/eval-metrics";
import { analyzeWithRules } from "@/lib/rule-engine";

describe("eval-metrics and chart data", () => {
  it("computes category coverage summing to the full 36-case dataset", () => {
    const coverage = getBenchmarkCategoryCoverage();
    const total = coverage.reduce((sum, item) => sum + item.count, 0);
    expect(total).toBe(MEASURED_BENCHMARK.totalCases);
    expect(total).toBe(36);
  });

  it("matches measured benchmark confusion matrix row sums", () => {
    for (const row of MEASURED_BENCHMARK.ruleConfusionMatrix) {
      expect(row[0] + row[1] + row[2]).toBe(12);
    }
    for (const row of MEASURED_BENCHMARK.liveConfusionMatrix) {
      expect(row[0] + row[1] + row[2]).toBe(12);
    }
  });

  it("computes live signal bars accurately for High risk OTP vs benign bank app reminder", () => {
    const otpMessage =
      "Your KYC expires today. Reply with your OTP to keep your account active.";
    const otpResult = analyzeWithRules(otpMessage);
    const otpSignals = computeLiveMessageSignals(otpMessage, otpResult);
    expect(otpSignals.find((s) => s.id === "secrets")?.count).toBe(1);

    const safeMessage =
      "Your KYC expires today. Open the bank app you already use to review it. Never share your OTP.";
    const safeResult = analyzeWithRules(safeMessage);
    const safeSignals = computeLiveMessageSignals(safeMessage, safeResult);
    expect(safeSignals.find((s) => s.id === "secrets")?.count).toBe(0);
    expect(safeSignals.find((s) => s.id === "protective")?.count).toBe(1);
  });
});
