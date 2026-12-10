import type { Config } from "./core";

export const scenarios = {
  steady: { name: "Steady traffic", description: "Compare routing across nodes with different service capacities." },
  spike: { name: "Sudden spike", description: "Watch queues fill and compare overload and timeout outcomes." },
  outage: { name: "Server outage", description: "Inspect active and queued requests when a node goes offline." },
};
export type Scenario = keyof typeof scenarios;
export function preset(scenario: Scenario): Config {
  return {
    version: 1,
    workload: {
      totalRequests: 160, requestsPerSecond: scenario === "steady" ? 30 : 85,
      concurrentUsers: 10, pattern: scenario === "spike" ? "spike" : "constant",
      complexity: "mixed", seed: 42, timeoutMs: 300,
    },
    servers: [4, 8, 2].map((cpuCores, index) => ({
      id: "srv-" + (index + 1), name: "Server " + (index + 1), region: "local",
      cpuCores, memoryGb: cpuCores * 2, maxConcurrent: 3, weight: cpuCores,
      baseLatencyMs: 12 + index * 4, status: "healthy",
    })),
    primary: "srv-1",
    policies: ["round_robin", "least_connections"],
    incidents: scenario === "outage" ? [
      { time: 520, server: "srv-1", type: "failure" },
      { time: 1050, server: "srv-1", type: "recovery" },
    ] : [],
  };
}
