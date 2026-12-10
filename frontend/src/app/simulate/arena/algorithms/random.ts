import { LoadBalancer, ServerRuntimeState } from "./base";
import { AlgorithmType, SimulationRequest } from "../types";

import { createPRNG } from "../engine/workloadGenerator";

export class RandomBalancer implements LoadBalancer {
  readonly algorithmId: AlgorithmType = "random";

  private random: () => number;
  constructor(private seed = 42) {
    this.random = createPRNG(seed);
  }

  selectServer(
    _request: SimulationRequest,
    servers: ServerRuntimeState[]
  ): ServerRuntimeState | null {
    const healthyServers = servers.filter(
      (s) => s.server.status !== "offline" && !s.server.isManualFailed
    );

    if (healthyServers.length === 0) return null;

    const idx = Math.floor(this.random() * healthyServers.length);
    return healthyServers[idx];
  }

  reset(): void { this.random = createPRNG(this.seed); }
}
