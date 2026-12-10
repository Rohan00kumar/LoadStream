"use client";

import { useEffect, useState } from "react";
import { AlgorithmType, AlgorithmInfo } from "../types";
import { PPOPolicyBalancer } from "../algorithms/ppoPolicy";

interface Props {
  selectedAlgorithms: AlgorithmType[];
  onToggleAlgorithm: (algo: AlgorithmType) => void;
  serverCount: number;
  workloadPattern: string;
  onOpenServerModal: () => void;
  onOpenWorkloadModal: () => void;
  onCompareSelected?: () => void;
  serverWeights?: Record<string, number>;
  onUpdateWeight?: (serverId: string, weight: number) => void;
  serverIds?: string[];
}

export const ALGORITHM_METADATA: Record<AlgorithmType, AlgorithmInfo> = {
  no_balancer: {
    id: "no_balancer",
    name: "NONE (No Balancer)",
    shortName: "NONE",
    color: "#64748b",
    tagline: "Direct Single Node",
    explanation: "Sends all traffic directly to a single node without distribution.",
    routingStrategy: "All traffic routed to the primary server without balancing.",
    pros: ["Zero LB latency", "Simplest possible setup"],
    cons: ["Zero redundancy", "Immediate single point of failure and bottleneck"],
    bestFor: "Baseline comparison testing.",
    status: "available",
    statusBadge: "Unbalanced",
  },
  round_robin: {
    id: "round_robin",
    name: "RR (Round Robin)",
    shortName: "RR",
    color: "#10b981",
    tagline: "Sequential Cyclical",
    explanation: "Routes each incoming request to the next server in sequence.",
    routingStrategy: "Deterministic modular index increment across healthy nodes.",
    pros: ["Zero memory overhead", "Fair for uniform jobs", "Stateless"],
    cons: ["Blind to server load", "Hotspots on uneven durations"],
    bestFor: "Uniform servers with short identical requests.",
    status: "available",
    statusBadge: "Heuristic",
  },
  random: {
    id: "random",
    name: "RND (Random Selection)",
    shortName: "RND",
    color: "#06b6d4",
    tagline: "Uniform Stochastic",
    explanation: "Selects an operational server uniformly at random.",
    routingStrategy: "Pseudo-random uniform draw across available healthy nodes.",
    pros: ["Stateless", "Scalable in distributed mesh", "Low coordination"],
    cons: ["Statistical clustering creates transient hotspots"],
    bestFor: "High-volume distributed stateless microservices.",
    status: "available",
    statusBadge: "Heuristic",
  },
  least_connections: {
    id: "least_connections",
    name: "LC (Least Connections)",
    shortName: "LC",
    color: "#3b82f6",
    tagline: "Active Socket Minimization",
    explanation: "Directs traffic to the server with lowest active concurrent sockets.",
    routingStrategy: "Selects argmin(activeRequests) among healthy servers.",
    pros: ["Adapts to varying request durations", "Low tail latency", "Drains loaded nodes"],
    cons: ["Requires real-time connection tracking across threads"],
    bestFor: "Workloads with variable duration or streaming connections.",
    status: "available",
    statusBadge: "Dynamic",
  },
  weighted_round_robin: {
    id: "weighted_round_robin",
    name: "WRR (Weighted Round Robin)",
    shortName: "WRR",
    color: "#f59e0b",
    tagline: "Capacity Proportional",
    explanation: "Dispatches requests cyclically according to assigned hardware weights.",
    routingStrategy: "Smooth interleaved deficit round-robin based on relative server capacity weights.",
    pros: ["Handles mixed hardware capacities", "Deterministic share allocation"],
    cons: ["Static weights fail to adapt to unexpected node lag"],
    bestFor: "Heterogeneous clusters with mixed compute tiers.",
    status: "available",
    statusBadge: "Weighted",
  },
  ppo: {
    id: "ppo",
    name: "PPO (PPO Policy)",
    shortName: "PPO",
    color: "#a855f7",
    tagline: "Neural Reinforcement Learning",
    explanation: "Actor-critic policy optimizing latency, queue backpressure, and SLA margins.",
    routingStrategy: "Infers optimal node probability distribution from server state telemetry.",
    pros: ["Adaptive to traffic surges", "Multi-objective optimization"],
    cons: ["Inference latency overhead (~0.8ms)"],
    bestFor: "High-concurrency cloud environments with volatile traffic bursts.",
    status: "simulated_model",
    statusBadge: "Simulated Model",
  },
};

// Order matching the screenshot: NONE, RR, RND, LC, WRR, PPO
const ORDERED_ALGORITHMS: AlgorithmType[] = [
  "no_balancer",
  "round_robin",
  "random",
  "least_connections",
  "weighted_round_robin",
  "ppo",
];

