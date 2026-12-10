"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import { apiRequest } from "@/lib/api";

import { policies, simulate, type Config, type Event, type Snapshot, type Policy } from "./engine/core";
import { preset, scenarios, type Scenario } from "./engine/presets";
import { loadLocal, saveLocal, type SavedRun } from "./engine/history";

const outcomeLabel = {
  success: "Succeeded",
  timeout: "Timed out",
  overloaded: "Overloaded",
  server_failed: "Server failed",
};

function MapLane({
  config,
  policy,
  events,
  playing,
  time,
}: {
  config: Config;
  policy: Policy;
  events: Event[];
  playing: boolean;
  time: number;
}) {
  const arrivals = events.filter((event) => event.type === "arrival").length;
  const recent = events.filter((event) => event.time >= time - 120);
  const activeArrival = playing && recent.some((event) => event.type === "arrival");
  const activeRoute = playing && recent.some((event) => event.type === "route");
  const terminals = events.filter((event) => event.type === "terminal");
  const lastStage = new Map<number, Event>();
  for (const event of events) {
    if (event.request && ["queue", "start", "terminal"].includes(event.type)) {
      lastStage.set(event.request, event);
    }
  }

  const stateLabel =
    terminals.length === config.workload.totalRequests
      ? "Run complete"
      : arrivals === config.workload.totalRequests
      ? "Draining queues"
      : "Accepting traffic";

  const stateClass =
    terminals.length === config.workload.totalRequests
      ? "orbit-badge-green"
      : arrivals === config.workload.totalRequests
      ? "orbit-badge-amber"
      : "orbit-badge-purple";

  return (
    <article className="request-lane">
      <div className="arena-lane-header">
        <h3 className="arena-lane-title">{policies[policy]}</h3>
        <span className={`orbit-badge ${stateClass}`}>{stateLabel}</span>
      </div>

      <div className="request-flow">
        <div className="request-node" data-flow={activeArrival}>
          <strong>Arrivals</strong>
          <span>⇢ {arrivals} / {config.workload.totalRequests}</span>
        </div>
        <div className="request-node junction" data-flow={activeRoute}>
          <strong>Routing junction</strong>
          <span>◇ {events.filter((event) => event.type === "route").length} routed</span>
        </div>
        <ul className="request-nodes">
          {config.servers.map((server) => {
            const incident = events
              .slice()
              .reverse()
              .find((event) => event.server === server.id && ["failure", "recovery"].includes(event.type));
            const offline = incident ? incident.type === "failure" : server.status === "offline";
            const stages = [...lastStage.values()].filter((event) => event.server === server.id);
            return (
              <li
                className="request-node"
                key={server.id}
                style={{
                  borderColor: offline ? "rgba(248, 113, 113, 0.4)" : undefined,
                  backgroundColor: offline ? "rgba(239, 68, 68, 0.08)" : undefined,
                }}
              >
                <strong>
                  {server.name} ·{" "}
                  <span style={{ color: offline ? "#fca5a5" : "#34d399" }}>
                    {offline ? "× Offline" : "○ Online"}
                  </span>
                </strong>
                <span>● {stages.filter((event) => event.type === "start").length} in service</span>
                <span>≡ {stages.filter((event) => event.type === "queue").length} queued</span>
              </li>
            );
          })}
        </ul>
      </div>

      <dl className="request-counts">
        {Object.entries(outcomeLabel).map(([outcome, label]) => (
          <div key={outcome} data-outcome={outcome}>
            <dt>{label}</dt>
            <dd>{terminals.filter((event) => event.outcome === outcome).length}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

export default function Arena() {
  const router = useRouter();
  const submission = useRef<{ config: Config; id: string }>(undefined);
  const [config, setConfig] = useState(() => preset("steady"));
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [policy, setPolicy] = useState<Policy>("round_robin");
  const [scenario, setScenario] = useState<Scenario | "">("steady");
  const [node, setNode] = useState("srv-1");
  const [request, setRequest] = useState(1);
  const [message, setMessage] = useState("");
  const [trained, setTrained] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [run, setRun] = useState<SavedRun>();
  const end = snapshot?.events.at(-1)?.time ?? 0;
  const visibleTime = Math.min(time, end);
  const visible = useMemo(
    () => snapshot?.events.filter((event) => event.time <= visibleTime) ?? [],
    [snapshot, visibleTime]
  );
  const markers =
    snapshot?.events.filter(
      (event) =>
        event.policy === config.policies[0] &&
        ["spike", "failure", "recovery", "saturation"].includes(event.type)
    ) ?? [];
  const selected = visible.filter((event) => event.policy === policy && event.request === request);
  const terminal = selected.find((event) => event.type === "terminal");
  const arrival = selected.find((event) => event.type === "arrival");
  const routed = selected.find((event) => event.type === "route");
  const reachedEnd = visibleTime >= end;
  const incidentTime = Math.floor(visibleTime);

  useEffect(() => {
    const controller = new AbortController();
    void apiRequest("/api/v1/capabilities", { signal: controller.signal })
      .then(async (response) => {
        if (response.ok) setTrained((await response.json()).trained_ppo === true);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const local = params.get("local");
    const scenarioParam = params.get("scenario");
    const remote = params.get("remote");
    if (remote) {
      let active = true;
      const controller = new AbortController();
      async function open() {
        const detail = await apiRequest("/api/v1/runs/" + remote, { signal: controller.signal });
        if (!detail.ok) throw new Error("Could not open server run");
        const saved = (await detail.json()) as { config: Config; status: string; engine_version: string };
        if (!active) return;
        setConfig(saved.config);
        setScenario("");
        setPolicy(saved.config.policies[0]);
        if (params.has("duplicate")) return;
        if (saved.status !== "completed") {
          setMessage("Server run status: " + saved.status);
          return;
        }
        const results = await apiRequest("/api/v1/runs/" + remote + "/results", { signal: controller.signal });
        if (!results.ok) throw new Error("Could not load server results");
        const summary = (await results.json()) as { results: Snapshot["results"] };
        const events: Event[] = [];
        let cursor = 0;
        do {
          const response = await apiRequest("/api/v1/runs/" + remote + "/events?cursor=" + cursor, {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("Could not load server replay");
          const batch = (await response.json()) as { items: Event[]; next_cursor: number | null };
          events.push(...batch.items);
          cursor = batch.next_cursor ?? 0;
        } while (cursor);
        if (!active) return;
        setSnapshot({ engineVersion: saved.engine_version, events, results: summary.results });
        setMessage(events.length ? "Server-saved run opened" : "Replay unavailable. Summaries retained.");
        setTime(events.at(-1)?.time ?? 0);
      }
      void open().catch((error) => {
        if (active) setMessage(String(error));
      });
      return () => {
        active = false;
        controller.abort();
      };
    }
    const timer = window.setTimeout(() => {
      if (local) {
        setScenario("");
        const saved = loadLocal().find((item) => item.id === local);
        if (saved) {
          setConfig(saved.config);
          setScenario("");
          setPolicy(saved.config.policies[0]);
          if (!params.has("duplicate")) {
            setSnapshot(saved.snapshot);
            setRun(saved);
            setTime(saved.snapshot.events.at(-1)?.time ?? 0);
          }
        }
      } else if (scenarioParam && Object.hasOwn(scenarios, scenarioParam)) {
        setScenario(scenarioParam as Scenario);
        setConfig(preset(scenarioParam as Scenario));
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!playing || reachedEnd) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = now - last;
      last = now;
      setTime((value) => Math.min(end, value + delta * speed));
    }, 40);
    return () => window.clearInterval(timer);
  }, [playing, reachedEnd, end, speed]);

  function execute(next: Config, startPlayback = true) {
    if (!next.policies.length) {
      setMessage("Choose at least one policy.");
      return;
    }
    try {
      const result = simulate(next);
      setConfig(next);
      setSnapshot(result);
      setRun({ id: crypto.randomUUID(), date: new Date().toISOString(), config: next, snapshot: result });
      setPolicy(next.policies.includes(policy) ? policy : next.policies[0]);
      if (startPlayback) setTime(0);
      setPlaying(startPlayback && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      setMessage("");
      setCancelled(false);
    } catch (error) {
      setMessage("Simulation failed. " + String(error));
    }
  }

  function alter(next: Config) {
    setConfig(next);
    setSnapshot(undefined);
    setRun(undefined);
    setPlaying(false);
    setCancelled(false);
  }

  async function persist(server: boolean) {
    if (!run) return;
    setLoading(true);
    try {
      if (server) {
        const response = await apiRequest("/api/v1/run-imports", {
          method: "POST",
          body: JSON.stringify(run),
        });
        if (!response.ok) throw new Error(await response.text());
      } else {
        saveLocal(run);
      }
      setMessage(server ? "Saved to server history" : "Saved to this browser");
    } catch (error) {
      setMessage("Save failed. " + String(error));
    } finally {
      setLoading(false);
    }
  }

  async function queueRemote() {
    setLoading(true);
    try {
      if (submission.current?.config !== config) {
        submission.current = { config, id: crypto.randomUUID() };
      }
      const response = await apiRequest("/api/v1/runs", {
        method: "POST",
        body: JSON.stringify(config),
        headers: { "Idempotency-Key": submission.current.id },
      });
      if (!response.ok) throw new Error(await response.text());
      const queued = (await response.json()) as { id: string };
      submission.current = undefined;
      router.push("/simulate/runs?watch=" + queued.id);
    } catch (error) {
      setMessage("Could not queue benchmark. " + String(error));
    } finally {
      setLoading(false);
    }
  }

  const progressPct = end > 0 ? Math.min(100, Math.round((visibleTime / end) * 100)) : 0;

  return (
    <div className="orbit-page">
      <Navbar />

      <main className="orbit-main page-enter-anim" style={{ maxWidth: "1360px", paddingTop: "24px" }}>
        {/* Top Action Bar */}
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
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <Link href="/simulate/scenarios" className="orbit-btn orbit-btn-sm">
              Scenario Explorer
            </Link>
            <Link href="/simulate/runs" className="orbit-btn orbit-btn-sm">
              Saved Runs History →
            </Link>
          </div>
        </div>

        {/* Page Header */}
        <div className="orbit-lab-header" style={{ marginBottom: "22px" }}>
          <div>
            <div className="orbit-lab-title-row">
              <div className="orbit-lab-icon orbit-lab-icon-purple">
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
                  <path d="M18 4l3 3-3 3" />
                  <path d="M18 20l3-3-3-3" />
                  <circle cx="6" cy="7" r="2.5" />
                  <circle cx="6" cy="17" r="2.5" />
                  <path d="M8.5 7h4a4 4 0 0 1 4 4v2a4 4 0 0 0 4 4h0.5" />
                  <path d="M8.5 17h4a4 4 0 0 0 4-4V11a4 4 0 0 1 4-4h0.5" />
                </svg>
              </div>
              <h1 className="orbit-lab-title">Algorithm Arena</h1>
            </div>
            <p className="orbit-lab-subtitle">
              Configure traffic workloads, compare routing policies side-by-side, inject live server
              failures, and inspect deterministic discrete-event replays.
            </p>
          </div>
          <span className="orbit-badge orbit-badge-purple">Discrete-Event Engine</span>
        </div>

        {/* 2-Column Arena Workspace */}
        <div className="arena-workspace-grid">
          {/* LEFT COLUMN: Configuration Sidebar */}
          <form
            className="orbit-panel"
            style={{ marginBottom: 0 }}
            onSubmit={(event) => {
              event.preventDefault();
              execute(config);
            }}
          >
            <div className="orbit-panel-title">
              <span>Configuration</span>
              <span className="orbit-badge orbit-badge-purple">
                {config.policies.length} Policies
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <label className="orbit-field">
                Scenario
                <select
                  className="orbit-select"
                  value={scenario}
                  onChange={(event) => {
                    const chosen = event.target.value as Scenario;
                    setScenario(chosen);
                    alter(preset(chosen));
                  }}
                >
                  <option value="" disabled>
                    Saved configuration
                  </option>
                  {Object.entries(scenarios).map(([key, item]) => (
                    <option key={key} value={key}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="arena-config-grid">
                {(
                  [
                    ["totalRequests", "Requests", 1, 1000],
                    ["requestsPerSecond", "Requests / sec", 1, 1000],
                    ["seed", "Seed", 0, 4294967295],
                    ["timeoutMs", "Deadline (ms)", 1, 60000],
                  ] as const
                ).map(([key, label, min, max]) => (
                  <label key={key} className="orbit-field">
                    {label}
                    <input
                      className="orbit-input"
                      required
                      type="number"
                      min={min}
                      max={max}
                      value={Number.isNaN(config.workload[key]) ? "" : config.workload[key]}
                      onChange={(event) =>
                        alter({
                          ...config,
                          workload: { ...config.workload, [key]: event.target.valueAsNumber },
                        })
                      }
                    />
                  </label>
                ))}

                <label className="orbit-field">
                  Arrival pattern
                  <select
                    className="orbit-select"
                    value={config.workload.pattern}
                    onChange={(event) =>
                      alter({
                        ...config,
                        workload: {
                          ...config.workload,
                          pattern: event.target.value as Config["workload"]["pattern"],
                        },
                      })
                    }
                  >
                    {["constant", "ramp_up", "spike", "burst", "random"].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>

                <label className="orbit-field">
                  Request mix
                  <select
                    className="orbit-select"
                    value={config.workload.complexity}
                    onChange={(event) =>
                      alter({
                        ...config,
                        workload: {
                          ...config.workload,
                          complexity: event.target.value as Config["workload"]["complexity"],
                        },
                      })
                    }
                  >
                    {["mixed", "light", "medium", "heavy"].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="orbit-field">
                Primary node (No Balancer baseline)
                <select
                  className="orbit-select"
                  value={config.primary}
                  onChange={(event) => alter({ ...config, primary: event.target.value })}
                >
                  {config.servers.map((server) => (
                    <option key={server.id} value={server.id}>
                      {server.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <details className="orbit-details">
              <summary>Topology &amp; Incidents ({config.servers.length} servers)</summary>
              <div style={{ display: "grid", gap: "12px", marginTop: "12px" }}>
                {config.servers.map((server) => (
                  <fieldset
                    key={server.id}
                    className="arena-config-grid"
                    style={{
                      border: "1px solid rgba(255, 255, 255, 0.08)",
                      borderRadius: "10px",
                      padding: "12px",
                      background: "rgba(13, 17, 23, 0.6)",
                    }}
                  >
                    <legend
                      style={{
                        color: "#a78bfa",
                        fontSize: "0.76rem",
                        fontWeight: 700,
                        padding: "0 6px",
                      }}
                    >
                      {server.name}
                    </legend>
                    {(
                      [
                        ["maxConcurrent", "Service slots", 1, 100],
                        ["cpuCores", "CPU cores", 1, 256],
                        ["weight", "Weight", 1, 256],
                        ["baseLatencyMs", "Latency (ms)", 0, 60000],
                      ] as const
                    ).map(([key, label, min, max]) => (
                      <label key={key} className="orbit-field">
                        {label}
                        <input
                          className="orbit-input"
                          required
                          type="number"
                          min={min}
                          max={max}
                          value={Number.isNaN(server[key]) ? "" : server[key]}
                          onChange={(event) => {
                            const value = event.target.valueAsNumber;
                            alter({
                              ...config,
                              servers: config.servers.map((item) =>
                                item.id === server.id ? { ...item, [key]: value } : item
                              ),
                            });
                          }}
                        />
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>

              {config.incidents.length > 0 && (
                <ul
                  style={{
                    listStyle: "none",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "6px",
                    marginTop: "12px",
                  }}
                >
                  {config.incidents.map((item, index) => (
                    <li key={index} className="orbit-badge orbit-badge-amber">
                      {item.time} ms · {item.server} · {item.type}
                    </li>
                  ))}
                </ul>
              )}

              <button
                type="button"
                className="orbit-btn orbit-btn-sm"
                style={{ marginTop: "10px", width: "100%" }}
                disabled={!config.incidents.length}
                onClick={() => alter({ ...config, incidents: [] })}
              >
                Clear incidents ({config.incidents.length})
              </button>
            </details>

            <fieldset className="policy-options">
              <legend>Policies</legend>
              {Object.entries(policies)
                .filter(([id]) => id !== "trained_ppo" || trained)
                .map(([id, name]) => {
                  const key = id as Policy;
                  const isChecked = config.policies.includes(key);
                  return (
                    <label key={id} className={`policy-pill ${isChecked ? "checked" : ""}`}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(event) =>
                          alter({
                            ...config,
                            policies: event.target.checked
                              ? [...config.policies, key]
                              : config.policies.filter((item) => item !== key),
                          })
                        }
                      />
                      {name}
                    </label>
                  );
                })}
            </fieldset>

            <div style={{ display: "grid", gap: "10px" }}>
              <button
                type="submit"
                className="orbit-btn orbit-btn-primary"
                style={{ width: "100%" }}
                disabled={config.policies.includes("trained_ppo")}
              >
                Run in browser →
              </button>
              <button
                type="submit"
                className="orbit-btn orbit-btn-emerald"
                style={{ width: "100%" }}
                disabled={loading}
                onClick={(event) => {
                  if (!event.currentTarget.form?.reportValidity()) return;
                  event.preventDefault();
                  void queueRemote();
                }}
              >
                Queue server benchmark
              </button>
            </div>
          </form>

          {/* RIGHT COLUMN: Live Benchmark Stage */}
          <div className="arena-stage-col">
            {message && (
              <p role="status" className="orbit-status-banner" style={{ marginBottom: 0 }}>
                {message}
              </p>
            )}

            {!snapshot ? (
              <section className="orbit-panel tab-enter-anim" style={{ marginBottom: 0 }}>
                <div className="orbit-panel-title">
                  <span>Ready to Benchmark</span>
                  <span className="orbit-badge orbit-badge-green">
                    {config.workload.pattern.replace("_", " ")} · {config.workload.totalRequests} req
                  </span>
                </div>

                <p style={{ color: "#94a3b8", fontSize: "0.92rem", lineHeight: 1.55, marginBottom: "18px" }}>
                  Adjust workload parameters, server capacities, and routing policies on the left,
                  then run locally in your browser or queue a server-side benchmark.
                </p>

                <div className="arena-preview-servers" style={{ marginBottom: "18px" }}>
                  {config.servers.map((server) => (
                    <div
                      key={server.id}
                      className="arena-server-box"
                      style={{ padding: "14px", gap: "6px" }}
                    >
                      <div className="arena-server-top">
                        <span className="arena-server-name">{server.name}</span>
                        <span className="orbit-badge orbit-badge-green">Ready</span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#94a3b8", lineHeight: 1.6 }}>
                        <div>CPU Cores: <strong style={{ color: "#ffffff" }}>{server.cpuCores}</strong></div>
                        <div>Service Slots: <strong style={{ color: "#ffffff" }}>{server.maxConcurrent}</strong></div>
                        <div>Base Latency: <strong style={{ color: "#34d399" }}>{server.baseLatencyMs} ms</strong></div>
                        <div>Weight: <strong style={{ color: "#a78bfa" }}>{server.weight}</strong></div>
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "12px",
                    paddingTop: "14px",
                    borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                  }}
                >
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {config.policies.map((p) => (
                      <span key={p} className="orbit-badge orbit-badge-purple">
                        {policies[p]}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="orbit-btn orbit-btn-primary"
                    disabled={config.policies.includes("trained_ppo")}
                    onClick={() => execute(config)}
                  >
                    Launch Simulation →
                  </button>
                </div>
              </section>
            ) : (
              <section
                aria-label="Benchmark replay"
                className="arena-stage-col tab-enter-anim"
              >
                {snapshot.events.length > 0 && (
                  <>
                    {/* Playback & Fault Injection Toolbar */}
                    <div className="arena-toolbar">
                      <div className="arena-toolbar-row">
                        <div className="arena-metric-item">
                          <span className="arena-metric-label">Playback Status</span>
                          <strong
                            className="arena-metric-val"
                            style={{ display: "flex", alignItems: "center", gap: "8px" }}
                          >
                            {playing && !reachedEnd && <span className="nav-pulse-dot" />}
                            {cancelled
                              ? "Cancelled"
                              : visibleTime === end
                              ? "Run complete"
                              : playing
                              ? "Playing"
                              : "Playback paused"}{" "}
                            · {Math.floor(visibleTime)} ms
                          </strong>
                          <div className="arena-progress-track">
                            <div
                              className="arena-progress-fill"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="arena-btn-start"
                            disabled={cancelled}
                            onClick={() => {
                              if (visibleTime === end) {
                                setTime(0);
                                setPlaying(true);
                              } else {
                                setPlaying(!playing);
                              }
                            }}
                          >
                            {visibleTime === end ? "Replay" : playing ? "Pause" : "Resume"}
                          </button>

                          <button
                            type="button"
                            className="orbit-btn orbit-btn-sm"
                            onClick={() => {
                              setPlaying(false);
                              setTime(
                                snapshot.events.find((event) => event.time > visibleTime)?.time ??
                                  end
                              );
                            }}
                          >
                            Next event
                          </button>

                          <button
                            type="button"
                            className="orbit-btn orbit-btn-sm"
                            onClick={() => {
                              setPlaying(false);
                              setTime(end);
                            }}
                          >
                            Show final state
                          </button>

                          <button
                            type="button"
                            className="orbit-btn orbit-btn-sm orbit-btn-danger"
                            disabled={cancelled || visibleTime === end}
                            onClick={() => {
                              setCancelled(true);
                              setPlaying(false);
                            }}
                          >
                            Cancel
                          </button>

                          <div className="arena-speed-group" role="group" aria-label="Playback speed">
                            {[0.5, 1, 2, 4].map((value) => (
                              <button
                                type="button"
                                key={value}
                                className={`arena-speed-btn ${speed === value ? "active" : ""}`}
                                onClick={() => setSpeed(value)}
                              >
                                {value}x
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="arena-toolbar-row">
                        <label className="arena-inline-field">
                          Inspect policy
                          <select
                            className="orbit-select"
                            value={policy}
                            onChange={(event) => setPolicy(event.target.value as Policy)}
                          >
                            {config.policies.map((item) => (
                              <option value={item} key={item}>
                                {policies[item]}
                              </option>
                            ))}
                          </select>
                        </label>

                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <label className="arena-inline-field">
                            Target node
                            <select
                              className="orbit-select"
                              value={node}
                              onChange={(event) => setNode(event.target.value)}
                            >
                              {config.servers.map((server) => (
                                <option key={server.id} value={server.id}>
                                  {server.name}
                                </option>
                              ))}
                            </select>
                          </label>

                          {(["failure", "recovery"] as const).map((type) => (
                            <button
                              type="button"
                              key={type}
                              className={`orbit-btn orbit-btn-sm ${
                                type === "failure" ? "orbit-btn-danger" : "orbit-btn-emerald"
                              }`}
                              disabled={!run || config.incidents.length >= 100}
                              onClick={() =>
                                execute(
                                  {
                                    ...config,
                                    incidents: [
                                      ...config.incidents,
                                      { time: incidentTime, server: node, type },
                                    ],
                                  },
                                  false
                                )
                              }
                            >
                              {type === "failure" ? "Take offline" : "Recover node"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Request Map Lanes */}
                    <div>
                      <div className="arena-comparison-header">
                        <span>Request Map &amp; Live Flow</span>
                        <span style={{ color: "#8897ab", fontSize: "0.78rem" }}>
                          {config.workload.totalRequests} requests · {config.workload.pattern} arrival
                        </span>
                      </div>

                      <div className="request-lanes" style={{ marginBottom: 0 }}>
                        {config.policies
                          .filter(
                            (item) =>
                              item === policy ||
                              item === config.policies.find((other) => other !== policy)
                          )
                          .sort((a, b) => Number(b === policy) - Number(a === policy))
                          .map((item) => (
                            <MapLane
                              key={item}
                              config={config}
                              policy={item}
                              events={visible.filter((event) => event.policy === item)}
                              playing={playing && !reachedEnd}
                              time={visibleTime}
                            />
                          ))}
                      </div>
                    </div>

                    {/* Timeline & Request Inspector */}
                    <section className="orbit-panel" style={{ marginBottom: 0 }}>
                      <div className="orbit-panel-title">
                        <span>Timeline &amp; Request Inspector</span>
                        <span className="orbit-badge orbit-badge-indigo">
                          {markers.length} Event Markers
                        </span>
                      </div>

                      <div className="arena-inspector-grid">
                        <div>
                          <div
                            style={{
                              fontSize: "0.76rem",
                              fontWeight: 700,
                              textTransform: "uppercase",
                              letterSpacing: "0.05em",
                              color: "#94a3b8",
                              marginBottom: "8px",
                            }}
                          >
                            Incident &amp; Saturation Markers
                          </div>
                          <div className="timeline-events" style={{ marginBlock: 0 }}>
                            {markers.length ? (
                              markers.map((marker) => (
                                <button
                                  type="button"
                                  key={marker.sequence}
                                  className="orbit-btn orbit-btn-sm"
                                  onClick={() => {
                                    setTime(marker.time);
                                    setPlaying(false);
                                    if (marker.request) setRequest(marker.request);
                                  }}
                                >
                                  {marker.time} ms · {marker.type} {marker.server}
                                </button>
                              ))
                            ) : (
                              <p style={{ color: "#8897ab", fontSize: "0.85rem" }}>
                                No incident or saturation markers
                              </p>
                            )}
                          </div>

                          {visible.some(
                            (event) =>
                              event.policy === policy && event.outcome === "server_failed"
                          ) && (
                            <div style={{ marginTop: "12px" }}>
                              <div
                                style={{
                                  fontSize: "0.74rem",
                                  color: "#fca5a5",
                                  fontWeight: 600,
                                  marginBottom: "6px",
                                }}
                              >
                                Requests affected by node failures
                              </div>
                              <div
                                className="timeline-events"
                                aria-label="Requests affected by node failures"
                                style={{ marginBlock: 0 }}
                              >
                                {visible
                                  .filter(
                                    (event) =>
                                      event.policy === policy &&
                                      event.outcome === "server_failed"
                                  )
                                  .map((event) => (
                                    <button
                                      type="button"
                                      key={event.sequence}
                                      className="orbit-btn orbit-btn-sm orbit-btn-danger"
                                      onClick={() => setRequest(event.request!)}
                                    >
                                      × Request {event.request} · {event.time} ms
                                    </button>
                                  ))}
                              </div>
                            </div>
                          )}
                        </div>

                        <div
                          style={{
                            background: "rgba(9, 13, 20, 0.65)",
                            border: "1px solid rgba(255, 255, 255, 0.08)",
                            borderRadius: "12px",
                            padding: "14px 16px",
                            display: "grid",
                            gap: "12px",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: "12px",
                              flexWrap: "wrap",
                            }}
                          >
                            <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#ffffff" }}>
                              Request Inspector
                            </span>
                            <label className="arena-inline-field">
                              Request ID
                              <input
                                className="orbit-input"
                                style={{ width: "90px", minWidth: "72px" }}
                                type="number"
                                min={1}
                                max={config.workload.totalRequests}
                                value={request}
                                onChange={(event) => setRequest(Number(event.target.value))}
                              />
                            </label>
                          </div>

                          <div style={{ fontSize: "0.86rem", color: "#cbd5e1", lineHeight: 1.6 }}>
                            {arrival ? (
                              <p>
                                <strong style={{ color: "#ffffff" }}>{policies[policy]}</strong> ·
                                arrival {arrival.time} ms ·{" "}
                                <span style={{ color: "#a78bfa", fontWeight: 600 }}>
                                  {routed?.server ?? terminal?.server ?? "No server"}
                                </span>{" "}
                                ·{" "}
                                {terminal
                                  ? outcomeLabel[terminal.outcome!] +
                                    " · queue " +
                                    terminal.queueWait +
                                    " ms · service " +
                                    terminal.serviceTime +
                                    " ms"
                                  : "Pending"}
                                {routed?.rationale && " · " + routed.rationale}
                                {routed?.modelVersion && " · Model " + routed.modelVersion}
                              </p>
                            ) : (
                              <p style={{ color: "#8897ab" }}>
                                Request has not arrived at this point.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </section>
                  </>
                )}

                {/* Benchmark Results */}
                {visibleTime === end && (
                  <section className="orbit-panel tab-enter-anim" style={{ marginBottom: 0 }}>
                    <div className="orbit-panel-title">
                      <span>Benchmark Results</span>
                      <span className="orbit-badge orbit-badge-green">Evaluation Complete</span>
                    </div>

                    {snapshot.results.length >= 2 &&
                      (() => {
                        const [first, second] = snapshot.results;
                        const difference = first.counts.success - second.counts.success;
                        return (
                          <div className="quote-box quote-green">
                            <p>
                              {difference === 0
                                ? policies[first.policy] +
                                  " and " +
                                  policies[second.policy] +
                                  " each succeeded on " +
                                  first.counts.success +
                                  " requests."
                                : policies[difference > 0 ? first.policy : second.policy] +
                                  " succeeded on " +
                                  Math.abs(difference) +
                                  " more requests than " +
                                  policies[difference > 0 ? second.policy : first.policy] +
                                  "."}
                            </p>
                          </div>
                        );
                      })()}

                    {snapshot.events.length > 0 &&
                      snapshot.results.map((row) => {
                        const values = snapshot.events
                          .filter(
                            (event) =>
                              event.policy === row.policy && event.outcome === "success"
                          )
                          .map((event) => event.latency!);
                        const maximum = Math.max(1, config.workload.timeoutMs);
                        return (
                          <div key={row.policy} style={{ marginBottom: "14px" }}>
                            <span style={{ fontSize: "0.82rem", color: "#94a3b8" }}>
                              <strong style={{ color: "#ffffff" }}>
                                {policies[row.policy]}
                              </strong>{" "}
                              successful latency · 0–{maximum} ms
                            </span>
                            <div
                              className="latency-dots"
                              aria-label={values.length + " successful latency samples"}
                            >
                              {[
                                ...new Set(
                                  values.map((value) => Math.round((value / maximum) * 60))
                                ),
                              ].map((bucket) => (
                                <span
                                  key={bucket}
                                  aria-hidden="true"
                                  style={{ left: (bucket / 60) * 100 + "%" }}
                                >
                                  •
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}

                    <div className="results-table">
                      <table>
                        <thead>
                          <tr>
                            {[
                              "Policy",
                              "Succeeded",
                              "Timeout",
                              "Overload",
                              "Server failure",
                              "Success rate",
                              "Requests/s",
                              "Median ms",
                              "P95 ms",
                              "Mean queue ms",
                              "Imbalance",
                            ].map((label) => (
                              <th scope="col" key={label}>
                                {label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {snapshot.results.map((row) => (
                            <tr key={row.policy}>
                              <th scope="row" style={{ color: "#ffffff", fontWeight: 700 }}>
                                {policies[row.policy]}
                              </th>
                              {[
                                row.counts.success,
                                row.counts.timeout,
                                row.counts.overloaded,
                                row.counts.server_failed,
                                (100 * row.successRate).toFixed(1) + "%",
                                row.throughput.toFixed(1),
                                row.median ?? "Unavailable",
                                row.p95 ?? "Unavailable",
                                row.queueWait.toFixed(1),
                                row.imbalance.toFixed(2),
                              ].map((value, index) => (
                                <td key={index}>{value}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {run && (
                      <div className="playback">
                        <button
                          type="button"
                          className="orbit-btn orbit-btn-primary"
                          disabled={loading}
                          onClick={() => void persist(false)}
                        >
                          Save to this browser
                        </button>
                        <button
                          type="button"
                          className="orbit-btn orbit-btn-emerald"
                          disabled={loading}
                          onClick={() => void persist(true)}
                        >
                          Save to server
                        </button>
                      </div>
                    )}
                  </section>
                )}
              </section>
            )}
          </div>
        </div>
      </main>

      <footer className="orbit-footer">
        <div className="footer-content">
          <div>
            <strong style={{ color: "#ffffff" }}>ORBIT</strong>
            {" // "}
            <span>Algorithm Arena</span>
          </div>
          <div>Every Request the right server every time.</div>
          <div className="footer-links">
            <Link href="/">Home</Link>
            <Link href="/simulate">Simulate</Link>
            <Link href="/simulate/runs">Saved Runs</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
