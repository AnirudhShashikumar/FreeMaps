import { z } from "zod";
import { distanceMeters, interpolateCoordinate } from "../geo.ts";
import type { TrackedLocation } from "../../types/location.ts";

export const CHANNEL = "smart-helmet-live-location";
export const EVENT = "location-update";
export const DEVICE = "helmet-demo-device";
export const DELAYED_MS = 5_000;
export const STALE_MS = 15_000;
const MAX_REWIND_AGE = 180_000;
const CLOCK_TOLERANCE = 30_000;

const header = {
  deviceId: z.literal(DEVICE),
  broadcastId: z.uuid(),
  startedAt: z.number().int().positive(),
  timestamp: z.number().int().positive(),
  sequence: z.number().int().positive(),
};
const location = z.strictObject({
  ...header,
  type: z.literal("location"),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative(),
  speed: z.number().nonnegative().nullable(),
  heading: z.number().min(0).lt(360).nullable(),
});
const message = z.discriminatedUnion("type", [location, z.strictObject({ ...header, type: z.literal("stopped") })]);
export type BroadcastMessage = z.infer<typeof message>;
export type LocationUpdate = z.infer<typeof location>;
export type Connection = "connecting" | "connected" | "disconnected" | "failed";

export function acceptMessage(data: unknown, previous: BroadcastMessage | null, now: number): BroadcastMessage | null {
  const parsed = message.safeParse(data);
  if (!parsed.success) return null;
  const next = parsed.data;
  if (next.timestamp > now + CLOCK_TOLERANCE || next.timestamp < now - MAX_REWIND_AGE ||
      next.startedAt > next.timestamp + CLOCK_TOLERANCE) return null;
  if (previous) {
    if (previous.broadcastId === next.broadcastId) {
      if (next.startedAt !== previous.startedAt || previous.type === "stopped" ||
          next.sequence <= previous.sequence ||
          (next.type === "location" && next.timestamp <= previous.timestamp)) return null;
    } else if (next.startedAt <= previous.startedAt ||
        (next.type === "location" && next.timestamp <= previous.timestamp)) return null;
  }
  return next;
}

export function trackingStatus(latest: BroadcastMessage | null, connection: Connection, now: number) {
  if (!latest) return "waiting";
  if (latest.type === "stopped") return "stopped";
  const age = now - latest.timestamp;
  if (connection !== "connected" || age >= STALE_MS) return "lastKnown";
  return age >= DELAYED_MS ? "delayed" : "live";
}

export function riderFix(update: LocationUpdate, previous: TrackedLocation | null): TrackedLocation {
  const { latitude, longitude, timestamp, accuracy, speed, heading } = update;
  const measurement = { latitude, longitude, timestamp, accuracy, speed, heading, altitude: null };
  if (!previous) return { measurement, target: measurement, jump: false };
  const shift = distanceMeters(previous.target, measurement);
  const uncertainty = Math.min(accuracy, previous.measurement.accuracy);
  const stationary = (speed ?? 0) < 0.7 && shift < uncertainty / 2;
  return {
    measurement,
    target: stationary ? interpolateCoordinate(previous.target, measurement, 0.25) : measurement,
    jump: shift > 160,
  };
}

export function updatedAgo(timestamp: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 1) return "Updated just now";
  if (seconds < 60) return `Updated ${seconds}s ago`;
  return `Updated ${Math.floor(seconds / 60)}m ago`;
}
