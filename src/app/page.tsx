import fs from "node:fs";
import path from "node:path";
import { PauseKycApp } from "@/components/PauseKycApp";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const openingVideoPath = path.join(
    process.cwd(),
    "public",
    "media",
    "pausekyc-opening.mp4"
  );
  const hasOpeningVideo = fs.existsSync(openingVideoPath);

  return <PauseKycApp hasOpeningVideo={hasOpeningVideo} />;
}
