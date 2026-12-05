"use client";

import { MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  CallWaveIcon,
  PauseIcon,
  PlayIcon,
  ShieldCrestIcon,
  SkipForwardIcon,
  WarningTriangleIcon,
} from "./VideoIcons";

interface ScrollIntroProps {
  hasOpeningVideo: boolean;
  isCheckerUnlocked: boolean;
  prefersReducedMotion: boolean;
  videoFailed: boolean;
  onVideoError: () => void;
  onUnlockChecker: () => void;
}

const FALLBACK_DURATION_SEC = 10.027;
const SCRUB_END_PROGRESS = 0.9;
const REVEAL_PROGRESS_THRESHOLD = 0.93;
const FINAL_HOLD_MS = 320;

type ActiveCaption = "countdown" | "shield" | null;

const SCENE_CHAPTERS = [
  { id: "call", label: "The Call", timeSec: 0.8 },
  { id: "countdown", label: "Funds Frozen", timeSec: 3.2 },
  { id: "shield", label: "Shield Active", timeSec: 6.8 },
] as const;

function getCaptionForTime(
  currentTime: number,
  duration: number
): ActiveCaption {
  const scale = duration > 0 ? duration / FALLBACK_DURATION_SEC : 1;
  const countdownStart = 1.85 * scale;
  const countdownEnd = 5.35 * scale;
  const shieldStart = 5.7 * scale;
  const shieldEnd = 8.75 * scale;

  if (currentTime >= countdownStart && currentTime < countdownEnd) {
    return "countdown";
  }
  if (currentTime >= shieldStart && currentTime < shieldEnd) {
    return "shield";
  }
  return null;
}

function getActiveChapterId(currentTime: number, duration: number): string {
  const scale = duration > 0 ? duration / FALLBACK_DURATION_SEC : 1;
  if (currentTime >= 5.5 * scale) {
    return "shield";
  }
  if (currentTime >= 1.85 * scale) {
    return "countdown";
  }
  return "call";
}

