"use client";

import { SimulationState, SimulationSpeed, WorkloadConfig } from "../types";

interface Props {
  state: SimulationState;
  speed: SimulationSpeed;
  progressPercent: number;
  virtualTimeMs: number;
  workloadConfig: WorkloadConfig;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onReset: () => void;
  onSpeedChange: (speed: SimulationSpeed) => void;
  canStart: boolean;
}

export default function ArenaControls({
  state,
  speed,
  progressPercent,
  virtualTimeMs,
  workloadConfig,
  onStart,
  onPause,
  onResume,
  onStop,
  onReset,
  onSpeedChange,
  canStart,
}: Props) {
  const isRunning = state === "running";
  const isPaused = state === "paused";
  const isCompleted = state === "completed";

  const formatTime = (ms: number) => {
    const totalSec = Math.floor(ms / 1000);
    const fraction = Math.floor((ms % 1000) / 100);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${fraction}s`;
  };

  const processedCount = Math.min(
    workloadConfig.totalRequests,
    Math.round((progressPercent / 100) * workloadConfig.totalRequests)
  );

  return (
    <div className="arena-controls-bar">
      {/* Left: Status, Clock, Progress */}
      <div className="arena-metrics-cluster">
        {/* Status */}
        <div className="arena-metric-item">
          <div className="arena-metric-label">Status</div>
          <div
            className="arena-metric-val"
            style={{
              color: isRunning
                ? "#c084fc"
                : isPaused
                ? "#fbbf24"
                : isCompleted
                ? "#2dd4bf"
                : "#10b981",
              textTransform: "capitalize",
            }}
          >
            {state === "idle" ? "Idle" : state}
          </div>
        </div>

        {/* Clock */}
        <div className="arena-metric-item">
          <div className="arena-metric-label">Clock</div>
          <div className="arena-metric-val">
            {formatTime(virtualTimeMs)}
          </div>
        </div>

        {/* Progress with bar underneath */}
        <div className="arena-metric-item" style={{ minWidth: "180px" }}>
          <div className="arena-metric-label">Progress</div>
          <div className="arena-metric-val" style={{ fontSize: "0.82rem" }}>
            {processedCount} / {workloadConfig.totalRequests} reqs ({progressPercent.toFixed(0)}%)
          </div>
          {/* Sleek horizontal progress bar */}
          <div className="arena-progress-track">
            <div
              className="arena-progress-fill"
              style={{
                width: `${progressPercent}%`,
                background: isCompleted
                  ? "#2dd4bf"
                  : isRunning
                  ? "linear-gradient(90deg, #10b981 0%, #38bdf8 100%)"
                  : "#64748b",
              }}
            />
          </div>
        </div>
      </div>

      {/* Right: Speed Controls & Start Run Button */}
      <div className="arena-actions-cluster">
        {/* Speed Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "12px", color: "#8897ab", fontWeight: 500 }}>
            Speed Controls
          </span>
          <div className="arena-speed-group">
            {([0.5, 1, 2, 4] as SimulationSpeed[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onSpeedChange(s)}
                className={`arena-speed-btn ${speed === s ? "active" : ""}`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>

        {/* Start / Action Button */}
        <div>
          {state === "idle" && (
            <button
              type="button"
              onClick={onStart}
              disabled={!canStart}
              className="arena-btn-start"
            >
              Start Run
            </button>
          )}

          {isRunning && (
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                onClick={onPause}
                style={{ padding: "8px 16px", borderRadius: "8px", backgroundColor: "rgba(245, 158, 11, 0.2)", color: "#fcd34d", border: "1px solid rgba(245, 158, 11, 0.4)", fontWeight: 700, cursor: "pointer", fontFamily: "monospace", fontSize: "12px" }}
              >
                Pause
              </button>
              <button
                type="button"
                onClick={onStop}
                style={{ padding: "8px 14px", borderRadius: "8px", backgroundColor: "#162133", color: "#f87171", border: "1px solid rgba(239, 68, 68, 0.3)", fontWeight: 700, cursor: "pointer", fontFamily: "monospace", fontSize: "12px" }}
              >
                Stop
              </button>
            </div>
          )}

          {isPaused && (
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                onClick={onResume}
                className="arena-btn-start"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={onReset}
                style={{ padding: "8px 14px", borderRadius: "8px", backgroundColor: "#162133", color: "#cbd5e1", border: "1px solid #263752", fontWeight: 700, cursor: "pointer", fontFamily: "monospace", fontSize: "12px" }}
              >
                Reset
              </button>
            </div>
          )}

          {(isCompleted || state === "stopped") && (
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                onClick={onStart}
                className="arena-btn-start"
              >
                Run Again
              </button>
              <button
                type="button"
                onClick={onReset}
                style={{ padding: "8px 14px", borderRadius: "8px", backgroundColor: "#162133", color: "#cbd5e1", border: "1px solid #263752", fontWeight: 700, cursor: "pointer", fontFamily: "monospace", fontSize: "12px" }}
              >
                Reset
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
