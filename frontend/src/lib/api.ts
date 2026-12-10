const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export function apiUrl(path: string) {
  return new URL(path, API_BASE_URL).href;
}

export function apiRequest(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  const timeout = AbortSignal.timeout(15000);
  return fetch(apiUrl(path), {
    ...options, headers, cache: "no-store",
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
}

export async function checkBackendHealth(): Promise<HealthResponse> {
  const response = await apiRequest("/api/health");
  if (!response.ok) throw new Error("Backend response " + response.status);
  return response.json();
}
