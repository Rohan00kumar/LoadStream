"use client";

import { AlgorithmType, VirtualServer, ServerLiveMetrics, RequestResult } from "../types";
import { ALGORITHM_METADATA } from "./AlgorithmSelector";

interface Props {
  selectedAlgorithms: AlgorithmType[];
  servers: VirtualServer[];
  laneMetrics: Record<AlgorithmType, Record<string, ServerLiveMetrics>>;
  laneResults: Record<AlgorithmType, RequestResult[]>;
  onToggleServerFail: (serverId: string) => void;
  isSimulating: boolean;
  onViewStrategy?: (algo: AlgorithmType) => void;
}

export default function VisualArenaLanes({
  selectedAlgorithms,
  servers,
  laneMetrics,
  laneResults,
  onToggleServerFail,
  isSimulating,
  onViewStrategy,
}: Props) {
  if (selectedAlgorithms.length === 0) {
    return (
      <div style={{ padding: "48px 24px", textAlign: "center", backgroundColor: "#0e1625", border: "1px dashed #1f2c42", borderRadius: "12px", fontFamily: "monospace", fontSize: "13px", color: "#8897ab" }}>
        <div style={{ width: "48px", height: "48px", margin: "0 auto 12px auto", borderRadius: "50%", backgroundColor: "#141d2c", border: "1px solid #23344d", display: "flex", alignItems: "center", justifyContent: "center", color: "#8897ab" }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
          </svg>
        </div>
        <div style={{ fontWeight: 600, color: "#ffffff", marginBottom: "6px" }}>No Algorithms Selected</div>
        <p style={{ maxWidth: "380px", margin: "0 auto", color: "#94a3b8", fontSize: "12px" }}>
          Select one or more load balancing algorithms in the left sidebar to initialize the side-by-side comparison view.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* Section Header */}
      <div className="arena-comparison-header">
        <span style={{ color: "#cbd5e1" }}>
          Comparison View for Selected Algorithms SIDE-BY-SIDE
        </span>
        <span style={{ fontFamily: "monospace", fontSize: "11px", color: "#8897ab" }}>
          {selectedAlgorithms.length} Algorithms Active | {servers.length} Nodes Per Cluster
        </span>
      </div>

      {/* Responsive Side-by-Side Grid */}
      <div className="arena-lanes-grid">
        {selectedAlgorithms.map((algoKey) => {
          const meta = ALGORITHM_METADATA[algoKey] || {
            name: algoKey,
            shortName: algoKey.toUpperCase(),
            color: "#64748b",
          };
          const metrics = laneMetrics[algoKey] || {};
          const results = laneResults[algoKey] || [];
          const successCount = results.filter((r) => r.status === "success").length;
          const dropCount = results.filter((r) => r.status !== "success").length;
          const totalRouted = results.length;

          return (
            <div
              key={algoKey}
              className="arena-lane-card"
            >
              {/* Header: Title & View Strategy */}
              <div className="arena-lane-header">
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span
                    style={{
                      width: "10px",
                      height: "10px",
                      borderRadius: "50%",
                      backgroundColor: meta.color,
                      display: "inline-block",
                    }}
                  />
                  <h3 className="arena-lane-title">
                    {meta.name}
                  </h3>
                </div>
                {onViewStrategy && (
                  <button
                    type="button"
                    onClick={() => onViewStrategy(algoKey)}
                    className="arena-lane-strategy-link"
                    style={{ background: "transparent", border: "none" }}
                  >
                    View Strategy
                  </button>
                )}
              </div>

              {/* Stats Bar: Routed, Pass, Drop */}
              <div className="arena-lane-counters">
                <div style={{ color: "#8897ab" }}>
                  Routed: <strong style={{ color: "#ffffff" }}>{totalRouted}</strong>
                </div>
                <div style={{ color: "#8897ab" }}>
                  Pass: <strong style={{ color: "#ffffff" }}>{successCount}</strong>
                </div>
                <div style={{ color: "#f87171", fontWeight: 700 }}>
                  {dropCount} Drop
                </div>
              </div>

              {/* Node count label */}
              <div className="arena-lane-node-count">
                {servers.length} Nodes
              </div>

              {/* Server Nodes List */}
              <div className="arena-server-list">
                {servers.map((srv, index) => {
                  const srvMetric = metrics[srv.id];
                  const activeSockets = srvMetric?.activeConnections ?? 0;
                  const isOffline = srv.isManualFailed || srv.status === "offline";
                  const cpuLoad = srvMetric?.cpuUtilizationPercent ?? (isOffline ? 0 : 12);
                  const memLoad = srvMetric?.memoryUtilizationPercent ?? (isOffline ? 0 : 18);

                  return (
                    <div
                      key={srv.id}
                      className={`arena-server-box ${isOffline ? "offline" : ""}`}
                    >
                      {/* Top Row: Server Name, Active badge & Status dot */}
                      <div className="arena-server-top">
                        <div style={{ display: "flex", alignItems: "center" }}>
                          <span className="arena-server-name">
                            Server {index + 1}
                          </span>
                          <span
                            className={isOffline ? "arena-server-badge-offline" : "arena-server-badge-active"}
                          >
                            {isOffline ? "Offline" : "Active"}
                          </span>
                        </div>

                        {/* Status Indicator */}
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 500 }}>
                          {isOffline ? (
                            <>
                              <span style={{ width: "8px", height: "8px", borderRadius: "50%", backgroundColor: "#f87171", display: "inline-block" }} />
                              <span style={{ color: "#f87171" }}>Offline</span>
                            </>
                          ) : (
                            <>
                              <span style={{ width: "8px", height: "8px", borderRadius: "50%", backgroundColor: "#34d399", display: "inline-block" }} />
                              <span style={{ color: "#34d399" }}>Healthy</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Region */}
                      <div className="arena-server-region">
                        {srv.region}
                      </div>

                      {/* CPU & Mem Stats + Control Button/Switch */}
                      <div className="arena-server-stats-row">
                        <div style={{ color: "#cbd5e1" }}>
                          CPU: {cpuLoad.toFixed(0)}%{"  "}Mem: {memLoad.toFixed(0)}%
                        </div>

                        {/* Control: Switch for Server 1, Fail button for other nodes */}
                        {index === 0 ? (
                          <div
                            className="arena-switch-wrap"
                            onClick={() => onToggleServerFail(srv.id)}
                            title={isOffline ? "Restore Server 1" : "Deactivate Server 1"}
                          >
                            <span style={{ fontSize: "11px", color: "#8897ab", fontFamily: "monospace" }}>Switch</span>
                            <div className={`arena-switch-pill ${!isOffline ? "on" : ""}`}>
                              <div className="arena-switch-handle" />
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onToggleServerFail(srv.id)}
                            className={isOffline ? "arena-btn-restore" : "arena-btn-fail"}
                          >
                            {isOffline ? "Restore Node" : "Fail Server"}
                          </button>
                        )}
                      </div>

                      {/* Active Sockets Bar */}
                      <div className="arena-server-sockets-row">
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <span>Active Sockets: {activeSockets}/{srv.maxConcurrent}</span>
                          {srvMetric && srvMetric.queuedRequests > 0 && (
                            <span style={{ color: "#fbbf24" }}>
                              Queue: {srvMetric.queuedRequests}
                            </span>
                          )}
                        </div>
                        <div className="arena-socket-track">
                          <div
                            className="arena-socket-fill"
                            style={{
                              width: `${Math.min(
                                100,
                                (activeSockets / srv.maxConcurrent) * 100
                              )}%`,
                              backgroundColor: isOffline
                                ? "#475569"
                                : activeSockets / srv.maxConcurrent > 0.8
                                ? "#f43f5e"
                                : activeSockets / srv.maxConcurrent > 0.5
                                ? "#fbbf24"
                                : "#3b82f6",
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
