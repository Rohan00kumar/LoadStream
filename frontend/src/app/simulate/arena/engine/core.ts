import type { AlgorithmType, SimulationRequest, VirtualServer, WorkloadConfig } from "../types";
import type { LoadBalancer, ServerRuntimeState } from "../algorithms/base";
import { RoundRobinBalancer } from "../algorithms/roundRobin";
import { RandomBalancer } from "../algorithms/random";
import { LeastConnectionsBalancer } from "../algorithms/leastConnections";
import { WeightedRoundRobinBalancer } from "../algorithms/weightedRoundRobin";
import { PPOPolicyBalancer } from "../algorithms/ppoPolicy";
import { generateWorkload } from "./workloadGenerator";

import { decide, type Decision, type Model } from "./model";

export type Policy = AlgorithmType | "trained_ppo";
export const engineVersion = "1.0.0";
export const policies = {
  no_balancer: "No Balancer",
  round_robin: "Round Robin",
  random: "Random",
  least_connections: "Least Connections",
  weighted_round_robin: "Weighted Round Robin",
  ppo: "Adaptive heuristic",
  trained_ppo: "Trained PPO",
} satisfies Record<Policy, string>;
export type Incident = { time: number; server: string; type: "failure" | "recovery" };
export type Config = {
  version: 1;
  workload: WorkloadConfig;
  servers: VirtualServer[];
  primary: string;
  policies: Policy[];
  incidents: Incident[];
};
export type Outcome = "success" | "timeout" | "overloaded" | "server_failed";
export type Event = {
  sequence: number;
  time: number;
  policy: Policy;
  type: "arrival" | "route" | "queue" | "start" | "terminal" | "failure" | "recovery" | "spike" | "saturation";
  request?: number;
  server?: string;
  outcome?: Outcome;
  queueWait?: number;
  serviceTime?: number;
  latency?: number;
  modelVersion?: string;
  rationale?: string;
};
interface Task {
  request: SimulationRequest;
  node: ServerRuntimeState;
  queued: boolean;
  start?: number;
  due: number;
}
export const metricDefinitions = {
  successRate: "Successful requests / all arrivals (fraction)",
  throughput: "Successful requests / seconds from time zero to last terminal outcome",
  median: "Nearest-rank median of successful arrival-to-terminal latency (ms)",
  p95: "Nearest-rank 95th percentile of successful arrival-to-terminal latency (ms)",
  queueWait: "Mean time spent queued over all arrivals, including zero waits (ms)",
  imbalance: "Coefficient of variation of routes per modeled service slot",
};

