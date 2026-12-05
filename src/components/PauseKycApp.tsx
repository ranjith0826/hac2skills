"use client";

import {
  ChangeEvent,
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { analyzeWithRules } from "@/lib/rule-engine";
import {
  AnalysisResult,
  MAX_MESSAGE_LENGTH,
  PRACTICE_EXAMPLES,
  RiskBand,
} from "@/lib/types";
import { validateMessageInput } from "@/lib/validation";
import { AnalyticsCharts } from "./AnalyticsCharts";
import { ScrollIntro } from "./ScrollIntro";
import {
  CallWaveIcon,
  MicIcon,
  SecureLockIcon,
  ShieldCrestIcon,
  UploadIcon,
  WarningTriangleIcon,
} from "./VideoIcons";

interface PauseKycAppProps {
  hasOpeningVideo: boolean;
}

type InputTab = "text" | "media";

const CLIENT_FETCH_TIMEOUT_MS = 23000;
const CLIENT_MEDIA_TIMEOUT_MS = 45000;
const MAX_RECORDING_SECONDS = 30;
const MAX_MEDIA_BYTES = 12 * 1024 * 1024;

function getRiskModifierClass(riskBand: RiskBand): string {
  switch (riskBand) {
    case "High risk":
      return "risk-high";
    case "Use caution":
      return "risk-caution";
    case "No clear warning signs":
      return "risk-clear";
  }
}

export function PauseKycApp({ hasOpeningVideo }: PauseKycAppProps) {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [isCheckerUnlocked, setIsCheckerUnlocked] = useState(!hasOpeningVideo);

  const [activeTab, setActiveTab] = useState<InputTab>("text");
  const [message, setMessage] = useState("");
  const [checkedMessage, setCheckedMessage] = useState("");

  const [selectedMediaFile, setSelectedMediaFile] = useState<File | null>(null);
  const [useDemoMediaClip, setUseDemoMediaClip] = useState(false);
  const [mediaLabel, setMediaLabel] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);

  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const checkerSectionRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const latestRequestIdRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);
  const didRevealScrollRef = useRef(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);

  const stopRecordingTracks = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
  }, []);

  useEffect(() => {
    return () => {
      stopRecordingTracks();
    };
  }, [stopRecordingTracks]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mediaQuery.matches) {
      setPrefersReducedMotion(true);
      setIsCheckerUnlocked(true);
    }

    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
      if (event.matches) {
        setIsCheckerUnlocked(true);
      }
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  const handleVideoError = useCallback(() => {
    setVideoFailed(true);
    setIsCheckerUnlocked(true);
  }, []);

  const handleUnlockChecker = useCallback(() => {
    setIsCheckerUnlocked(true);

    if (!didRevealScrollRef.current) {
      didRevealScrollRef.current = true;
      window.requestAnimationFrame(() => {
        const el = checkerSectionRef.current;
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }
  }, []);

  const trimmedLength = message.trim().length;
  const isOverLimit = trimmedLength > MAX_MESSAGE_LENGTH;

  async function runTextCheck(textToAnalyze: string) {
    const validation = validateMessageInput(textToAnalyze);
    if (!validation.ok) {
      setErrorMessage(validation.error);
      setResult(null);
      textareaRef.current?.focus();
      return;
    }

    activeControllerRef.current?.abort();
    const requestId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = requestId;

    const controller = new AbortController();
    activeControllerRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CLIENT_FETCH_TIMEOUT_MS);

    setErrorMessage(null);
    setCheckedMessage(validation.message);
    setIsChecking(true);

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: validation.message }),
        signal: controller.signal,
      });

      if (requestId !== latestRequestIdRef.current) {
        return;
      }

      if (!response.ok) {
        let serverError = "We could not check that message. Please try again.";
        try {
          const payload = (await response.json()) as { error?: string };
          if (typeof payload.error === "string" && payload.error.trim()) {
            serverError = payload.error;
          }
        } catch {
          // Ignore invalid JSON error body and use calm default text.
        }

        if (response.status >= 500) {
          setResult(analyzeWithRules(validation.message, "Basic rule check"));
          setErrorMessage(null);
        } else {
          setErrorMessage(serverError);
          setResult(null);
        }
        return;
      }

      const data = (await response.json()) as AnalysisResult;
      if (requestId !== latestRequestIdRef.current) {
        return;
      }

      setResult(data);
    } catch (error) {
      if (requestId !== latestRequestIdRef.current) {
        return;
      }

      const isAbort = error instanceof Error && error.name === "AbortError";
      if (isAbort && !timedOut) {
        return;
      }

      const offline =
        typeof navigator !== "undefined" && navigator.onLine === false;

      if (offline || !timedOut) {
        setResult(analyzeWithRules(validation.message, "Basic offline check"));
      } else {
        setResult(analyzeWithRules(validation.message, "Basic rule check"));
      }
      setErrorMessage(null);
    } finally {
      window.clearTimeout(timeoutId);
      if (requestId === latestRequestIdRef.current) {
        setIsChecking(false);
        activeControllerRef.current = null;
      }
    }
  }

  async function runMediaCheck() {
    if (!useDemoMediaClip && !selectedMediaFile) {
      setErrorMessage(
        "Upload a call audio/video clip, record speakerphone audio, or load the sample call video first."
      );
      setResult(null);
      return;
    }

    activeControllerRef.current?.abort();
    const requestId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = requestId;

    const controller = new AbortController();
    activeControllerRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CLIENT_MEDIA_TIMEOUT_MS);

    setErrorMessage(null);
    setCheckedMessage(mediaLabel ?? "Call / video clip");
    setIsChecking(true);

    try {
      const formData = new FormData();
      if (useDemoMediaClip) {
        formData.append("useDemoClip", "true");
      } else if (selectedMediaFile) {
        formData.append("file", selectedMediaFile);
      }

      const response = await fetch("/api/analyze-media", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      if (requestId !== latestRequestIdRef.current) {
        return;
      }

      if (!response.ok) {
        let serverError =
          "Could not inspect this audio/video clip. Switch to the Text / Call quote tab to type what the caller said.";
        try {
          const payload = (await response.json()) as { error?: string };
          if (typeof payload.error === "string" && payload.error.trim()) {
            serverError = payload.error;
          }
        } catch {
          // Use calm fallback error message.
        }
        setErrorMessage(serverError);
        setResult(null);
        return;
      }

      const data = (await response.json()) as AnalysisResult;
      if (requestId !== latestRequestIdRef.current) {
        return;
      }

      setResult(data);
    } catch (error) {
      if (requestId !== latestRequestIdRef.current) {
        return;
      }

      const isAbort = error instanceof Error && error.name === "AbortError";
      if (isAbort && !timedOut) {
        return;
      }

      setErrorMessage(
        timedOut
          ? "That media check timed out. Try a shorter clip or type what the caller said in the Text / Call quote tab."
          : "You appear offline or unreachable. Switch to the Text / Call quote tab to type what the caller said for a Basic offline check."
      );
      setResult(null);
    } finally {
      window.clearTimeout(timeoutId);
      if (requestId === latestRequestIdRef.current) {
        setIsChecking(false);
        activeControllerRef.current = null;
      }
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeTab === "media") {
      void runMediaCheck();
      return;
    }
    void runTextCheck(message);
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void runTextCheck(message);
    }
  }

  function handleMediaFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setErrorMessage(null);
    setResult(null);
    if (!file) {
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setErrorMessage(
        "That clip is larger than 12 MB. Choose a shorter recording (under 30 seconds)."
      );
      return;
    }
    setUseDemoMediaClip(false);
    setSelectedMediaFile(file);
    setMediaLabel(
      `${file.name} (${Math.max(0.1, file.size / (1024 * 1024)).toFixed(1)} MB)`
    );
  }

  async function handleToggleRecording() {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setErrorMessage(
        "Microphone recording is not supported in this browser. Upload an audio/video file or type what the caller said in the Text tab."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeCandidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg",
      ];
      const chosenMime = mimeCandidates.find((m) =>
        MediaRecorder.isTypeSupported(m)
      );

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      const chunks: Blob[] = [];
      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) {
          chunks.push(evt.data);
        }
      };

      recorder.onstop = () => {
        const finalType = recorder.mimeType || chosenMime || "audio/webm";
        const blob = new Blob(chunks, { type: finalType });
        const ext = finalType.includes("mp4")
          ? "m4a"
          : finalType.includes("ogg")
          ? "ogg"
          : "webm";
        const recordedFile = new File([blob], `speakerphone-call.${ext}`, {
          type: finalType,
        });
        stopRecordingTracks();
        setUseDemoMediaClip(false);
        setSelectedMediaFile(recordedFile);
        setMediaLabel(
          `Speakerphone recording (${Math.max(1, recordingSec)}s)`
        );
        setErrorMessage(null);
        setResult(null);
      };

      mediaRecorderRef.current = recorder;
      setRecordingSec(0);
      setIsRecording(true);
      setErrorMessage(null);
      setResult(null);
      recorder.start();

      let elapsed = 0;
      recordingTimerRef.current = window.setInterval(() => {
        elapsed += 1;
        setRecordingSec(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS) {
          recorder.stop();
        }
      }, 1000);
    } catch {
      stopRecordingTracks();
      setErrorMessage(
        "Microphone permission was blocked. Upload a call recording or type what the caller said in the Text tab."
      );
    }
  }

  function handleLoadDemoClip() {
    stopRecordingTracks();
    setSelectedMediaFile(null);
    setUseDemoMediaClip(true);
    setMediaLabel("Sample scam call video (Federal Dept call · 10s MP4)");
    setErrorMessage(null);
    setResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleTabSwitch(tab: InputTab) {
    if (tab === activeTab) {
      return;
    }
    stopRecordingTracks();
    activeControllerRef.current?.abort();
    latestRequestIdRef.current += 1;
    setIsChecking(false);
    setErrorMessage(null);
    setActiveTab(tab);
  }

  function handleExampleSelect(exampleMessage: string) {
    stopRecordingTracks();
    activeControllerRef.current?.abort();
    latestRequestIdRef.current += 1;
    setIsChecking(false);
    setActiveTab("text");
    setMessage(exampleMessage);
    setErrorMessage(null);
    setResult(null);
    textareaRef.current?.focus();
  }

  function handleReset() {
    stopRecordingTracks();
    activeControllerRef.current?.abort();
    latestRequestIdRef.current += 1;
    setIsChecking(false);
    setMessage("");
    setCheckedMessage("");
    setSelectedMediaFile(null);
    setUseDemoMediaClip(false);
    setMediaLabel(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setErrorMessage(null);
    setResult(null);
    if (activeTab === "text") {
      textareaRef.current?.focus();
    }
  }

  return (
    <div className="experience-root">
      <ScrollIntro
        hasOpeningVideo={hasOpeningVideo}
        isCheckerUnlocked={isCheckerUnlocked}
        prefersReducedMotion={prefersReducedMotion}
        videoFailed={videoFailed}
        onVideoError={handleVideoError}
        onUnlockChecker={handleUnlockChecker}
      />

      <main
        id="checker-section"
        ref={checkerSectionRef}
        className={`checker-reveal-shell ${
          isCheckerUnlocked ? "checker-unlocked" : "checker-locked"
        }`}
        hidden={!isCheckerUnlocked}
        aria-hidden={!isCheckerUnlocked}
        inert={!isCheckerUnlocked ? true : undefined}
      >
        <div className="shield-accent-bar" aria-hidden="true" />

        <div className="page-shell">
          <section className="checker-column" aria-labelledby="main-headline">
            <div className="section-eyebrow-row">
              <span className="section-eyebrow">
                <ShieldCrestIcon size={14} />
                <span>PauseKYC Verification Shield</span>
              </span>
            </div>

            <h1 id="main-headline" className="headline">
              A message says your bank account will be blocked?
            </h1>
            <p className="subheadline">
              Paste it here before you act — or check a suspicious call or
              video call recording.
            </p>

            <form
              className="checker-card"
              onSubmit={handleSubmit}
              noValidate
              aria-busy={isChecking}
            >
              <div
                className="mode-tabs"
                role="tablist"
                aria-label="Choose what you want to check"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "text"}
                  className={`mode-tab ${
                    activeTab === "text" ? "mode-tab-active" : ""
                  }`}
                  onClick={() => handleTabSwitch("text")}
                >
                  <ShieldCrestIcon size={16} />
                  <span>Text / Call quote</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "media"}
                  className={`mode-tab ${
                    activeTab === "media" ? "mode-tab-active" : ""
                  }`}
                  onClick={() => handleTabSwitch("media")}
                >
                  <CallWaveIcon size={16} />
                  <span>Call audio / Video clip</span>
                </button>
              </div>

              {activeTab === "text" ? (
                <>
                  <div className="input-header">
                    <label htmlFor="kyc-message-input" className="input-label">
                      Paste the SMS, WhatsApp message, or what the caller said
                    </label>
                    <span
                      className={`char-counter ${
                        isOverLimit ? "char-counter-over" : ""
                      }`}
                      aria-live="polite"
                    >
                      {trimmedLength} / {MAX_MESSAGE_LENGTH}
                    </span>
                  </div>

                  <div className="input-guidance" id="kyc-privacy-guidance">
                    <p>
                      <strong>Remove personal details before pasting</strong>{" "}
                      (such as account numbers, Aadhaar, PAN, phone numbers, or
                      OTPs).
                    </p>
                    <p>
                      When available, AI-assisted checks send the submitted text
                      to our AI model provider (Gemini) for analysis. PauseKYC
                      does not store, log, or track your messages.
                    </p>
                  </div>

                  <textarea
                    ref={textareaRef}
                    id="kyc-message-input"
                    name="message"
                    className="message-textarea"
                    rows={5}
                    value={message}
                    onChange={(event) => {
                      setMessage(event.target.value);
                      if (errorMessage) {
                        setErrorMessage(null);
                      }
                    }}
                    onKeyDown={handleTextareaKeyDown}
                    placeholder="Paste the exact text here — or type what a phone/video caller told you (e.g. 'Stay on camera, transfer to safe account')."
                    aria-describedby="kyc-privacy-guidance kyc-input-error"
                    aria-invalid={Boolean(errorMessage || isOverLimit)}
                  />
                </>
              ) : (
                <div className="media-panel">
                  <div className="input-guidance">
                    <p>
                      <strong>Check a call recording or video call clip</strong>{" "}
                      (MP3, WAV, M4A, OGG, WEBM, or MP4 up to 12 MB).
                    </p>
                    <p>
                      Because phone browsers cannot tap live GSM or WhatsApp
                      calls directly, put the call on speakerphone to record a
                      short clip, upload a recording, or type what they said in
                      the Text tab. Audio/video checks are sent to Gemini and
                      never stored.
                    </p>
                  </div>

                  <div className="media-actions-grid">
                    <label className="media-upload-box">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="audio/*,video/*"
                        className="sr-only-input"
                        onChange={handleMediaFileChange}
                      />
                      <UploadIcon size={18} />
                      <span>Upload audio / video clip</span>
                    </label>

                    <button
                      type="button"
                      className={`media-record-btn ${
                        isRecording ? "media-record-btn-live" : ""
                      }`}
                      onClick={() => void handleToggleRecording()}
                    >
                      <MicIcon size={18} />
                      <span>
                        {isRecording
                          ? `Stop recording (${recordingSec}s / ${MAX_RECORDING_SECONDS}s)`
                          : "Record speakerphone"}
                      </span>
                    </button>

                    {hasOpeningVideo ? (
                      <button
                        type="button"
                        className="media-demo-btn"
                        onClick={handleLoadDemoClip}
                      >
                        <CallWaveIcon size={18} />
                        <span>Load sample scam call video</span>
                      </button>
                    ) : null}
                  </div>

                  <p className="media-selection-status" aria-live="polite">
                    {mediaLabel
                      ? `Ready to check: ${mediaLabel}`
                      : "No recording selected yet."}
                  </p>
                </div>
              )}

              <div
                id="kyc-input-error"
                className="input-error-slot"
                role="alert"
                aria-live="assertive"
              >
                {errorMessage ? (
                  <div className="error-banner">
                    <p className="error-banner-text">{errorMessage}</p>
                    {activeTab === "media" ? (
                      <button
                        type="button"
                        className="error-switch-btn"
                        onClick={() => handleTabSwitch("text")}
                      >
                        Switch to Text / Call quote tab
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <button
                type="submit"
                className="primary-button"
                disabled={isChecking || isRecording}
              >
                {isChecking
                  ? activeTab === "media"
                    ? "Listening & analyzing clip..."
                    : "Checking message..."
                  : activeTab === "media"
                  ? "Check this call / video"
                  : "Check this message"}
              </button>
            </form>

            <div className="result-live-region" aria-live="polite">
              {isChecking && !result ? (
                <section
                  className="result-card result-loading"
                  aria-label="Checking"
                >
                  <p className="loading-title">
                    {activeTab === "media"
                      ? "Listening to the call or video clip..."
                      : "Reading the message carefully..."}
                  </p>
                  <p className="loading-note">
                    Do not tap any link, share an OTP, or transfer money while
                    this finishes.
                  </p>
                </section>
              ) : null}

              {result ? (
                <section
                  className={`result-card ${getRiskModifierClass(
                    result.risk_band
                  )}`}
                  aria-labelledby="result-risk-heading"
                >
                  <div className="result-top-row">
                    <span className="risk-badge" id="result-risk-heading">
                      {result.risk_band === "High risk" ? (
                        <WarningTriangleIcon size={16} />
                      ) : result.risk_band === "Use caution" ? (
                        <CallWaveIcon size={16} />
                      ) : (
                        <SecureLockIcon size={16} />
                      )}
                      <span>{result.risk_band}</span>
                    </span>
                    <span className="mode-pill">
                      <ShieldCrestIcon size={14} />
                      <span>{result.analysisPath}</span>
                    </span>
                  </div>

                  <div className="action-box">
                    <p className="field-kicker">
                      Do this in the next 10 seconds
                    </p>
                    <p className="action-text">{result.immediate_action}</p>
                  </div>

                  <dl className="result-details">
                    <div className="detail-row">
                      <dt>Risk level</dt>
                      <dd>{result.risk_band}</dd>
                    </div>
                    <div className="detail-row">
                      <dt>What triggered this check</dt>
                      <dd>
                        {result.evidence.length > 0 ? (
                          <ul className="evidence-list">
                            {result.evidence.map((item, idx) => (
                              <li
                                key={`${idx}-${item.quote}`}
                                className="evidence-item"
                              >
                                <span className="untrusted-phrase">
                                  {item.quote}
                                </span>
                                <p className="evidence-explanation">
                                  {item.explanation}
                                </p>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span>
                            No specific risky phrase highlighted — review the
                            limitation note below.
                          </span>
                        )}
                      </dd>
                    </div>
                    <div className="detail-row">
                      <dt>What this check cannot prove</dt>
                      <dd>{result.limitation}</dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleReset}
                  >
                    Check another message or call
                  </button>
                </section>
              ) : null}
            </div>

            <section
              className="examples-section section-surface"
              aria-labelledby="examples-heading"
            >
              <div className="section-heading-group">
                <span className="section-eyebrow">Practice Examples</span>
                <h2 id="examples-heading" className="examples-heading">
                  Try a realistic message or call script
                </h2>
                <p className="examples-subtext">
                  Tap one to load it into the box above. You can edit the text
                  before checking.
                </p>
              </div>
              <div className="examples-grid">
                {PRACTICE_EXAMPLES.map((example) => (
                  <button
                    key={example.id}
                    type="button"
                    className="example-button"
                    onClick={() => handleExampleSelect(example.message)}
                  >
                    <span className="example-title">
                      {example.id === "threat-otp" ? (
                        <WarningTriangleIcon
                          className="example-icon-high"
                          size={16}
                        />
                      ) : example.id === "routine-reminder" ? (
                        <SecureLockIcon
                          className="example-icon-clear"
                          size={16}
                        />
                      ) : (
                        <CallWaveIcon
                          className="example-icon-caution"
                          size={16}
                        />
                      )}
                      <span>{example.label}</span>
                    </span>
                    <span className="example-desc">{example.description}</span>
                  </button>
                ))}
              </div>
            </section>

            <AnalyticsCharts checkedMessage={checkedMessage} result={result} />
          </section>
        </div>
      </main>
    </div>
  );
}
