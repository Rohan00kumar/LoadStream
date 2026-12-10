"use client";

import { useState } from "react";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import { apiRequest, apiUrl } from "@/lib/api";
import { preset } from "../arena/engine/presets";

const endpoints = {
  health: ["GET", "/api/health"],
  ready: ["GET", "/api/ready"],
  capabilities: ["GET", "/api/v1/capabilities"],
  runs: ["GET", "/api/v1/runs"],
  queue: ["POST", "/api/v1/runs"],
} as const;
type Endpoint = keyof typeof endpoints;

interface Output {
  heading: string;
  body: string;
  ok?: boolean;
  headers?: [string, string][];
}

export default function ApiLab() {
  const [mode, setMode] = useState<"Live" | "Example">("Live");
  const [endpoint, setEndpoint] = useState<Endpoint>("health");
  const [body, setBody] = useState(() => JSON.stringify(preset("steady"), null, 2));
  const [result, setResult] = useState<Output>();
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [method, path] = endpoints[endpoint];

  async function send() {
    const url = apiUrl(path);
    if (mode === "Example") {
      setResult({
        heading: "Example fixture · " + method + " " + path,
        body: JSON.stringify({ example: true, endpoint: path }, null, 2),
        ok: true,
      });
      return;
    }
    const start = performance.now();
    setPending(true);
    setResult(undefined);
    try {
      const response = await apiRequest(path, {
        method,
        body: method === "POST" ? body : undefined,
      });
      const raw = await response.text();
      let rendered = raw;
      try {
        rendered = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        /* Preserve non-JSON responses. */
      }
      setResult({
        heading:
          method +
          " " +
          response.url +
          " · HTTP " +
          response.status +
          " · " +
          (performance.now() - start).toFixed(1) +
          " ms",
        body: rendered,
        ok: response.ok,
        headers: Array.from(response.headers.entries()),
      });
    } catch (error) {
      setResult({
        heading:
          "Network failure · " +
          method +
          " " +
          url +
          " · " +
          (performance.now() - start).toFixed(1) +
          " ms",
        body: String(error),
        ok: false,
      });
    } finally {
      setPending(false);
    }
  }

  function copyResponse() {
    if (!result) return;
    void navigator.clipboard.writeText(result.body);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="orbit-page">
      <Navbar />

      <main className="orbit-main page-enter-anim" style={{ paddingTop: "24px" }}>
        <Link href="/simulate" className="back-link">
          ← Back to Simulation Labs
        </Link>

        {/* Page Header */}
        <div className="orbit-lab-header">
          <div>
            <div className="orbit-lab-title-row">
              <div className="orbit-lab-icon orbit-lab-icon-indigo">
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
                  <polyline points="16 18 22 12 16 6" />
                  <polyline points="8 6 2 12 8 18" />
                </svg>
              </div>
              <h1 className="orbit-lab-title">API Testing Lab</h1>
            </div>
            <p className="orbit-lab-subtitle">
              Send live requests or inspect fixtures against ORBIT&apos;s backend telemetry,
              capabilities, and benchmark queue endpoints.
            </p>
          </div>
          <span
            className={`orbit-badge ${
              method === "POST" ? "orbit-badge-green" : "orbit-badge-indigo"
            }`}
          >
            {method} {path}
          </span>
        </div>

        {/* Request Controls Panel */}
        <section className="orbit-panel">
          <div className="orbit-panel-title">
            <span>Request Builder</span>
            <span className="orbit-badge orbit-badge-purple">{mode} Mode</span>
          </div>

          <div className="api-controls-grid">
            <label className="orbit-field">
              Mode
              <select
                className="orbit-select"
                disabled={pending}
                value={mode}
                onChange={(event) => {
                  setMode(event.target.value as "Live" | "Example");
                  setResult(undefined);
                }}
              >
                <option>Live</option>
                <option>Example</option>
              </select>
            </label>

            <label className="orbit-field">
              Endpoint
              <select
                className="orbit-select"
                disabled={pending}
                value={endpoint}
                onChange={(event) => {
                  setEndpoint(event.target.value as Endpoint);
                  setResult(undefined);
                }}
              >
                {Object.entries(endpoints).map(([key, [verb, route]]) => (
                  <option key={key} value={key}>
                    {verb} {route}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="orbit-btn orbit-btn-primary"
              disabled={pending}
              onClick={() => void send()}
              style={{ height: "39px" }}
            >
              {pending
                ? "Sending..."
                : mode === "Live"
                ? "Send request →"
                : "Show example →"}
            </button>
          </div>

          {method === "POST" && (
            <label className="orbit-field" style={{ marginTop: "16px" }}>
              Request JSON
              <textarea
                className="orbit-textarea"
                rows={12}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>
          )}

          {pending && (
            <p role="status" className="orbit-status-banner" style={{ marginTop: "16px", marginBottom: 0 }}>
              Waiting for server response
            </p>
          )}
        </section>

        {/* Response Panel */}
        {result && (
          <section className="orbit-panel tab-enter-anim" aria-label="Response">
            <div className="orbit-panel-title">
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <span
                  className={`orbit-badge ${
                    result.ok ? "orbit-badge-green" : "orbit-badge-red"
                  }`}
                >
                  {result.ok ? "OK" : "Error"}
                </span>
                <h2 style={{ fontSize: "0.96rem", fontWeight: 600, color: "#e2e8f0" }}>
                  {result.heading}
                </h2>
              </div>
              <button type="button" className="orbit-btn orbit-btn-sm" onClick={copyResponse}>
                {copied ? "Copied ✓" : "Copy JSON"}
              </button>
            </div>

            <pre className="orbit-pre">{result.body}</pre>

            {result.headers && result.headers.length > 0 && (
              <details className="orbit-details">
                <summary>Response headers ({result.headers.length})</summary>
                <dl
                  style={{
                    display: "grid",
                    gap: "6px",
                    marginTop: "10px",
                    fontSize: "0.82rem",
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                  }}
                >
                  {result.headers.map(([key, value]) => (
                    <div
                      key={key}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "minmax(140px, 240px) 1fr",
                        gap: "12px",
                        padding: "6px 10px",
                        background: "rgba(9, 13, 20, 0.6)",
                        borderRadius: "6px",
                      }}
                    >
                      <dt style={{ color: "#818cf8", fontWeight: 600 }}>{key}</dt>
                      <dd style={{ color: "#cbd5e1", wordBreak: "break-all" }}>{value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </section>
        )}
      </main>

      <footer className="orbit-footer">
        <div className="footer-content">
          <div>
            <strong style={{ color: "#ffffff" }}>ORBIT</strong>
            {" // "}
            <span>API Testing Lab</span>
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