export function ScrollIntro({
  hasOpeningVideo,
  isCheckerUnlocked,
  prefersReducedMotion,
  videoFailed,
  onVideoError,
  onUnlockChecker,
}: ScrollIntroProps) {
  const isFallbackStaticMode =
    prefersReducedMotion || videoFailed || !hasOpeningVideo;

  const introRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const durationRef = useRef<number>(FALLBACK_DURATION_SEC);
  const progressRef = useRef<number>(0);
  const isSeekingRef = useRef<boolean>(false);
  const pendingTimeRef = useRef<number | null>(null);
  const lastTargetTimeRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const seekSafetyTimerRef = useRef<number | null>(null);
  const unlockedRef = useRef<boolean>(isCheckerUnlocked);
  const isPlayingRef = useRef<boolean>(false);
  const ignoreNextScrollRef = useRef<boolean>(false);

  const [progress, setProgress] = useState(0);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [activeCaption, setActiveCaption] = useState<ActiveCaption>(null);
  const [isPlayingScene, setIsPlayingScene] = useState(false);

  useEffect(() => {
    unlockedRef.current = isCheckerUnlocked;
  }, [isCheckerUnlocked]);

  useEffect(() => {
    isPlayingRef.current = isPlayingScene;
  }, [isPlayingScene]);

  const scheduleUnlockAfterHold = useCallback(() => {
    if (unlockedRef.current || holdTimerRef.current !== null) {
      return;
    }
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      if (!unlockedRef.current) {
        unlockedRef.current = true;
        onUnlockChecker();
      }
    }, FINAL_HOLD_MS);
  }, [onUnlockChecker]);

  const cancelPendingHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const applySeek = useCallback(
    (rawTargetTime: number) => {
      const video = videoRef.current;
      const duration = durationRef.current;
      if (!video || !Number.isFinite(duration) || duration <= 0) {
        return;
      }

      const maxPlayhead = Math.max(0, duration - 0.04);
      const clamped = Math.min(Math.max(0, rawTargetTime), maxPlayhead);

      setCurrentTimeSec(clamped);
      setActiveCaption(getCaptionForTime(clamped, duration));

      if (
        Math.abs(clamped - video.currentTime) < 0.012 &&
        !isSeekingRef.current &&
        !video.seeking
      ) {
        if (progressRef.current >= REVEAL_PROGRESS_THRESHOLD) {
          scheduleUnlockAfterHold();
        }
        return;
      }

      if (isSeekingRef.current || video.seeking) {
        pendingTimeRef.current = clamped;
        return;
      }

      isSeekingRef.current = true;
      lastTargetTimeRef.current = clamped;
      video.currentTime = clamped;

      if (seekSafetyTimerRef.current !== null) {
        window.clearTimeout(seekSafetyTimerRef.current);
      }
      seekSafetyTimerRef.current = window.setTimeout(() => {
        isSeekingRef.current = false;
        if (pendingTimeRef.current !== null) {
          const queued = pendingTimeRef.current;
          pendingTimeRef.current = null;
          applySeek(queued);
        } else if (progressRef.current >= REVEAL_PROGRESS_THRESHOLD) {
          scheduleUnlockAfterHold();
        }
      }, 400);
    },
    [scheduleUnlockAfterHold]
  );

  const handleSeeked = useCallback(() => {
    if (seekSafetyTimerRef.current !== null) {
      window.clearTimeout(seekSafetyTimerRef.current);
      seekSafetyTimerRef.current = null;
    }
    isSeekingRef.current = false;

    if (pendingTimeRef.current !== null) {
      const nextTime = pendingTimeRef.current;
      pendingTimeRef.current = null;
      if (Math.abs(nextTime - lastTargetTimeRef.current) >= 0.008) {
        applySeek(nextTime);
        return;
      }
    }

    if (progressRef.current >= REVEAL_PROGRESS_THRESHOLD) {
      scheduleUnlockAfterHold();
    }
  }, [applySeek, scheduleUnlockAfterHold]);

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (Number.isFinite(video.duration) && video.duration > 0) {
      durationRef.current = video.duration;
    }
    if (isFallbackStaticMode) {
      const shieldMoment = Math.min(6.8, Math.max(0, durationRef.current - 0.5));
      video.currentTime = shieldMoment;
      setCurrentTimeSec(shieldMoment);
    } else {
      video.currentTime = 0;
      setCurrentTimeSec(0);
    }
  }, [isFallbackStaticMode]);

  const handleTimeUpdateDuringPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isPlayingRef.current) {
      return;
    }
    const duration = durationRef.current;
    const t = video.currentTime;
    const filmProgress = Math.min(1, t / Math.max(0.1, duration - 0.04));
    const overallProgress = filmProgress * SCRUB_END_PROGRESS;

    progressRef.current = overallProgress;
    setProgress(overallProgress);
    setCurrentTimeSec(t);
    setActiveCaption(getCaptionForTime(t, duration));

    if (t >= duration - 0.15) {
      video.pause();
      setIsPlayingScene(false);
      progressRef.current = 1;
      setProgress(1);
      setActiveCaption(null);
      scheduleUnlockAfterHold();
    }
  }, [scheduleUnlockAfterHold]);

  const handleVideoEnded = useCallback(() => {
    setIsPlayingScene(false);
    progressRef.current = 1;
    setProgress(1);
    setActiveCaption(null);
    scheduleUnlockAfterHold();
  }, [scheduleUnlockAfterHold]);

  const togglePlayScene = useCallback(() => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (isPlayingRef.current || !video.paused) {
      video.pause();
      setIsPlayingScene(false);
      return;
    }

    // If already at the very end, restart from frame 0 so Play always works.
    if (video.currentTime >= durationRef.current - 0.25) {
      video.currentTime = 0;
    }
    setIsPlayingScene(true);
    void video.play().catch(() => {
      setIsPlayingScene(false);
    });
  }, []);

  const jumpToTime = useCallback(
    (targetSec: number) => {
      const video = videoRef.current;
      const section = introRef.current;
      const duration = durationRef.current;
      if (!video || !section) {
        return;
      }

      if (!video.paused) {
        video.pause();
      }
      setIsPlayingScene(false);

      const maxPlayhead = Math.max(0.1, duration - 0.04);
      const clampedTime = Math.min(Math.max(0, targetSec), maxPlayhead);
      const targetProgress = Math.min(
        SCRUB_END_PROGRESS,
        (clampedTime / maxPlayhead) * SCRUB_END_PROGRESS
      );

      progressRef.current = targetProgress;
      setProgress(targetProgress);
      applySeek(clampedTime);

      const sectionTopDoc = section.getBoundingClientRect().top + window.scrollY;
      const scrollableDistance = Math.max(
        1,
        section.offsetHeight - window.innerHeight
      );
      ignoreNextScrollRef.current = true;
      window.scrollTo({
        top: Math.round(sectionTopDoc + targetProgress * scrollableDistance),
        behavior: "auto",
      });
    },
    [applySeek]
  );

  const handleProgressTrackClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      const ratio = Math.min(
        1,
        Math.max(0, (event.clientX - rect.left) / rect.width)
      );
      const targetTime =
        Math.min(1, ratio / SCRUB_END_PROGRESS) *
        Math.max(0, durationRef.current - 0.04);
      jumpToTime(targetTime);
    },
    [jumpToTime]
  );

  const handleSkipToChecker = useCallback(() => {
    const video = videoRef.current;
    if (video && !video.paused) {
      video.pause();
    }
    setIsPlayingScene(false);
    cancelPendingHold();
    progressRef.current = 1;
    setProgress(1);
    setActiveCaption(null);
    if (!unlockedRef.current) {
      unlockedRef.current = true;
      onUnlockChecker();
    } else {
      const checkerEl = document.getElementById("checker-section");
      checkerEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [cancelPendingHold, onUnlockChecker]);

  const syncFromScroll = useCallback(() => {
    rafIdRef.current = null;
    if (isFallbackStaticMode) {
      return;
    }
    if (ignoreNextScrollRef.current) {
      ignoreNextScrollRef.current = false;
      return;
    }

    const video = videoRef.current;
    if (isPlayingRef.current && video && !video.paused) {
      video.pause();
      setIsPlayingScene(false);
    }

    const section = introRef.current;
    if (!section) {
      return;
    }

    const rect = section.getBoundingClientRect();
    const stageHeight = window.innerHeight || 1;
    const scrollableDistance = Math.max(1, section.offsetHeight - stageHeight);
    const nextProgress = Math.min(
      1,
      Math.max(0, -rect.top / scrollableDistance)
    );

    progressRef.current = nextProgress;
    setProgress(nextProgress);

    const normalizedFilm = Math.min(1, nextProgress / SCRUB_END_PROGRESS);
    const targetTime = normalizedFilm * Math.max(0, durationRef.current - 0.04);

    if (nextProgress < REVEAL_PROGRESS_THRESHOLD && !unlockedRef.current) {
      cancelPendingHold();
    }

    applySeek(targetTime);

    if (nextProgress >= REVEAL_PROGRESS_THRESHOLD && !isSeekingRef.current) {
      scheduleUnlockAfterHold();
    }
  }, [
    applySeek,
    cancelPendingHold,
    isFallbackStaticMode,
    scheduleUnlockAfterHold,
  ]);

  useEffect(() => {
    if (isFallbackStaticMode) {
      return;
    }

    const requestSync = () => {
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(syncFromScroll);
      }
    };

    window.addEventListener("scroll", requestSync, { passive: true });
    window.addEventListener("resize", requestSync, { passive: true });
    requestSync();

    return () => {
      window.removeEventListener("scroll", requestSync);
      window.removeEventListener("resize", requestSync);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (seekSafetyTimerRef.current !== null) {
        window.clearTimeout(seekSafetyTimerRef.current);
        seekSafetyTimerRef.current = null;
      }
      cancelPendingHold();
    };
  }, [cancelPendingHold, isFallbackStaticMode, syncFromScroll]);

  if (isFallbackStaticMode) {
    return (
      <section className="intro-static-banner" aria-label="PauseKYC opening scene">
        <div className="intro-static-inner">
          <div className="intro-wordmark-bar">
            <span className="intro-wordmark">
              <ShieldCrestIcon className="hud-shield-icon" size={18} />
              PauseKYC
            </span>
          </div>

          <div className="intro-static-frame">
            {hasOpeningVideo && !videoFailed ? (
              <video
                ref={videoRef}
                className="intro-video"
                src="/media/pausekyc-opening.mp4"
                muted
                playsInline
                preload="auto"
                disablePictureInPicture
                onLoadedMetadata={handleLoadedMetadata}
                onError={onVideoError}
                aria-label="Static frame showing the PauseKYC security shield blocking an urgent scam call"
              />
            ) : (
              <svg
                className="intro-static-svg"
                viewBox="0 0 640 360"
                role="img"
                aria-label="Static PauseKYC shield protecting against an urgent fake funds frozen warning"
              >
                <rect width="640" height="360" fill="#0D1117" />
                <rect
                  x="380"
                  y="72"
                  width="200"
                  height="216"
                  rx="16"
                  fill="#1E1820"
                  stroke="#EF4444"
                  strokeWidth="2"
                />
                <text
                  x="480"
                  y="148"
                  textAnchor="middle"
                  fill="#FCA5A5"
                  fontSize="16"
                  fontWeight="700"
                >
                  FUNDS FROZEN
                </text>
                <text
                  x="480"
                  y="186"
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="24"
                  fontWeight="700"
                >
                  00:00:30
                </text>
                <path
                  d="M200 76 L278 106 V178 C278 228 244 266 200 284 C156 266 122 228 122 178 V106 Z"
                  fill="#0369A1"
                  stroke="#38BDF8"
                  strokeWidth="4"
                />
                <path
                  d="M174 180 L194 200 L230 158"
                  fill="none"
                  stroke="#E0F2FE"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </div>
          <p className="intro-static-caption">
            Pause before you reply. Check the message below before acting.
          </p>
        </div>
      </section>
    );
  }

  const showScrollHint = progress < 0.12 && !isCheckerUnlocked && !isPlayingScene;
  const activeChapterId = getActiveChapterId(currentTimeSec, durationRef.current);

  return (
    <section
      ref={introRef}
      className="intro-scroll-track"
      aria-label="Interactive opening story showing how scam pressure builds"
    >
      <div className="intro-sticky-stage">
        <div className="intro-wordmark-bar">
          <span className="intro-wordmark">
            <ShieldCrestIcon className="hud-shield-icon" size={18} />
            PauseKYC
          </span>
          <button
            type="button"
            className="intro-skip-button"
            onClick={handleSkipToChecker}
          >
            <span>Check message</span>
            <SkipForwardIcon size={15} />
          </button>
        </div>

        <div className="intro-stage-media" onClick={togglePlayScene}>
          <video
            ref={videoRef}
            className="intro-video"
            src="/media/pausekyc-opening.mp4"
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            onLoadedMetadata={handleLoadedMetadata}
            onSeeked={handleSeeked}
            onTimeUpdate={handleTimeUpdateDuringPlay}
            onEnded={handleVideoEnded}
            onError={onVideoError}
            aria-label="Scroll-controlled scene showing an urgent fake funds frozen call interrupted by a protective blue shield"
          />
        </div>

        <div className="intro-overlay-bottom">
          <div className="intro-caption-slot" aria-live="polite">
            <p
              className={`intro-caption ${
                activeCaption === "countdown" ? "intro-caption-visible" : ""
              }`}
            >
              A countdown makes you feel you have to act.
            </p>
            <p
              className={`intro-caption ${
                activeCaption === "shield" ? "intro-caption-visible" : ""
              }`}
            >
              Pause before you reply.
            </p>
          </div>

          <div className="intro-controls-footer">
            <div className="intro-hud-controls" role="group" aria-label="Video scene controls">
              <button
                type="button"
                className="hud-play-button"
                onClick={togglePlayScene}
                aria-label={isPlayingScene ? "Pause opening scene" : "Play opening scene"}
              >
                {isPlayingScene ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
                <span>{isPlayingScene ? "Pause" : "Play"}</span>
              </button>

              <div className="hud-chapters">
                {SCENE_CHAPTERS.map((chapter) => {
                  const isActive = activeChapterId === chapter.id;
                  return (
                    <button
                      key={chapter.id}
                      type="button"
                      className={`hud-chapter-btn ${
                        isActive ? `hud-chapter-active hud-chapter-${chapter.id}` : ""
                      }`}
                      aria-pressed={isActive}
                      onClick={() => jumpToTime(chapter.timeSec)}
                    >
                      {chapter.id === "call" ? (
                        <CallWaveIcon size={14} />
                      ) : chapter.id === "countdown" ? (
                        <WarningTriangleIcon size={14} />
                      ) : (
                        <ShieldCrestIcon size={14} />
                      )}
                      <span>{chapter.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <p
              className={`intro-scroll-prompt ${
                showScrollHint ? "intro-scroll-prompt-visible" : ""
              }`}
            >
              Scroll to see how the pressure builds
            </p>

            <div
              className="intro-progress-track"
              role="progressbar"
              aria-label="Opening story progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              onClick={handleProgressTrackClick}
            >
              <div
                className="intro-progress-fill"
                style={{ transform: `scaleX(${progress})` }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
