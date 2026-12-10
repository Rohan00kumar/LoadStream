"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import { apiRequest } from "@/lib/api";
import { loadLocal, type SavedRun } from "../arena/engine/history";

interface ServerRun {
  id: string;
  status: string;
  mode: "remote" | "browser";
  created_at: string;
  error: string | null;
}

function statusBadgeClass(status: string) {
  if (status === "completed") return "orbit-badge-green";
  if (status === "running" || status === "queued") return "orbit-badge-amber";
  if (status === "failed" || status === "cancelled") return "orbit-badge-red";
  return "";
}

export default function Runs() {
  const [local, setLocal] = useState<SavedRun[]>([]);
  const [legacy, setLegacy] = useState<{ runId: string; timestamp: string; insights?: string[] }[]>([]);
  const [remote, setRemote] = useState<ServerRun[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState("Loading server runs…");

  const requestPage = useCallback(async (next: string | null = null, signal?: AbortSignal) => {
    try {
      const response = await apiRequest("/api/v1/runs" + (next ? "?cursor=" + next : ""), {
        signal,
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = (await response.json()) as {
        items: ServerRun[];
        next_cursor: string | null;
      };
      setRemote((items) => (next ? [...items, ...data.items] : data.items));
      setCursor(data.next_cursor);
      setStatus("");
    } catch (error) {
      if (!signal?.aborted) setStatus("Server history unavailable. " + String(error));
    }
  }, []);

  useEffect(() => {
    const load = window.setTimeout(() => {
      setLocal(loadLocal());
      try {
        const old: unknown = JSON.parse(localStorage.getItem("orbit_arena_history") || "[]");
        if (Array.isArray(old)) {
          setLegacy(
            old.filter(
              (item) => typeof item?.runId === "string" && typeof item.timestamp === "string"
            )
          );
        }
      } catch {
        /* A malformed old record does not prevent opening new history. */
      }
    }, 0);
    const controller = new AbortController();
    const watch = new URLSearchParams(location.search).get("watch");
    let timer: number;
    let delay = 800;
    async function poll() {
      await requestPage(null, controller.signal);
      if (!watch || controller.signal.aborted) return;
      try {
        const res = await apiRequest("/api/v1/runs/" + watch, { signal: controller.signal });
        if (!res.ok) return;
        const run = (await res.json()) as ServerRun;
        setRemote((rows) => (rows.some((row) => row.id === run.id) ? rows : [run, ...rows]));
        if (run.status === "queued" || run.status === "running") {
          timer = window.setTimeout(poll, delay);
          delay = Math.min(delay * 2, 8000);
        }
      } catch {
        /* Manual refresh can retry after a network interruption. */
      }
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(load);
    };
  }, [requestPage]);

  async function cancel(id: string) {
    try {
      const response = await apiRequest("/api/v1/runs/" + id + "/cancel", { method: "POST" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      await requestPage();
    } catch (error) {
      setStatus("Cancellation failed. " + String(error));
    }
  }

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
          <Link href="/simulate/arena" className="orbit-btn orbit-btn-primary orbit-btn-sm">
            Open Algorithm Arena →
          </Link>
        </div>

        {/* Page Header */}
        <div className="orbit-lab-header">
          <div>
            <div className="orbit-lab-title-row">
              <div className="orbit-lab-icon orbit-lab-icon-blue">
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
                  <circle cx="12" cy="12" r="9" />
                  <polyline points="12 7 12 12 15 15" />
                </svg>
              </div>
              <h1 className="orbit-lab-title">Saved Runs</h1>
            </div>
            <p className="orbit-lab-subtitle">
              Reopen browser-saved replays, monitor queued server benchmarks, or duplicate past
              topologies in the Algorithm Arena.
            </p>
          </div>
        </div>

        {/* Browser-local history */}
        <section className="orbit-panel">
          <div className="orbit-panel-title">
            <span>Browser-local history</span>
            <span className="orbit-badge orbit-badge-purple">{local.length} Saved</span>
          </div>

          {!local.length && !legacy.length && (
            <p style={{ color: "#8897ab", fontSize: "0.9rem" }}>No saved browser runs.</p>
          )}

          <div style={{ display: "grid", gap: "10px" }}>
            {local.map((run) => (
              <div
                key={run.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                  padding: "12px 16px",
                  background: "rgba(13, 17, 23, 0.72)",
                  border: "1px solid rgba(255, 255, 255, 0.07)",
                  borderRadius: "10px",
                }}
              >
                <span style={{ color: "#e2e8f0", fontSize: "0.88rem" }}>
                  {new Date(run.date).toLocaleString()}
                </span>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <Link
                    href={"/simulate/arena?local=" + run.id}
                    className="orbit-btn orbit-btn-sm orbit-btn-primary"
                  >
                    Open replay
                  </Link>
                  <Link
                    href={"/simulate/arena?duplicate&local=" + run.id}
                    className="orbit-btn orbit-btn-sm"
                  >
                    Duplicate setup
                  </Link>
                </div>
              </div>
            ))}

            {legacy.map((run) => (
              <details
                key={run.runId}
                className="orbit-details"
                style={{
                  background: "rgba(13, 17, 23, 0.55)",
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  marginTop: 0,
                }}
              >
                <summary>{new Date(run.timestamp).toLocaleString()} · Legacy summary</summary>
                <p style={{ color: "#8897ab", fontSize: "0.85rem", marginTop: "8px" }}>
                  Replay unavailable
                </p>
                {Array.isArray(run.insights) && (
                  <ul
                    style={{
                      color: "#cbd5e1",
                      fontSize: "0.84rem",
                      paddingLeft: "18px",
                      marginTop: "6px",
                    }}
                  >
                    {run.insights
                      .filter((item) => typeof item === "string")
                      .map((insight, index) => (
                        <li key={index}>{insight}</li>
                      ))}
                  </ul>
                )}
              </details>
            ))}
          </div>
        </section>

        {/* Server-saved history */}
        <section className="orbit-panel">
          <div className="orbit-panel-title">
            <span>Server-saved history</span>
            <button
              type="button"
              className="orbit-btn orbit-btn-sm"
              onClick={() => void requestPage()}
            >
              Refresh
            </button>
          </div>

          {status && (
            <p role="status" className="orbit-status-banner">
              {status}
            </p>
          )}

          {!status && !remote.length && (
            <p style={{ color: "#8897ab", fontSize: "0.9rem" }}>No server-saved runs.</p>
          )}

          <div style={{ display: "grid", gap: "10px" }}>
            {remote.map((run) => (
              <div
                key={run.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                  padding: "12px 16px",
                  background: "rgba(13, 17, 23, 0.72)",
                  border: "1px solid rgba(255, 255, 255, 0.07)",
                  borderRadius: "10px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <span style={{ color: "#e2e8f0", fontSize: "0.88rem" }}>
                    {new Date(run.created_at).toLocaleString()}
                  </span>
                  <span className="orbit-badge">
                    {run.mode === "browser" ? "Browser-computed" : "Server-executed"}
                  </span>
                  <span className={`orbit-badge ${statusBadgeClass(run.status)}`}>
                    {run.status}
                  </span>
                  {run.error && (
                    <span style={{ color: "#fca5a5", fontSize: "0.82rem" }}>{run.error}</span>
                  )}
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <Link
                    href={"/simulate/arena?remote=" + run.id}
                    className="orbit-btn orbit-btn-sm orbit-btn-primary"
                  >
                    Open
                  </Link>
                  <Link
                    href={"/simulate/arena?duplicate&remote=" + run.id}
                    className="orbit-btn orbit-btn-sm"
                  >
                    Duplicate setup
                  </Link>
                  {["queued", "running"].includes(run.status) && (
                    <button
                      type="button"
                      className="orbit-btn orbit-btn-sm orbit-btn-danger"
                      onClick={() => void cancel(run.id)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {cursor && (
            <button
              type="button"
              className="orbit-btn"
              style={{ marginTop: "14px" }}
              onClick={() => void requestPage(cursor)}
            >
              More runs
            </button>
          )}
        </section>
      </main>

      <footer className="orbit-footer">
        <div className="footer-content">
          <div>
            <strong style={{ color: "#ffffff" }}>ORBIT</strong>
            {" // "}
            <span>Saved Runs</span>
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
