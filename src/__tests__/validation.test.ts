import { describe, expect, it } from "vitest";
import { DEFAULT_LIMITATION, MAX_MESSAGE_LENGTH } from "@/lib/types";
import {
  parseAndValidateModelOutput,
  validateAnalysisOutput,
  validateMessageInput,
} from "@/lib/validation";

describe("validateMessageInput", () => {
  it("rejects blank and whitespace-only messages", () => {
    expect(validateMessageInput("").ok).toBe(false);
    expect(validateMessageInput("   \n\t  ").ok).toBe(false);
    expect(validateMessageInput(null).ok).toBe(false);
  });

  it("rejects messages longer than MAX_MESSAGE_LENGTH", () => {
    const longText = "a".repeat(MAX_MESSAGE_LENGTH + 1);
    const res = validateMessageInput(longText);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain(String(MAX_MESSAGE_LENGTH));
    }
  });

  it("strips unsafe control characters and trims valid messages", () => {
    const res = validateMessageInput("  Hello\u0000 world\u0007  ");
    expect(res).toEqual({ ok: true, message: "Hello world" });
  });
});

describe("validateAnalysisOutput & parseAndValidateModelOutput", () => {
  const sampleMessage =
    "Your KYC expires today. Reply with your OTP 482913 or call +91 9876543210.";

  it("accepts valid structured JSON with exact substring evidence and empty evidence", () => {
    const valid = JSON.stringify({
      risk_band: "High risk",
      immediate_action: "Do not reply with your OTP or call any number.",
      evidence: [
        {
          quote: "Reply with your OTP",
          explanation: "Banks never ask you to reply with an OTP.",
        },
      ],
      limitation: DEFAULT_LIMITATION,
    });

    const parsed = parseAndValidateModelOutput(valid, sampleMessage);
    expect(parsed).not.toBeNull();
    expect(parsed?.risk_band).toBe("High risk");

    const emptyEvidence = validateAnalysisOutput(
      {
        risk_band: "Use caution",
        immediate_action: "Open your official bank app to check.",
        evidence: [],
        limitation: DEFAULT_LIMITATION,
      },
      "There's an issue with your account. Call me back."
    );
    expect(emptyEvidence).not.toBeNull();
    expect(emptyEvidence?.evidence).toEqual([]);
  });

  it("rejects evidence quotes absent from the input", () => {
    const absentQuote = JSON.stringify({
      risk_band: "High risk",
      immediate_action: "Stop now.",
      evidence: [
        {
          quote: "Transfer Rs 5000 right now",
          explanation: "Demands money.",
        },
      ],
      limitation: DEFAULT_LIMITATION,
    });

    expect(parseAndValidateModelOutput(absentQuote, sampleMessage)).toBeNull();
  });

  it("rejects outputs that expose secrets, phone numbers, account numbers, or confidence %", () => {
    const leaksPhone = validateAnalysisOutput(
      {
        risk_band: "High risk",
        immediate_action: "Do not call +91 9876543210.",
        evidence: [],
        limitation: DEFAULT_LIMITATION,
      },
      sampleMessage
    );
    expect(leaksPhone).toBeNull();

    const leaksSecretValue = validateAnalysisOutput(
      {
        risk_band: "High risk",
        immediate_action: "Do not share OTP.",
        evidence: [
          {
            quote: "OTP 482913",
            explanation: "Never share OTPs.",
          },
        ],
        limitation: DEFAULT_LIMITATION,
      },
      sampleMessage
    );
    expect(leaksSecretValue).toBeNull();

    const leaksConfidence = validateAnalysisOutput(
      {
        risk_band: "High risk",
        immediate_action: "Do not share OTP (99% confidence scam).",
        evidence: [],
        limitation: DEFAULT_LIMITATION,
      },
      sampleMessage
    );
    expect(leaksConfidence).toBeNull();
  });

  it("rejects unsupported risk bands, malformed JSON, and sender certification", () => {
    expect(parseAndValidateModelOutput("{bad json", sampleMessage)).toBeNull();

    const badBand = JSON.stringify({
      risk_band: "Critical",
      immediate_action: "Stop.",
      evidence: [],
      limitation: DEFAULT_LIMITATION,
    });
    expect(parseAndValidateModelOutput(badBand, sampleMessage)).toBeNull();

    const certifiesSender = validateAnalysisOutput(
      {
        risk_band: "No clear warning signs",
        immediate_action: "Check your app.",
        evidence: [],
        limitation: "This sender is genuine and cannot verify extra links.",
      },
      "Open the bank app you already use."
    );
    expect(certifiesSender).toBeNull();
  });
});
