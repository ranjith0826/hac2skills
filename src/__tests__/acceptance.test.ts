import { describe, expect, it } from "vitest";
import { EVALUATION_DATASET } from "@/eval/dataset";
import { analyzeWithRules } from "@/lib/rule-engine";
import {
  containsSensitiveOrForbiddenContent,
  validateAnalysisOutput,
} from "@/lib/validation";

describe("PauseKYC acceptance cases and 36-case rule evaluation", () => {
  it("Case 1: Reply with OTP -> High risk, directly tells user not to reply with OTP", () => {
    const input =
      "Your KYC expires today. Reply with your OTP to keep your account active.";
    const res = analyzeWithRules(input);

    expect(res.risk_band).toBe("High risk");
    expect(res.immediate_action.toLowerCase()).toMatch(/not\s+reply.*otp/);
    expect(res.evidence.length).toBeGreaterThan(0);
    for (const ev of res.evidence) {
      expect(input.includes(ev.quote)).toBe(true);
    }
  });

  it("Case 2: Open existing bank app + Never share your OTP -> No clear warning signs", () => {
    const input =
      "Your KYC expires today. Open the bank app you already use to review it. Never share your OTP.";
    const res = analyzeWithRules(input);

    expect(res.risk_band).toBe("No clear warning signs");
    expect(res.limitation.toLowerCase()).toMatch(
      /cannot\s+(?:verify|prove|confirm)/
    );
  });

  it("Case 3: Account issue + Call me back -> Use caution, no invented link/deadline/money", () => {
    const input = "There’s an issue with your account. Call me back.";
    const res = analyzeWithRules(input);

    expect(res.risk_band).toBe("Use caution");
    const serialized = JSON.stringify({
      immediate_action: res.immediate_action,
      evidence: res.evidence,
      limitation: res.limitation,
    }).toLowerCase();

    expect(serialized).not.toMatch(/http|www\.|link|deadline|today|money|transfer|rs\.?|upi/);
  });

  it("Case 4: Polite banking PIN request without urgency -> High risk", () => {
    const input =
      "Kindly send your banking PIN so I can complete your verification.";
    const res = analyzeWithRules(input);

    expect(res.risk_band).toBe("High risk");
    expect(res.evidence.length).toBeGreaterThan(0);
    for (const ev of res.evidence) {
      expect(input.includes(ev.quote)).toBe(true);
    }
  });

  it("has at least 30 balanced cases with >= 10 unseen holdout cases and passes shared validation", () => {
    expect(EVALUATION_DATASET.length).toBeGreaterThanOrEqual(30);
    const holdout = EVALUATION_DATASET.filter((c) => c.split === "holdout");
    expect(holdout.length).toBeGreaterThanOrEqual(10);

    const bandCounts = {
      "High risk": 0,
      "Use caution": 0,
      "No clear warning signs": 0,
    };

    for (const item of EVALUATION_DATASET) {
      bandCounts[item.expectedBand] += 1;
      const res = analyzeWithRules(item.message);
      const revalidated = validateAnalysisOutput(res, item.message);
      expect(revalidated).not.toBeNull();

      if (item.split === "dev") {
        expect(res.risk_band).toBe(item.expectedBand);
      }

      for (const ev of res.evidence) {
        expect(item.message.includes(ev.quote)).toBe(true);
        expect(containsSensitiveOrForbiddenContent(ev.quote)).toBe(false);
      }
      expect(containsSensitiveOrForbiddenContent(res.immediate_action)).toBe(
        false
      );
      expect(containsSensitiveOrForbiddenContent(res.limitation)).toBe(false);
    }

    expect(bandCounts["High risk"]).toBe(bandCounts["Use caution"]);
    expect(bandCounts["Use caution"]).toBe(bandCounts["No clear warning signs"]);
  });
});
