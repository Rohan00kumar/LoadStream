import type { Config, Snapshot } from "./core";

export interface SavedRun {
  id: string;
  date: string;
  config: Config;
  snapshot: Snapshot;
}
const key = "loadstream.history.v1";
export function loadLocal(): SavedRun[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter((item): item is SavedRun =>
      typeof item?.id === "string" && typeof item.date === "string" && item.config?.version === 1 &&
      Array.isArray(item.config.policies) && Array.isArray(item.snapshot?.events) && Array.isArray(item.snapshot.results)) : [];
  } catch { return []; }
}
export function saveLocal(run: SavedRun) {
  localStorage.setItem(key, JSON.stringify([run, ...loadLocal().filter(item => item.id !== run.id)].slice(0, 10)));
}
