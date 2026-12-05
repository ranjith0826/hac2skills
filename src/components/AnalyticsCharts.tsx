"use client";

import { useState } from "react";
import {
  computeLiveMessageSignals,
  getBenchmarkCategoryCoverage,
  MEASURED_BENCHMARK,
} from "@/lib/eval-metrics";
import { RISK_BANDS, type AnalysisResult } from "@/lib/types";

interface AnalyticsChartsProps {
  checkedMessage: string;
  result: AnalysisResult | null;
}

const BAND_SHORT_LABELS = ["High risk", "Use caution", "No clear signs"] as const;

export function AnalyticsCharts({
  checkedMessage,
  result,
}: AnalyticsChartsProps) {
  const [matrixMode, setMatrixMode] = useState<"rule" | "live">("live");

  const coverage = getBenchmarkCategoryCoverage();
  const maxCoverageCount = Math.max(...coverage.map((c) => c.count), 1);
  const liveSignals = computeLiveMessageSignals(checkedMessage, result);
  const matrixData =
    matrixMode === "rule"
      ? MEASURED_BENCHMARK.ruleConfusionMatrix
      : MEASURED_BENCHMARK.liveConfusionMatrix;

  return (
    <section
      className="charts-section"
      aria-labelledby="charts-section-heading"
    >
      <div className="charts-header">
        <span className="section-eyebrow">Transparency &amp; Test Metrics</span>
        <h2 id="charts-section-heading" className="charts-heading">
          Check breakdown &amp; test graphs
        </h2>
        <p className="charts-subtitle">
          Visual breakdown of the checked message alongside measured results from
          our {MEASURED_BENCHMARK.totalCases}-case synthetic test suite (
          {MEASURED_BENCHMARK.devCases} dev + {MEASURED_BENCHMARK.holdoutCases}{" "}
          unseen holdout — not real-world scam prevalence).
        </p>
      </div>

      <div className="charts-grid">
        {/* 1. Live Checked-Message Signal Bar Graph */}
        <article className="chart-card" aria-labelledby="chart-live-signals">
          <div className="chart-card-top">
            <h3 id="chart-live-signals" className="chart-title">
              Signals in your checked message
            </h3>
            <span className="chart-badge">
              {result ? result.risk_band : "Waiting for check"}
            </span>
          </div>
          <p className="chart-desc">
            Shows which scam-hook or safety categories appeared in the current
            message (no confidence percentages are invented).
          </p>

          <div className="signal-bars" role="list">
            {liveSignals.map((signal) => (
              <div key={signal.id} className="signal-row" role="listitem">
                <div className="signal-meta">
                  <span className="signal-label">{signal.label}</span>
                  <span className="signal-status">{signal.detail}</span>
                </div>
                <div className="signal-track" aria-hidden="true">
                  <div
                    className={`signal-fill signal-fill-${signal.tone} ${
                      signal.count > 0 ? "signal-fill-active" : ""
                    }`}
                    style={{ width: signal.count > 0 ? "100%" : "0%" }}
                  />
                </div>
              </div>
            ))}
          </div>
        </article>

        {/* 2. Grouped Vertical SVG Bar Chart: Live AI Pipeline vs Basic Rule Check */}
        <article className="chart-card" aria-labelledby="chart-band-accuracy">
          <div className="chart-card-top">
            <h3 id="chart-band-accuracy" className="chart-title">
              Correct verdicts by risk band
            </h3>
            <span className="chart-badge">
              {MEASURED_BENCHMARK.totalCases} synthetic cases
            </span>
          </div>
          <p className="chart-desc">
            Compares our offline rule fallback ({MEASURED_BENCHMARK.ruleMatched}/
            {MEASURED_BENCHMARK.totalCases}) and live AI pipeline (
            {MEASURED_BENCHMARK.livePipelineMatched}/
            {MEASURED_BENCHMARK.totalCases}: {MEASURED_BENCHMARK.liveDirectAiCount}{" "}
            AI + {MEASURED_BENCHMARK.liveFallbackCount} fallback).
          </p>

          <div className="chart-legend" aria-hidden="true">
            <span className="legend-item">
              <span className="legend-swatch swatch-teal" />
              Live AI pipeline
            </span>
            <span className="legend-item">
              <span className="legend-swatch swatch-navy" />
              Basic rule check
            </span>
          </div>

          <svg
            className="bar-svg"
            viewBox="0 0 420 220"
            role="img"
            aria-label="Grouped bar chart comparing Live AI pipeline and Basic rule check accuracy out of 12 cases per risk band"
          >
            {/* Horizontal grid lines (0, 4, 8, 12) */}
            {[0, 4, 8, 12].map((tick) => {
              const y = 176 - (tick / 12) * 136;
              return (
                <g key={tick}>
                  <line
                    x1="36"
                    y1={y}
                    x2="404"
                    y2={y}
                    stroke="#E2DDD2"
                    strokeWidth="1"
                  />
                  <text
                    x="28"
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="#475569"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {MEASURED_BENCHMARK.bandStats.map((stat, idx) => {
              const groupX = 72 + idx * 116;
              const aiHeight = (stat.livePipelineCorrect / stat.total) * 136;
              const ruleHeight = (stat.ruleCorrect / stat.total) * 136;
              const aiY = 176 - aiHeight;
              const ruleY = 176 - ruleHeight;

              return (
                <g key={stat.band}>
                  <rect
                    x={groupX}
                    y={aiY}
                    width="34"
                    height={aiHeight}
                    rx="5"
                    fill="#0284C7"
                  />
                  <text
                    x={groupX + 17}
                    y={aiY - 6}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill="#0B1324"
                  >
                    {stat.livePipelineCorrect}/{stat.total}
                  </text>

                  <rect
                    x={groupX + 42}
                    y={ruleY}
                    width="34"
                    height={ruleHeight}
                    rx="5"
                    fill="#0B1324"
                  />
                  <text
                    x={groupX + 59}
                    y={ruleY - 6}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill="#0B1324"
                  >
                    {stat.ruleCorrect}/{stat.total}
                  </text>

                  <text
                    x={groupX + 38}
                    y="198"
                    textAnchor="middle"
                    fontSize="11.5"
                    fontWeight="700"
                    fill="#0B1324"
                  >
                    {BAND_SHORT_LABELS[idx]}
                  </text>
                </g>
              );
            })}
          </svg>
        </article>

        {/* 3. Horizontal Bar Chart: Benchmark Tactic Coverage */}
        <article className="chart-card" aria-labelledby="chart-tactic-coverage">
          <div className="chart-card-top">
            <h3 id="chart-tactic-coverage" className="chart-title">
              Test cases by message tactic
            </h3>
            <span className="chart-badge">Balanced 12 / 12 / 12</span>
          </div>
          <p className="chart-desc">
            Counts computed directly from the 36-case synthetic evaluation set
            (minimal pairs, spelling variants, advisories, and injections).
          </p>

          <svg
            className="bar-svg"
            viewBox="0 0 420 228"
            role="img"
            aria-label="Horizontal bar chart of the 36 synthetic test cases broken down by scam tactic and safe advisory categories"
          >
            {coverage.map((item, idx) => {
              const rowY = 14 + idx * 35;
              const barWidth = (item.count / maxCoverageCount) * 170;
              const fill =
                item.tone === "high"
                  ? "#DC2626"
                  : item.tone === "caution"
                  ? "#D97706"
                  : "#0D9488";

              return (
                <g key={item.label}>
                  <text
                    x="4"
                    y={rowY + 14}
                    fontSize="11.5"
                    fontWeight="600"
                    fill="#0B1324"
                  >
                    {item.label}
                  </text>
                  <rect
                    x="208"
                    y={rowY + 2}
                    width="170"
                    height="16"
                    rx="8"
                    fill="#E2E8F0"
                  />
                  <rect
                    x="208"
                    y={rowY + 2}
                    width={barWidth}
                    height="16"
                    rx="8"
                    fill={fill}
                  />
                  <text
                    x="386"
                    y={rowY + 14}
                    fontSize="12"
                    fontWeight="700"
                    fill="#0B1324"
                  >
                    {item.count}
                  </text>
                </g>
              );
            })}
          </svg>
        </article>

        {/* 4. Interactive 3x3 Confusion Matrix Graph */}
        <article className="chart-card" aria-labelledby="chart-confusion-matrix">
          <div className="chart-card-top">
            <h3 id="chart-confusion-matrix" className="chart-title">
              Confusion matrix graph
            </h3>
            <div className="matrix-toggle" role="group" aria-label="Select evaluation path">
              <button
                type="button"
                className={`toggle-chip ${
                  matrixMode === "live" ? "toggle-chip-active" : ""
                }`}
                aria-pressed={matrixMode === "live"}
                onClick={() => setMatrixMode("live")}
              >
                Live AI (36/36)
              </button>
              <button
                type="button"
                className={`toggle-chip ${
                  matrixMode === "rule" ? "toggle-chip-active" : ""
                }`}
                aria-pressed={matrixMode === "rule"}
                onClick={() => setMatrixMode("rule")}
              >
                Rules (35/36)
              </button>
            </div>
          </div>

          <p className="chart-desc">
            {matrixMode === "live"
              ? "Combined live Gemini + validated rule fallback across all 36 cases (0 missed High risk, 0 benign false alarms)."
              : "Offline rule-only path: 24/24 dev, 11/12 unseen holdout (0 missed High risk; 1 vague deadline phrasing missed)."}
          </p>

          <div className="matrix-table-wrap">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th scope="col">Expected \ Predicted</th>
                  <th scope="col">High risk</th>
                  <th scope="col">Use caution</th>
                  <th scope="col">No clear</th>
                </tr>
              </thead>
              <tbody>
                {RISK_BANDS.map((expectedBand, rowIdx) => (
                  <tr key={expectedBand}>
                    <th scope="row">{BAND_SHORT_LABELS[rowIdx]}</th>
                    {matrixData[rowIdx].map((count, colIdx) => {
                      const isDiagonal = rowIdx === colIdx;
                      const fillPct = Math.round((count / 12) * 100);
                      return (
                        <td
                          key={`${rowIdx}-${colIdx}`}
                          className={`matrix-cell ${
                            isDiagonal
                              ? "matrix-cell-hit"
                              : count > 0
                              ? "matrix-cell-miss"
                              : ""
                          }`}
                        >
                          <span className="matrix-value">{count}</span>
                          <span
                            className="matrix-bar"
                            aria-hidden="true"
                            style={{ width: `${fillPct}%` }}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </div>
    </section>
  );
}
