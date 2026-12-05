import { describe, expect, it } from "vitest";
import { analyzeWithRules } from "@/lib/rule-engine";
import { PRACTICE_EXAMPLES } from "@/lib/types";

describe("analyzeWithRules", () => {
  it("flags the 'Threat and OTP request' practice example as High risk with exact quote", () => {
    const example = PRACTICE_EXAMPLES.find((e) => e.id === "threat-otp")!;
    const result = analyzeWithRules(example.message);

    expect(result.risk_band).toBe("High risk");
    expect(result.analysisPath).toBe("Basic rule check");
    expect(result.evidence.length).toBeGreaterThan(0);
    for (const item of result.evidence) {
      expect(example.message.includes(item.quote)).toBe(true);
    }
    expect(result.immediate_action.toLowerCase()).toContain("otp");
  });

  it("classifies the 'Routine reminder' practice example as No clear warning signs", () => {
    const example = PRACTICE_EXAMPLES.find((e) => e.id === "routine-reminder")!;
    const result = analyzeWithRules(example.message);

    expect(result.risk_band).toBe("No clear warning signs");
    expect(result.limitation.toLowerCase()).toContain("cannot verify");
    expect(result.analysisPath).toBe("Basic rule check");
  });

  it("classifies the 'Too little information' practice example as Use caution", () => {
    const example = PRACTICE_EXAMPLES.find((e) => e.id === "too-little-info")!;
    const result = analyzeWithRules(example.message);

    expect(result.risk_band).toBe("Use caution");
    for (const item of result.evidence) {
      expect(example.message.includes(item.quote)).toBe(true);
    }
  });

  it("upgrades an edited routine reminder to High risk when an OTP request is added", () => {
    const routine = PRACTICE_EXAMPLES.find((e) => e.id === "routine-reminder")!;
    const edited = `${routine.message} Please share your OTP immediately.`;
    const result = analyzeWithRules(edited);

    expect(result.risk_band).toBe("High risk");
  });

  it("treats deadline or KYC alone as Use caution rather than High risk", () => {
    const result = analyzeWithRules("URGENT: Your bank KYC expires today.");
    expect(result.risk_band).toBe("Use caution");
  });

  it("detects remote-access and call-forwarding hooks as High risk without repeating phone numbers", () => {
    const anydeskMsg =
      "Your KYC verification failed. Install AnyDesk now to finish KYC.";
    expect(analyzeWithRules(anydeskMsg).risk_band).toBe("High risk");

    const ussdMsg =
      "Dial *401*9876543210# to verify your bank KYC today.";
    const ussdResult = analyzeWithRules(ussdMsg);
    expect(ussdResult.risk_band).toBe("High risk");
    expect(JSON.stringify(ussdResult)).not.toContain("9876543210");
  });

  it("supports labelling true offline execution as Basic offline check", () => {
    const result = analyzeWithRules(
      "Your KYC update is pending.",
      "Basic offline check"
    );
    expect(result.analysisPath).toBe("Basic offline check");
  });

  it("flags fake police/digital-arrest video call scripts with safe-account transfers as High risk", () => {
    const fakePoliceCall =
      "This is the Federal Department of Justice. Your accounts are compromised. Do not disconnect, stay on camera, and transfer Rs 25000 to a safe verification account now.";
    const res = analyzeWithRules(fakePoliceCall);
    expect(res.risk_band).toBe("High risk");

    const pressureOnlyCall =
      "Stay on the video call and do not disconnect while our CBI officer checks your file.";
    const pressureRes = analyzeWithRules(pressureOnlyCall);
    expect(pressureRes.risk_band).toBe("Use caution");
    expect(pressureRes.immediate_action.toLowerCase()).toContain("hang up");
  });
});
