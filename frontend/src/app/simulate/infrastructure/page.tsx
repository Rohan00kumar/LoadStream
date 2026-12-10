"use client";

import { useState } from "react";
import Link from "next/link";
import Navbar from "@/components/Navbar";

interface InfraNode {
  id: string;
  name: string;
  region: string;
  load: number;
  connections: number;
  status: "healthy" | "degraded" | "offline";
}

const initialNodes: InfraNode[] = [
  { id: "inf-1", name: "Cluster-Alpha", region: "us-east-1", load: 34, connections: 45, status: "healthy" },
  { id: "inf-2", name: "Cluster-Beta", region: "us-west-2", load: 42, connections: 58, status: "healthy" },
  { id: "inf-3", name: "Cluster-Gamma", region: "eu-central-1", load: 29, connections: 39, status: "healthy" },
  { id: "inf-4", name: "Cluster-Delta", region: "ap-south-1", load: 38, connections: 52, status: "healthy" },
];

export default function InfrastructurePage() {
  const [nodes, setNodes] = useState<InfraNode[]>(initialNodes);
  const [failoverLog, setFailoverLog] = useState<string | null>(null);

  const toggleNodeState = (id: string) => {
    setNodes((prev) => {
      const updated = prev.map((n) => {
        if (n.id === id) {
          const nextStatus: InfraNode["status"] = n.status === "offline" ? "healthy" : "offline";
          return {
            ...n,
            status: nextStatus,
            load: nextStatus === "offline" ? 0 : 36,
          };
        }
        return n;
      });

      const offlineNodes = updated.filter((n) => n.status === "offline");
      if (offlineNodes.length > 0) {
        setFailoverLog(
          `Auto-Healing Active: Node [${offlineNodes.map((x) => x.name).join(", ")}] isolated. Traffic dynamically redirected to healthy clusters with 0 dropped packets.`
        );
      } else {
        setFailoverLog(null);
      }
      return updated;
    });
  };

  const spikeNode = (id: string) => {
    setNodes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, load: 92, status: "degraded" } : n))
    );
  };

  const resetCluster = () => {
    setNodes(initialNodes);
    setFailoverLog(null);
  };

  const healthyCount = nodes.filter((n) => n.status === "healthy").length;
  const hasAlerts = nodes.some((n) => n.status !== "healthy");

  return (
    <div className="orbit-page">
      <Navbar />

      <main className="orbit-main page-enter-anim" style={{ paddingTop: "24px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            marginBottom: "20px",
          }}
        >
          <Link href="/simulate" className="back-link" style={{ marginBottom: 0 }}>
            ← Back to Simulation Labs
          </Link>
          {hasAlerts && (
            <button
              type="button"
              className="orbit-btn orbit-btn-sm orbit-btn-emerald"
              onClick={resetCluster}
            >
              Reset Cluster
            </button>
          )}
        </div>

        {/* Page Header */}
        <div className="orbit-lab-header">
          <div>
            <div className="orbit-lab-title-row">
              <div className="orbit-lab-icon orbit-lab-icon-green">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="5" r="3" />
                  <circle cx="6" cy="19" r="3" />
                  <circle cx="18" cy="19" r="3" />
                  <line x1="12" y1="8" x2="6" y2="16" />
                  <line x1="12" y1="8" x2="18" y2="16" />
                </svg>
              </div>
              <h1 className="orbit-lab-title">Infrastructure Lab</h1>
            </div>
            <p className="orbit-lab-subtitle">
              Build virtual servers, simulate regional hardware crashes, and observe autonomous
              zero-downtime failover.
            </p>
          </div>
          <span className="orbit-badge orbit-badge-green">Auto-Healing Mesh</span>
        </div>

        {/* Cluster Status Card */}
        <div className="orbit-panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "16px" }}>
          <div>
            <span
              style={{
                fontSize: "0.78rem",
                color: "#34d399",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                display: "block",
              }}
            >
              Global Cluster Health
            </span>
            <div style={{ fontSize: "1.25rem", fontWeight: 700, color: "#ffffff", marginTop: "4px" }}>
              {healthyCount} of {nodes.length} Nodes Operational (
              {Math.round((healthyCount / nodes.length) * 100)}%)
            </div>
          </div>

          <div style={{ display: "flex", gap: "24px" }}>
            <div>
              <div style={{ fontSize: "0.74rem", color: "#94a3b8" }}>TOTAL CAPACITY</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#ffffff" }}>
                18,000 req/s
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.74rem", color: "#94a3b8" }}>FAILOVER SPEED</div>
              <div style={{ fontSize: "1.1rem", fontWeight: 800, color: "#34d399" }}>
                &lt; 20ms
              </div>
            </div>
          </div>
        </div>

        {/* Auto-Healing Alert Banner */}
        {failoverLog && (
          <div
            style={{
              backgroundColor: "rgba(239, 68, 68, 0.12)",
              border: "1px solid rgba(239, 68, 68, 0.35)",
              borderRadius: "10px",
              padding: "14px 18px",
              marginBottom: "24px",
              color: "#fca5a5",
              fontSize: "0.92rem",
              lineHeight: 1.5,
              animation: "simFadeIn 0.3s ease-out",
            }}
          >
            {failoverLog}
          </div>
        )}

        {/* Virtual Servers Grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
            gap: "20px",
            marginBottom: "32px",
          }}
        >
          {nodes.map((node) => {
            const isOffline = node.status === "offline";
            const isDegraded = node.status === "degraded";
            return (
              <div
                key={node.id}
                className="simple-card"
                style={{
                  backgroundColor: isOffline
                    ? "rgba(239, 68, 68, 0.06)"
                    : isDegraded
                    ? "rgba(245, 158, 11, 0.06)"
                    : undefined,
                  borderColor: isOffline
                    ? "rgba(239, 68, 68, 0.32)"
                    : isDegraded
                    ? "rgba(245, 158, 11, 0.32)"
                    : undefined,
                  borderRadius: "12px",
                  padding: "20px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "14px",
                  }}
                >
                  <span style={{ fontSize: "1.02rem", fontWeight: 700, color: "#ffffff" }}>
                    {node.name}
                  </span>
                  <span
                    className={`orbit-badge ${
                      isOffline
                        ? "orbit-badge-red"
                        : isDegraded
                        ? "orbit-badge-amber"
                        : "orbit-badge-green"
                    }`}
                  >
                    {node.status}
                  </span>
                </div>

                <div style={{ fontSize: "0.85rem", color: "#94a3b8", lineHeight: 1.8, marginBottom: "14px" }}>
                  <div>
                    Region: <strong style={{ color: "#ffffff" }}>{node.region}</strong>
                  </div>
                  <div>
                    CPU Load:{" "}
                    <strong style={{ color: isOffline ? "#ef4444" : isDegraded ? "#fbbf24" : "#34d399" }}>
                      {node.load}%
                    </strong>
                  </div>
                  <div>
                    TCP Connections: <strong style={{ color: "#ffffff" }}>{node.connections}</strong>
                  </div>
                </div>

                <div className="arena-socket-track" style={{ marginBottom: "16px" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${node.load}%`,
                      borderRadius: "9999px",
                      backgroundColor: isOffline ? "#ef4444" : isDegraded ? "#f59e0b" : "#10b981",
                      transition: "width 0.3s ease, background-color 0.3s ease",
                    }}
                  />
                </div>

                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => toggleNodeState(node.id)}
                    className={`orbit-btn orbit-btn-sm ${
                      isOffline ? "orbit-btn-emerald" : "orbit-btn-danger"
                    }`}
                    style={{ flex: 1 }}
                  >
                    {isOffline ? "Revive Node" : "Trigger Crash"}
                  </button>

                  {!isOffline && (
                    <button
                      type="button"
                      onClick={() => spikeNode(node.id)}
                      className="orbit-btn orbit-btn-sm orbit-btn-amber"
                    >
                      Spike 90%
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </main>

      <footer className="orbit-footer">
        <div className="footer-content">
          <div>
            <strong style={{ color: "#ffffff" }}>ORBIT</strong>
            {" // "}
            <span>Infrastructure Lab</span>
          </div>
          <div>Every Request the right server every time.</div>
          <div className="footer-links">
            <Link href="/">Home</Link>
            <Link href="/simulate">Simulate</Link>
            <Link href="/simulate/arena">Arena</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
