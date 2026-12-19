import type { MapIssue } from "../lib/map-view.ts";

export function MapNotice({ issue, retry }: { issue: MapIssue | null; retry: () => void }) {
  if (!issue) return null;
  return (
    <div className="notice">
      <span role="status">{issue === "webgl" ? "The map needs WebGL 2" : "Map temporarily unavailable"}</span>
      <button type="button" aria-label="Retry loading the map" onClick={retry}>Retry</button>
    </div>
  );
}
