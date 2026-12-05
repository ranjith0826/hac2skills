import { NextResponse } from "next/server";
import { analyzeMessageWithFallback } from "@/lib/gemini";
import { validateMessageInput } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request format. Please submit a text message." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawMessage =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).message
      : undefined;

  const validation = validateMessageInput(rawMessage);
  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await analyzeMessageWithFallback(validation.message);

  return NextResponse.json(result, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
