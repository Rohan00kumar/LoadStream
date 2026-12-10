import { readFileSync } from "node:fs";
import type { Model } from "./model";
import { simulate } from "./core";
import type { Config } from "./core";

async function main() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const config = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Config;
  const modelPath = process.env.LOADSTREAM_MODEL_PATH;
  const model = config.policies.includes("trained_ppo") && modelPath
    ? JSON.parse(readFileSync(modelPath, "utf8")) as Model : undefined;
  if (model && (model.format !== "loadstream-ppo-linear-v1" || !model.version ||
      !Array.isArray(model.weights) || model.weights.length !== 5 ||
      !model.weights.every(value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 100))) {
    throw new Error("Invalid trained model artifact");
  }
  process.stdout.write(JSON.stringify(simulate(config, model)));
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : "Execution failed");
  process.exitCode = 1;
});

