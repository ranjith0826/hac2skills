import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/analyze/route";
import { analyzeMessageWithFallback } from "@/lib/gemini";
import { DEFAULT_LIMITATION, MAX_MESSAGE_LENGTH } from "@/lib/types";

describe("POST /api/analyze and Gemini fallback", () => {
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  afterEach(() => {
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
    if (originalModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = originalModel;
    }
    vi.restoreAllMocks();
  });

  it("returns 400 on blank or overlong input", async () => {
    const blankReq = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "   " }),
    });
    expect((await POST(blankReq)).status).toBe(400);

    const longReq = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "x".repeat(MAX_MESSAGE_LENGTH + 5) }),
    });
    expect((await POST(longReq)).status).toBe(400);
  });

  it("falls back to Basic rule check when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;

    const req = new Request("http://localhost/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Your KYC expires today. Reply with your OTP to keep your account active.",
      }),
    });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(data.analysisPath).toBe("Basic rule check");
    expect(data.risk_band).toBe("High risk");
    expect(data.fallbackReason).toBe("missing_api_key");
  });

  it("disables tools/URL-fetching and uses AI-assisted check when Gemini returns valid structured JSON", async () => {
    process.env.GEMINI_API_KEY = "test-placeholder-key";
    process.env.GEMINI_MODEL = "gemini-custom-test";

    const mockFetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toContain("gemini-custom-test");
        const sentBody = JSON.parse(String(init?.body ?? "{}"));
        expect(sentBody.tools).toBeUndefined();

        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        risk_band: "High risk",
                        immediate_action:
                          "Do not reply with your OTP or share any secret code.",
                        evidence: [
                          {
                            quote: "Reply with your OTP",
                            explanation:
                              "Banks do not ask you to reply with an OTP by SMS.",
                          },
                        ],
                        limitation: DEFAULT_LIMITATION,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
    );

    const result = await analyzeMessageWithFallback(
      "Your KYC expires today. Reply with your OTP to keep your account active.",
      mockFetch as unknown as typeof fetch
    );

    expect(result.analysisPath).toBe("AI-assisted check");
    expect(result.risk_band).toBe("High risk");
    expect(result.evidence[0]?.quote).toBe("Reply with your OTP");
  });

  it("falls back to Basic rule check when Gemini errors, outputs absent evidence, or exposes phone numbers", async () => {
    process.env.GEMINI_API_KEY = "test-placeholder-key";

    const failingFetch = vi.fn(
      async () => new Response("Server error", { status: 503 })
    );
    const failRes = await analyzeMessageWithFallback(
      "Kindly send your banking PIN so I can complete your verification.",
      failingFetch as unknown as typeof fetch
    );
    expect(failRes.analysisPath).toBe("Basic rule check");
    expect(failRes.risk_band).toBe("High risk");
    expect(failRes.fallbackReason).toBe("provider_http_503");

    const hallucinatedFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        risk_band: "High risk",
                        immediate_action: "Do not call 9876543210.",
                        evidence: [
                          {
                            quote: "Invented quote not in input",
                            explanation: "Bad quote.",
                          },
                        ],
                        limitation: DEFAULT_LIMITATION,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
    );
    const badRes = await analyzeMessageWithFallback(
      "Kindly send your banking PIN so I can complete your verification.",
      hallucinatedFetch as unknown as typeof fetch
    );
    expect(badRes.analysisPath).toBe("Basic rule check");
    expect(badRes.fallbackReason).toBe("invalid_model_output");
    expect(badRes.risk_band).toBe("High risk");
  });
});
