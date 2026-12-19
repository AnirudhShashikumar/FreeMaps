import type { LocationFix, TrackedLocation } from "../types/location.ts";
import { distanceMeters, interpolateCoordinate, isCoordinate } from "./geo.ts";

export const STALE_AFTER_MS = 25_000;
const FUTURE_TOLERANCE_MS = 5_000;
const MAX_EXPECTED_SPEED = 85; // m/s, with room above ordinary road and rail speeds.

export function readPosition(position: GeolocationPosition): LocationFix {
  const { latitude, longitude, accuracy, altitude, heading, speed } = position.coords;
  return {
    latitude,
    longitude,
    accuracy,
    altitude: Number.isFinite(altitude) ? altitude : null,
    heading: heading !== null && heading >= 0 && heading < 360 ? heading : null,
    speed: speed !== null && Number.isFinite(speed) && speed >= 0 ? speed : null,
    timestamp: position.timestamp,
  };
}

export function isFresh(timestamp: number, now: number): boolean {
  return timestamp > 0 && timestamp <= now + FUTURE_TOLERANCE_MS && now - timestamp < STALE_AFTER_MS;
}

export class LocationFilter {
  private latestMeasurement: LocationFix | null = null;
  private accepted: TrackedLocation | null = null;
  private candidate: LocationFix | null = null;

  add(measurement: LocationFix, now: number): TrackedLocation | null {
    if (
      !isCoordinate(measurement) ||
      !Number.isFinite(measurement.accuracy) ||
      measurement.accuracy < 0 ||
      !isFresh(measurement.timestamp, now) ||
      (this.latestMeasurement && measurement.timestamp <= this.latestMeasurement.timestamp)
    ) {
      return null;
    }
    this.latestMeasurement = measurement;

    const previous = this.accepted;
    if (!previous) return this.accept(measurement, measurement, false);

    const before = previous.measurement;
    const seconds = (measurement.timestamp - before.timestamp) / 1000;
    const step = distanceMeters(before, measurement);
    const offset = distanceMeters(previous.target, measurement);
    const uncertainty = before.accuracy + measurement.accuracy;
    const betterFix = measurement.accuracy < before.accuracy * 0.45;

    // An almost immediate relocation should agree with a second reading. Also
    // quarantine very imprecise jumps away from a previously precise fix.
    const beyondPlausibleTravel = step - uncertainty > Math.max(35, seconds * MAX_EXPECTED_SPEED);
    const abruptLossOfPrecision =
      measurement.accuracy > Math.max(65, before.accuracy * 3) &&
      offset > Math.max(35, before.accuracy + seconds * 15) &&
      seconds < 12;

    if (beyondPlausibleTravel || abruptLossOfPrecision) {
      const candidate = this.candidate;
      this.candidate = measurement;
      if (candidate) {
        const gap = (measurement.timestamp - candidate.timestamp) / 1000;
        const consistency = Math.max(20, Math.min(candidate.accuracy, measurement.accuracy) * 1.5);
        if (gap <= 15 && distanceMeters(candidate, measurement) <= consistency + gap * 20) {
          return this.accept(measurement, measurement, true);
        }
      }
      return null;
    }

    if (seconds * 1000 >= STALE_AFTER_MS || (betterFix && offset > measurement.accuracy)) {
      return this.accept(measurement, measurement, offset > 100);
    }

    const accuracy = Math.max(1, Math.min(before.accuracy, measurement.accuracy));
    const reportedTravel = (measurement.speed ?? 0) * Math.min(seconds, 3);
    const movement = offset > Math.max(2.5, accuracy * 0.55) || reportedTravel > 0.7;
    const gain = movement ? 0.88 : 0.16;
    // Keep the rendered position inside the new fix's uncertainty, even at low gain.
    const minimumGain = offset > 0 ? 1 - measurement.accuracy / offset : 0;
    const target = interpolateCoordinate(previous.target, measurement, Math.max(gain, minimumGain));
    return this.accept(measurement, target, offset > 160);
  }

  private accept(measurement: LocationFix, target: TrackedLocation["target"], jump: boolean) {
    this.candidate = null;
    this.accepted = { measurement, target, jump };
    return this.accepted;
  }
}