export function simulate(config: Config, model?: Model, training?: { random: () => number; record: (decision: Decision) => void }) {
  if (config.policies.includes("trained_ppo") && !model) throw new Error("A compatible trained model is required");
  const workload = generateWorkload(config.workload);
  const incidents = config.incidents.slice().sort((a, b) => a.time - b.time);
  const events: Event[] = [];
  for (const policy of config.policies) {
    const emit = (time: number, type: Event["type"], fields: Partial<Event> = {}) =>
      events.push({ sequence: events.length + 1, time, policy, type, ...fields });
    const balancer: LoadBalancer | undefined = {
      round_robin: new RoundRobinBalancer(),
      random: new RandomBalancer(config.workload.seed ^ 0x3c6ef372),
      least_connections: new LeastConnectionsBalancer(),
      weighted_round_robin: new WeightedRoundRobinBalancer(),
      ppo: new PPOPolicyBalancer(),
    }[policy as Exclude<AlgorithmType, "no_balancer">];
    const nodes = config.servers.map((server): ServerRuntimeState => ({
      server: { ...server }, activeRequests: 0, queuedRequests: 0,
      currentCpuPercent: 0, currentMemoryMb: 0, effectiveWeight: server.weight, currentWeight: 0,
    }));
    const tasks = new Map<number, Task>();
    const terminal = (time: number, request: SimulationRequest, outcome: Outcome, node?: ServerRuntimeState) => {
      const task = tasks.get(request.id);
      if (task) {
        tasks.delete(request.id);
        if (task.start === undefined) node!.queuedRequests--;
        else {
          node!.activeRequests--;
          node!.currentCpuPercent -= request.cpuFootprintPercent;
          node!.currentMemoryMb -= request.memoryFootprintMb;
        }
      }
      emit(time, "terminal", {
        request: request.id, server: node?.server.id, outcome,
        latency: time - request.arrivalMs,
        queueWait: task?.queued ? (task.start ?? time) - request.arrivalMs : 0,
        serviceTime: task?.start === undefined ? 0 : time - task.start,
      });
    };
    const start = (task: Task, time: number) => {
      const { node, request } = task;
      if (task.queued) node.queuedRequests--;
      node.activeRequests++;
      node.currentCpuPercent += request.cpuFootprintPercent;
      node.currentMemoryMb += request.memoryFootprintMb;
      task.start = time;
      task.due = time + Math.max(1, Math.round(node.server.baseLatencyMs + request.baseComputeMs * 4 / node.server.cpuCores));
      emit(time, "start", { server: node.server.id, request: request.id });
    };
    let arrival = 0;
    let incident = 0;
    while (arrival < workload.length || tasks.size || incident < incidents.length) {
      let time = Math.min(workload[arrival]?.arrivalMs ?? Infinity, incidents[incident]?.time ?? Infinity);
      for (const task of tasks.values()) time = Math.min(time, task.due, task.request.arrivalMs + task.request.timeoutMs);
      // Completion wins a tie with deadline. Incidents then precede dispatch and arrivals.
      for (const task of tasks.values()) {
        const deadline = task.request.arrivalMs + task.request.timeoutMs;
        if (task.due === time) terminal(time, task.request, "success", task.node);
        else if (deadline === time) terminal(time, task.request, "timeout", task.node);
      }
      while (incidents[incident]?.time === time) {
        const operation = incidents[incident++];
        const node = nodes.find(candidate => candidate.server.id === operation.server);
        if (!node) throw new Error("Unknown incident server");
        node.server.status = operation.type === "failure" ? "offline" : "healthy";
        node.server.isManualFailed = false;
        emit(time, operation.type, { server: operation.server });
        if (operation.type === "failure") {
          for (const task of tasks.values()) {
            if (task.node === node) terminal(time, task.request, "server_failed", node);
          }
        }
      }
      for (const task of tasks.values()) {
        if (task.start === undefined && task.node.activeRequests < task.node.server.maxConcurrent) start(task, time);
      }
      if (workload[arrival]?.arrivalMs !== time) continue;
      const request = workload[arrival++];
      if (config.workload.pattern === "spike" && arrival === Math.ceil(workload.length * 0.35)) emit(time, "spike");
      emit(time, "arrival", { request: request.id });
      const primary = nodes.find(node => node.server.id === config.primary);
      const choice = policy === "trained_ppo" ? decide(model!, request, nodes, training?.random) : undefined;
      if (choice) training?.record(choice.decision);
      const node = policy === "trained_ppo" ? choice?.node : balancer ? balancer.selectServer(request, nodes) : primary;
      if (!node || node.server.status === "offline" || node.server.isManualFailed) {
        terminal(time, request, "server_failed", node ?? undefined);
        continue;
      }
      const fields = { request: request.id, server: node.server.id };
      emit(time, "route", choice ? {
        ...fields, modelVersion: model!.version,
        rationale: "Masked policy probability " + choice.decision.probability.toFixed(4),
      } : fields);
      if (node.queuedRequests >= node.server.maxConcurrent * 2) {
        emit(time, "saturation", fields);
        terminal(time, request, "overloaded", node);
        continue;
      }
      const queued = node.activeRequests >= node.server.maxConcurrent;
      const task: Task = { request, node, queued, due: Infinity };
      tasks.set(request.id, task);
      if (queued) {
        node.queuedRequests++;
        emit(time, "queue", fields);
      } else start(task, time);
    }
  }
  events.sort((a, b) => a.time - b.time || a.sequence - b.sequence);
  events.forEach((event, index) => { event.sequence = index + 1; });
  return { engineVersion, events, results: config.policies.map(policy => summarize(config, policy, events, model)) };
}

function summarize(config: Config, policy: Policy, events: Event[], model?: Model) {
  const lane = events.filter(event => event.policy === policy);
  const terminal = lane.filter(event => event.type === "terminal");
  const counts = { success: 0, timeout: 0, overloaded: 0, server_failed: 0 };
  const latency: number[] = [];
  let totalWait = 0;
  for (const event of terminal) {
    counts[event.outcome!]++;
    if (event.outcome === "success") latency.push(event.latency!);
    totalWait += event.queueWait ?? 0;
  }
  latency.sort((a, b) => a - b);
  const quantile = (q: number) => latency[Math.ceil(latency.length * q) - 1] ?? null;
  const servers = config.servers.map(server => {
    const routed = lane.filter(event => event.type === "route" && event.server === server.id).length;
    return { id: server.id, routed, routesPerSlot: routed / server.maxConcurrent };
  });
  const mean = servers.reduce((sum, server) => sum + server.routesPerSlot, 0) / servers.length;
  return {
    policy, counts, servers, ...(policy === "trained_ppo" ? { modelVersion: model!.version } : {}), successRate: counts.success / terminal.length,
    throughput: counts.success * 1000 / Math.max(1, terminal.at(-1)?.time ?? 0),
    median: quantile(0.5), p95: quantile(0.95), queueWait: totalWait / terminal.length,
    imbalance: mean ? Math.sqrt(servers.reduce((sum, server) => sum + (server.routesPerSlot - mean) ** 2, 0) / servers.length) / mean : 0,
  };
}
export type Snapshot = ReturnType<typeof simulate>;

