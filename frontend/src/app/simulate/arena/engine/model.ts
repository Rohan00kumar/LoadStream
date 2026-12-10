import type { ServerRuntimeState } from "../algorithms/base";
import type { SimulationRequest } from "../types";

export interface Model {
  format: "loadstream-ppo-linear-v1";
  version: string;
  weights: number[];
}
export interface Decision {
  request: number;
  features: number[][];
  action: number;
  probability: number;
}
export const features = (request: SimulationRequest, node: ServerRuntimeState) => [
  1,
  node.activeRequests / node.server.maxConcurrent,
  node.queuedRequests / (2 * node.server.maxConcurrent),
  Math.min(1, node.server.baseLatencyMs / 100),
  Math.min(1, request.baseComputeMs * 4 / node.server.cpuCores / 400),
];

export function probabilities(weights: number[], rows: number[][]) {
  const scores = rows.map(row => row.reduce((total, value, i) => total + value * weights[i], 0));
  const high = Math.max(...scores);
  const masses = scores.map(score => Math.exp(score - high));
  const total = masses.reduce((sum, mass) => sum + mass, 0);
  return masses.map(mass => mass / total);
}

export function decide(model: Model, request: SimulationRequest, nodes: ServerRuntimeState[], random?: () => number) {
  const online = nodes.filter(node => node.server.status !== "offline" && !node.server.isManualFailed);
  if (!online.length) return null;
  const rows = online.map(node => features(request, node));
  const probs = probabilities(model.weights, rows);
  let action = probs.indexOf(Math.max(...probs));
  if (random) {
    let remaining = random();
    action = 0;
    while (action < probs.length - 1 && remaining >= probs[action]) remaining -= probs[action++];
  }
  return {
    node: online[action],
    decision: { request: request.id, features: rows, action, probability: probs[action] },
  };
}
