export const VERSION = "0.14.0";
/** The release that last changed rules or call tracing. Saved references stay valid until this moves. */
export const RULE_SET = "0.5.0";
export const severity = ["high", "medium", "low"] as const;
export type Severity = typeof severity[number];
export const domains = ["cpu", "memory", "network", "physics", "render", "storage", "ui"] as const;
export type Domain = typeof domains[number];
export type Side = "client" | "server" | "module" | "scene";
export interface Finding {
  file: string;
  line: number;
  rule: string;
  side: Side;
  context: string;
  via?: string;
  fn?: string;
  potential?: boolean;
  callers?: { via: string; trigger: string; side: Side; entry: number }[];
  /** Scan-local callback identity, even when two callbacks share a source line. */
  entry?: number;
  originSide?: Side;
}
/** A loop that waits a known time between rounds. */
export interface Timer {
  file: string;
  line: number;
  side: Side;
  /** Seconds between rounds, without the work itself. */
  every: number;
  /** False when a branch or an inner loop can add waiting time. */
  sure: boolean;
  work: { rule: string; file: string; line: number }[];
}
export interface Scene {
  file: string;
  instances: number;
  parts: number;
  unanchored: number;
  shadows: number;
  emitters: number;
  particlesPerSecond: number;
  lights: number;
  scripts: number;
  translucent: number;
  invisibleColliders: number;
}
export interface Scan {
  revision?: string;
  /** Set when the scripts came from an open Studio place. */
  studio?: { name: string; placeId?: number; reason: string };
  version: string;
  embedded: boolean;
  embeddedRead: number;
  scripts: number;
  bytes: number;
  skipped: number;
  reused: number;
  partial: boolean;
  warnings: string[];
  frequencyNotes?: string[];
  timers?: Timer[];
  mapped: number;
  scenes: Scene[];
  findings: Finding[];
}
export interface Result {
  text: string;
  data: unknown;
  hold?: boolean;
}
