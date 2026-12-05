import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { analyzeMediaWithGemini } from "@/lib/gemini";

export const runtime = "nodejs";

const MAX_MEDIA_BYTES = 12 * 1024 * 1024; // 12 MB
const ALLOWED_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/webm",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

function normalizeMimeType(rawType: string): string {
  return rawType.split(";")[0]?.trim().toLowerCase() ?? "";
}

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid upload format. Please select an audio or video file." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const useDemoClip = formData.get("useDemoClip") === "true";

  let buffer: Buffer;
  let mimeType: string;

  if (useDemoClip) {
    const demoPath = path.join(
      process.cwd(),
      "public",
      "media",
      "pausekyc-opening.mp4"
    );
    if (!fs.existsSync(demoPath)) {
      return NextResponse.json(
        { error: "Demo call clip is not available on the server." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }
    buffer = fs.readFileSync(demoPath);
    mimeType = "video/mp4";
  } else {
    const uploaded = formData.get("file");
    if (!(uploaded instanceof File)) {
      return NextResponse.json(
        { error: "Choose a call recording or video clip first, or record audio." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (uploaded.size <= 0) {
      return NextResponse.json(
        { error: "That recording file is empty. Please try another clip." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (uploaded.size > MAX_MEDIA_BYTES) {
      return NextResponse.json(
        {
          error:
            "That clip is larger than 12 MB. Please upload a shorter segment (under 30 seconds) or type what the caller said.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    mimeType = normalizeMimeType(uploaded.type);
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Please upload MP3, WAV, M4A, OGG, WEBM, or MP4 audio/video.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const arrayBuffer = await uploaded.arrayBuffer();
    buffer = Buffer.from(arrayBuffer);
  }

  const mediaKind = mimeType.startsWith("video/") ? "video" : "audio";
  const outcome = await analyzeMediaWithGemini({
    base64Data: buffer.toString("base64"),
    mimeType,
    mediaKind,
  });

  if (!outcome.ok) {
    return NextResponse.json(
      {
        error: outcome.error,
        reason: outcome.reason,
        needsTextFallback: true,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(outcome.result, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
