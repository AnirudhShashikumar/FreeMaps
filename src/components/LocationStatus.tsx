import type { MapIssue } from "../lib/map-view.ts";
import type { LocationCondition, LocationState } from "../types/location.ts";

const messages: Record<LocationCondition, string> = {
  requesting: "Allow location access to see where you are",
  acquiring: "Acquiring your location…",
  live: "",
  weak: "Waiting for a more accurate location…",
  denied: "Allow location access in your browser settings",
  unavailable: "Location temporarily unavailable",
  timeout: "Location request timed out",
  stale: "Showing last known location",
  unsupported: "This browser cannot share your location",
  insecure: "Open this map over HTTPS to share your location",
};

export function LocationStatus({
  state,
  mapIssue,
  onRetryLocation,
  onRetryMap,
}: {
  state: LocationState;
  mapIssue: MapIssue | null;
  onRetryLocation: () => void;
  onRetryMap: () => void;
}) {
  const retryLocation = ["denied", "unavailable", "timeout", "stale"].includes(state.condition);
  const mapMessage = mapIssue === "webgl" ? "The map needs WebGL 2" : mapIssue ? "Map temporarily unavailable" : "";
  const locationMessage = messages[state.condition];
  return (
    <div className="statuses">
      <div className="sr-only" role="status">{[mapMessage, locationMessage].filter(Boolean).join(". ")}</div>
      <div className="notice" hidden={!mapIssue}>
        <span aria-hidden="true">{mapMessage}</span>
        <button type="button" aria-label="Retry loading the map" onClick={onRetryMap}>Retry</button>
      </div>
      <div className="notice" hidden={state.condition === "live"}>
        <span aria-hidden="true">{locationMessage}</span>
        {retryLocation && (
          <button type="button" aria-label="Retry finding my location" onClick={onRetryLocation}>
            Retry
          </button>
        )}
      </div>
    </div>
  );
}
