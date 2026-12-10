import { readFileSync, writeFileSync } from "node:fs";
import { simulate, type Policy } from "./core";
import { probabilities, type Decision, type Model } from "./model";
import { preset, type Scenario } from "./presets";
import { createPRNG } from "./workloadGenerator";

const [, , command, path, reportPath] = process.argv;
if (!path || !["train", "evaluate"].includes(command)) throw new Error("Usage: training.js train MODEL or evaluate MODEL REPORT");
const scenarios: Scenario[] = ["steady", "spike", "outage"];
const baselines: Policy[] = ["no_balancer", "round_robin", "random", "least_connections", "weighted_round_robin", "ppo"];
const seed = 2026;
const iterations = 80;
const epochs = 5;
const clip = 0.2;
const learningRate = 0.15;
const training = { seed, iterations, epochs, clip, learningRate };
const configFor = (scenario: Scenario, workloadSeed: number, policies: Policy[]) => {
  const config = preset(scenario);
  config.workload.seed = workloadSeed;
  config.policies = policies;
  return config;
};

if (command === "train") {
  const model: Model = { format: "loadstream-ppo-linear-v1", version: "ppo-linear-v1-seed2026", weights: [0, 0, 0, 0, 0] };
  const random = createPRNG(seed);
  let baseline = 0;
  for (let iteration = 0; iteration < iterations; iteration++) {
    const decisions: Decision[] = [];
    const config = configFor(scenarios[iteration % scenarios.length], seed + iteration, ["trained_ppo"]);
    const result = simulate(config, model, { random, record: item => decisions.push(item) });
    const outcomes = new Map(result.events.filter(event => event.type === "terminal").map(event => [event.request, event]));
    // Each routing decision receives its own delayed terminal reward.
    const rewards = decisions.map(decision => {
      const event = outcomes.get(decision.request)!;
      return event.outcome === "success" ? 1 - event.latency! / config.workload.timeoutMs : -1;
    });
    if (!decisions.length) continue;
    for (let epoch = 0; epoch < epochs; epoch++) {
      const gradient = model.weights.map(() => 0);
      decisions.forEach((decision, i) => {
        const current = probabilities(model.weights, decision.features);
        const ratio = current[decision.action] / decision.probability;
        const advantage = rewards[i] - baseline;
        if ((advantage > 0 && ratio > 1 + clip) || (advantage < 0 && ratio < 1 - clip)) return;
        gradient.forEach((_, column) => {
          const expectation = current.reduce((sum, probability, action) => sum + probability * decision.features[action][column], 0);
          gradient[column] += advantage * ratio * (decision.features[decision.action][column] - expectation);
        });
      });
      model.weights = model.weights.map((value, column) => value + learningRate * gradient[column] / decisions.length);
    }
    baseline = 0.9 * baseline + 0.1 * rewards.reduce((sum, reward) => sum + reward, 0) / rewards.length;
  }
  writeFileSync(path, JSON.stringify({ ...model, training }, null, 2) + "\n");
} else {
  if (!reportPath) throw new Error("Supply a report output path");
  const model = JSON.parse(readFileSync(path, "utf8")) as Model;
  const benchmarks = scenarios.flatMap(scenario => [801, 802, 803].map(heldOut => {
    const config = configFor(scenario, heldOut, [...baselines, "trained_ppo"]);
    const results = simulate(config, model).results;
    const trained = results.find(row => row.policy === "trained_ppo")!;
    return {
      scenario, config, results: results.map(row => ({ ...row, timeoutRate: row.counts.timeout / config.workload.totalRequests })),
      comparisons: results.filter(row => row !== trained).map(row => {
        const order = trained.successRate - row.successRate || (row.p95 ?? Infinity) - (trained.p95 ?? Infinity) || trained.throughput - row.throughput;
        return { baseline: row.policy, outcome: order > 0 ? "win" : order < 0 ? "loss" : "tie" };
      }),
    };
  }));
  writeFileSync(reportPath, JSON.stringify({ model, benchmarks }, null, 2) + "\n");
}
