"use client";

import {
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
  SecureLockIcon,
  ShieldCrestIcon,
  WarningTriangleIcon,
} from "./VideoIcons";

interface PauseKycAppProps {
  hasOpeningVideo: boolean;
}

const CLIENT_FETCH_TIMEOUT_MS = 23000;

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

  const [message, setMessage] = useState("");
  const [checkedMessage, setCheckedMessage] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const checkerSectionRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const latestRequestIdRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);
  const didRevealScrollRef = useRef(false);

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
    setIsCheckerUnlocked((alreadyUnlocked) => {
      if (alreadyUnlocked) {
        return true;
      }
      return true;
    });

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

  async function runCheck(textToAnalyze: string) {
    const validation = validateMessageInput(textToAnalyze);
    if (!validation.ok) {
      setErrorMessage(validation.error);
      setResult(null);
      textareaRef.current?.focus();
      return;
    }

    // Cancel any earlier in-flight request and bump the sequence ID so a
    // slower earlier response can never overwrite a newer check.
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runCheck(message);
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void runCheck(message);
    }
  }

  function handleExampleSelect(exampleMessage: string) {
    activeControllerRef.current?.abort();
    latestRequestIdRef.current += 1;
    setIsChecking(false);
    setMessage(exampleMessage);
    setErrorMessage(null);
    setResult(null);
    textareaRef.current?.focus();
  }

  function handleReset() {
    activeControllerRef.current?.abort();
    latestRequestIdRef.current += 1;
    setIsChecking(false);
    setMessage("");
    setCheckedMessage("");
    setErrorMessage(null);
    setResult(null);
    textareaRef.current?.focus();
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
            <h1 id="main-headline" className="headline">
              A message says your bank account will be blocked?
            </h1>
            <p className="subheadline">Paste it here before you act.</p>

            <form
              className="checker-card"
              onSubmit={handleSubmit}
              noValidate
              aria-busy={isChecking}
            >
              <div className="input-header">
                <label htmlFor="kyc-message-input" className="input-label">
                  Paste the SMS or WhatsApp message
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
                  <strong>Remove personal details before pasting</strong> (such
                  as account numbers, Aadhaar, PAN, phone numbers, or OTPs).
                </p>
                <p>
                  When available, AI-assisted checks send the submitted text to
                  our AI model provider (Gemini) for analysis. PauseKYC does not
                  store, log, or track your messages.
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
                placeholder="Paste the exact text here — do not click any links inside it."
                aria-describedby="kyc-privacy-guidance kyc-input-error"
                aria-invalid={Boolean(errorMessage || isOverLimit)}
              />

              <div
                id="kyc-input-error"
                className="input-error-slot"
                role="alert"
                aria-live="assertive"
              >
                {errorMessage ? (
                  <p className="error-banner">{errorMessage}</p>
                ) : null}
              </div>

              <button
                type="submit"
                className="primary-button"
                disabled={isChecking}
              >
                {isChecking ? "Checking message..." : "Check this message"}
              </button>
            </form>

            <div className="result-live-region" aria-live="polite">
              {isChecking && !result ? (
                <section
                  className="result-card result-loading"
                  aria-label="Checking"
                >
                  <p className="loading-title">
                    Reading the message carefully...
                  </p>
                  <p className="loading-note">
                    Do not tap any link or share an OTP while this finishes.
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
                    Check another message
                  </button>
                </section>
              ) : null}
            </div>

            <section
              className="examples-section"
              aria-labelledby="examples-heading"
            >
              <h2 id="examples-heading" className="examples-heading">
                Practice with an example
              </h2>
              <p className="examples-subtext">
                Tap one to load it into the box above. You can edit the text
                before checking.
              </p>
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
                        <WarningTriangleIcon className="example-icon-high" size={16} />
                      ) : example.id === "routine-reminder" ? (
                        <SecureLockIcon className="example-icon-clear" size={16} />
                      ) : (
                        <CallWaveIcon className="example-icon-caution" size={16} />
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
