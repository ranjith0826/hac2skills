import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/analyze-media/route";
import { analyzeMediaWithGemini } from "@/lib/gemini";
import { DEFAULT_LIMITATION } from "@/lib/types";

describe("POST /api/analyze-media and Gemini multimodal validation", () => {
  const originalApiKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
    vi.restoreAllMocks();
  });

  it("returns 400 when no file is uploaded", async () => {
    const form = new FormData();
    const req = new Request("http://localhost/api/analyze-media", {
      method: "POST",
      body: form,
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 on unsupported media MIME type", async () => {
    const form = new FormData();
    form.append(
      "file",
      new File(["plain text"], "notes.txt", { type: "text/plain" })
    );
    const req = new Request("http://localhost/api/analyze-media", {
      method: "POST",
      body: form,
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 503 with needsTextFallback when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array([1, 2, 3, 4])], "call.webm", {
        type: "audio/webm",
      })
    );
    const req = new Request("http://localhost/api/analyze-media", {
      method: "POST",
      body: form,
    });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(503);
    expect(data.needsTextFallback).toBe(true);
    expect(data.reason).toBe("missing_api_key");
  });

  it("returns AI-assisted check for valid Gemini multimodal output and rejects phone leaks", async () => {
    process.env.GEMINI_API_KEY = "test-placeholder-key";

    const okFetch = vi.fn(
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
                        immediate_action:
                          "Hang up immediately and do not transfer any money.",
                        evidence: [
                          {
                            quote: "Do not disconnect, transfer now",
                            explanation:
                              "Fake officials pressure callers not to hang up and demand transfers.",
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

    const okOutcome = await analyzeMediaWithGemini(
      {
        base64Data: "AQID",
        mimeType: "video/mp4",
        mediaKind: "video",
      },
      okFetch as unknown as typeof fetch
    );
    expect(okOutcome.ok).toBe(true);
    if (okOutcome.ok) {
      expect(okOutcome.result.analysisPath).toBe("AI-assisted check");
      expect(okOutcome.result.risk_band).toBe("High risk");
    }

    const leakyFetch = vi.fn(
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
                        immediate_action: "Do not call +91 9876543210.",
                        evidence: [],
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
    const badOutcome = await analyzeMediaWithGemini(
      {
        base64Data: "AQID",
        mimeType: "audio/webm",
        mediaKind: "audio",
      },
      leakyFetch as unknown as typeof fetch
    );
    expect(badOutcome.ok).toBe(false);
    if (!badOutcome.ok) {
      expect(badOutcome.reason).toBe("invalid_model_output");
    }
  });
});
