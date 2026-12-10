import Link from "next/link";
import Navbar from "@/components/Navbar";
import { preset, scenarios, type Scenario } from "../arena/engine/presets";

export default function Scenarios() {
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
              <div className="orbit-lab-icon orbit-lab-icon-amber">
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
                  <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                  <path d="M6 12v5c0 2 3 3 6 3s6-1 6-3v-5" />
                </svg>
              </div>
              <h1 className="orbit-lab-title">Scenario Explorer</h1>
            </div>
            <p className="orbit-lab-subtitle">
              Launch guided real-world traffic presets directly in the Algorithm Arena and inspect
              how routing algorithms respond under pressure.
            </p>
          </div>
          <span className="orbit-badge orbit-badge-amber">
            {Object.keys(scenarios).length} Curated Scenarios
          </span>
        </div>

        {/* Scenario Cards Grid */}
        <div className="sim-labs-grid" style={{ marginTop: "8px" }}>
          {Object.entries(scenarios).map(([key, scenario]) => {
            const config = preset(key as Scenario);
            return (
              <Link
                href={"/simulate/arena?scenario=" + key}
                key={key}
                className="sim-card sim-card-scenario"
              >
                <div className="sim-card-top">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      marginBottom: "14px",
                    }}
                  >
                    <span className="orbit-badge orbit-badge-amber">
                      {config.workload.pattern.replace("_", " ")}
                    </span>
                    <span style={{ fontSize: "0.78rem", color: "#8897ab", fontFamily: "monospace" }}>
                      {config.workload.totalRequests} req · {config.workload.requestsPerSecond} rps
                    </span>
                  </div>

                  <h2 className="sim-card-name">{scenario.name}</h2>
                  <p className="sim-card-desc" style={{ marginBottom: "18px" }}>
                    {scenario.description}
                  </p>

                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "8px",
                      marginBottom: "20px",
                    }}
                  >
                    <span className="orbit-badge">{config.servers.length} Servers</span>
                    <span className="orbit-badge">{config.workload.timeoutMs} ms Deadline</span>
                    {config.incidents.length > 0 && (
                      <span className="orbit-badge orbit-badge-red">
                        {config.incidents.length} Scheduled Incidents
                      </span>
                    )}
                  </div>
                </div>

                <div className="sim-card-cta cta-amber">
                  <span>Open in Arena</span>
                  <span className="sim-arrow">→</span>
                </div>
              </Link>
            );
          })}
        </div>
      </main>

      <footer className="orbit-footer">
        <div className="footer-content">
          <div>
            <strong style={{ color: "#ffffff" }}>ORBIT</strong>
            {" // "}
            <span>Scenario Explorer</span>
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
