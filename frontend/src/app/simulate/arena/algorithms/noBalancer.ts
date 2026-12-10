import { LoadBalancer, ServerRuntimeState } from "./base";
import { AlgorithmType, SimulationRequest } from "../types";

export class NoBalancer implements LoadBalancer {
  readonly algorithmId: AlgorithmType = "no_balancer";

  selectServer(
    _request: SimulationRequest,
    servers: ServerRuntimeState[]
  ): ServerRuntimeState | null {
    const primary = servers[0];
    return primary && primary.server.status !== "offline" && !primary.server.isManualFailed ? primary : null;
  }

  reset(): void {}
}

