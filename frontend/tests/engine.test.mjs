import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { simulate } = require("../.benchmark/engine/core.js");
const { preset } = require("../.benchmark/engine/presets.js");

function fixture(deadline = 500) {
  const config = preset("steady");
  config.policies = ["no_balancer"];
  config.servers = [{ ...config.servers[0], maxConcurrent: 1, cpuCores: 4, baseLatencyMs: 2 }];
  config.workload = { ...config.workload, totalRequests: 2, requestsPerSecond: 1000, complexity: "heavy", timeoutMs: deadline };
  return config;
}

test("the arrival deadline expires during active service and while queued", () => {
  const result = simulate(fixture(2));
  assert.deepEqual(result.results[0].counts, { success: 0, timeout: 2, overloaded: 0, server_failed: 0 });
  assert.equal(result.results[0].median, null);
  for (const event of result.events.filter(event => event.type === "terminal")) assert.equal(event.latency, 2);
});

test("a completion wins a tie with the deadline", () => {
  const config = fixture();
  config.workload.totalRequests = 1;
  const terminal = simulate(config).events.find(event => event.type === "terminal");
  config.workload.timeoutMs = terminal.latency;
  assert.equal(simulate(config).results[0].counts.success, 1);
});

test("queued service releases the active slot and keeps the queue wait", () => {
  const result = simulate(fixture());
  const terminals = result.events.filter(event => event.type === "terminal");
  assert.equal(terminals.length, 2);
  assert.equal(terminals[1].outcome, "success");
  assert.ok(terminals[1].queueWait > 0);
  assert.ok(terminals[1].serviceTime > 0);
});

test("failure terminates active and queued work; primary never fails over", () => {
  const config = fixture();
  config.incidents = [{ time: 10, type: "failure", server: config.primary }];
  config.servers.push(preset("steady").servers[1]);
  const result = simulate(config);
  assert.equal(result.results[0].counts.server_failed, 2);
  assert.equal(result.events.filter(event => event.type === "terminal" && event.time === 10).length, 2);
  config.incidents[0].time = 0;
  assert.equal(simulate(config).results[0].counts.server_failed, 2);
});

test("selected policies see identical arrivals and account for every request", () => {
  const config = preset("spike");
  config.policies.push("random", "ppo");
  config.workload.seed = 0;
  const snapshot = simulate(config);
  assert.deepEqual(snapshot, simulate(config));
  const arrivals = policy => snapshot.events.filter(event => event.type === "arrival" && event.policy === policy).map(event => event.time);
  for (const row of snapshot.results) {
    assert.equal(Object.values(row.counts).reduce((a, b) => a + b, 0), config.workload.totalRequests);
    assert.deepEqual(arrivals(row.policy), arrivals(config.policies[0]));
  }
  const cli = spawnSync(process.execPath, [".benchmark/engine/cli.js"], { input: JSON.stringify(config), encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), JSON.parse(JSON.stringify(snapshot)));
});

test("trained inference masks unavailable nodes and records the loaded version", () => {
  const config = preset("outage");
  config.policies = ["trained_ppo"];
  config.servers[0].status = "offline";
  config.incidents = [];
  const model = { format: "loadstream-ppo-linear-v1", version: "test-model", weights: [0, -2, -3, -4, -5] };
  assert.throws(() => simulate(config), /compatible trained model/);
  const output = simulate(config, model);
  const routes = output.events.filter(event => event.type === "route");
  assert.ok(routes.length);
  assert.ok(routes.every(event => event.server !== config.servers[0].id && event.modelVersion === model.version));
});