export default function AlgorithmSelector({
  selectedAlgorithms,
  onToggleAlgorithm,
  serverCount,
  workloadPattern,
  onOpenServerModal,
  onOpenWorkloadModal,
  onCompareSelected,
  serverWeights,
  onUpdateWeight,
  serverIds,
}: Props) {
  const [, setPpoBadge] = useState<string>("Simulated Model");

  useEffect(() => {
    PPOPolicyBalancer.checkBackendAvailability().then((res) => {
      setPpoBadge(res.isBackendLive ? "Backend Connected" : "Simulated Model");
    });
  }, []);

  const hasWeighted = selectedAlgorithms.includes("weighted_round_robin");

  return (
    <div className="arena-sidebar">
      {/* 3 Top Dropdown / Accordion Pills */}
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {/* 1. Active Nodes */}
        <button
          type="button"
          onClick={onOpenServerModal}
          className="arena-sidebar-pill"
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ width: "10px", height: "10px", borderRadius: "50%", backgroundColor: "#10b981", boxShadow: "0 0 8px rgba(16, 185, 129, 0.4)", display: "inline-block" }} />
            <span>
              Active Nodes: {serverCount}
            </span>
          </div>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ color: "#8897ab" }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {/* 2. Workload */}
        <button
          type="button"
          onClick={onOpenWorkloadModal}
          className="arena-sidebar-pill"
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
            </svg>
            <span style={{ textTransform: "capitalize" }}>
              Workload ({workloadPattern})
            </span>
          </div>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ color: "#8897ab" }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {/* 3. Cluster Nodes */}
        <button
          type="button"
          onClick={onOpenServerModal}
          className="arena-sidebar-pill"
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#a78bfa"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2" y="2" width="20" height="8" rx="2" />
              <rect x="2" y="14" width="20" height="8" rx="2" />
              <line x1="6" y1="6" x2="6.01" y2="6" />
              <line x1="6" y1="18" x2="6.01" y2="18" />
            </svg>
            <span>
              Cluster Nodes
            </span>
          </div>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ color: "#8897ab" }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>

      {/* Algorithm Selection Section */}
      <div>
        <div className="arena-sidebar-section-title">
          SELECT ALGORITHMS
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {ORDERED_ALGORITHMS.map((algoKey) => {
            const meta = ALGORITHM_METADATA[algoKey];
            const isSelected = selectedAlgorithms.includes(algoKey);

            return (
              <div
                key={algoKey}
                onClick={() => onToggleAlgorithm(algoKey)}
                className={`arena-algo-item ${isSelected ? "active" : ""}`}
                style={{
                  borderColor: isSelected ? meta.color : "#1f2c42",
                  boxShadow: isSelected ? `0 0 10px ${meta.color}20` : "none",
                }}
              >
                {/* Left: Checkbox + Label */}
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <div
                    className={`arena-checkbox ${isSelected ? "checked" : ""}`}
                    style={{
                      backgroundColor: isSelected ? meta.color : "transparent",
                      borderColor: isSelected ? meta.color : "#475569",
                    }}
                  >
                    {isSelected && (
                      <svg
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </div>
                  <span
                    style={{
                      fontSize: "12px",
                      color: isSelected ? "#ffffff" : "#cbd5e1",
                      fontWeight: isSelected ? 700 : 500,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {meta.name}
                  </span>
                </div>

                {/* Right: Badge */}
                <div style={{ marginLeft: "8px", flexShrink: 0 }}>
                  <span
                    className="arena-badge"
                    style={{
                      color: isSelected ? meta.color : "#64748b",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      backgroundColor: isSelected ? `${meta.color}15` : "rgba(255, 255, 255, 0.03)",
                    }}
                  >
                    {isSelected ? "[Active]" : "[Off]"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Compare Selected Button */}
      <div>
        <button
          type="button"
          onClick={onCompareSelected}
          className="arena-btn-compare"
        >
          Compare Selected
        </button>
      </div>

      {/* Inline Weights Editor if Weighted Round Robin is active */}
      {hasWeighted && serverWeights && onUpdateWeight && serverIds && (
        <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 space-y-2 text-xs">
          <div className="text-[11px] font-mono text-amber-300 font-semibold">
            WRR Node Weights:
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {serverIds.map((id) => (
              <div
                key={id}
                className="flex items-center justify-between gap-1 bg-[#0d1421] border border-[#1e2a3f] px-2 py-1 rounded"
              >
                <span className="text-[10px] font-mono text-slate-400 uppercase">
                  {id.replace("srv-", "")}
                </span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={serverWeights[id] ?? 1}
                  onChange={(e) =>
                    onUpdateWeight(id, Math.max(1, parseInt(e.target.value) || 1))
                  }
                  className="w-10 bg-[#162133] border border-[#263752] rounded px-1 text-center text-xs font-mono text-white"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
