export interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface LocationFix extends Coordinate {
  accuracy: number;
  heading: number | null;
  speed: number | null;
  altitude: number | null;
  timestamp: number;
}

export interface TrackedLocation {
  measurement: LocationFix;
  target: Coordinate;
  jump: boolean;
}

export type LocationCondition =
  | "requesting"
  | "acquiring"
  | "live"
  | "weak"
  | "denied"
  | "unavailable"
  | "timeout"
  | "stale"
  | "unsupported"
  | "insecure";

export interface LocationState {
  condition: LocationCondition;
  hasFix: boolean;
  isCurrent: boolean;
}
