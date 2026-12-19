import {
  AttributionControl,
  getVersion,
  GPUInitializationError,
  Map as LibreMap,
  setWorkerUrl,
  type MapSourceDataEvent,
} from "maplibre-gl";
import type { TrackedLocation } from "../types/location.ts";
import { createFollowCamera } from "./follow-camera.ts";
import type { FollowMode } from "./follow-mode.ts";
import { createLocationOverlay } from "./location-overlay.ts";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
export type MapIssue = "network" | "webgl";
export type MapView = ReturnType<typeof createMapView>;
type Viewport = { center: [number, number]; zoom: number; bearing: number; pitch: number };

export function createMapView(
  container: HTMLElement,
  mode: FollowMode,
  onFollowChange: (following: boolean) => void,
  onIssue: (issue: MapIssue | null) => void,
  viewport?: Viewport,
) {
  setWorkerUrl(`/maplibre/maplibre-gl-worker.mjs?v=${getVersion()}`);
  const map = new LibreMap({
    container,
    style: LIBERTY,
    attributionControl: false,
    center: viewport?.center ?? [0, 20],
    zoom: viewport?.zoom ?? 1.8,
    bearing: viewport?.bearing ?? 0,
    pitch: viewport?.pitch ?? 0,
    maxPitch: 60,
    refreshExpiredTiles: false,
  });
  map.getCanvas().setAttribute("aria-label", "Interactive location map");
  map.addControl(new AttributionControl(), "bottom-left");

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const camera = createFollowCamera(map, mode, motion, onFollowChange);
  let contextLost = false;
  let styleReady = false;
  let lastFix: TrackedLocation | null = null;
  const overlay = createLocationOverlay(map, motion, (point) => {
    if (styleReady) camera.follow(point);
  });
  const initialTimer = window.setTimeout(() => onIssue("network"), 15_000);
  let errorTimer: number | undefined;

  function onStyleLoad() {
    contextLost = false;
    styleReady = true;
    onIssue(null);
    overlay.addLayers();
    if (lastFix) camera.frame(lastFix);
  }

  function onSourceData(event: MapSourceDataEvent) {
    if (contextLost || !event.tile || !["openmaptiles", "ne2_shaded"].includes(event.sourceId)) return;
    window.clearTimeout(initialTimer);
    window.clearTimeout(errorTimer);
    errorTimer = undefined;
    onIssue(null);
  }

  function onMapError() {
    if (contextLost || errorTimer !== undefined) return;
    errorTimer = window.setTimeout(() => {
      errorTimer = undefined;
      onIssue("network");
    }, styleReady ? 1_600 : 500);
  }

  function onContextLost() {
    contextLost = true;
    styleReady = false;
    window.clearTimeout(initialTimer);
    window.clearTimeout(errorTimer);
    errorTimer = undefined;
    onIssue("webgl");
  }

  map.on("style.load", onStyleLoad);
  map.on("sourcedata", onSourceData);
  map.on("error", onMapError);
  map.on("webglcontextlost", onContextLost);

  return {
    update(fix: TrackedLocation) {
      lastFix = fix;
      if (styleReady) camera.frame(fix);
      overlay.update(fix);
    },
    setCurrent: overlay.setCurrent,
    clear() {
      lastFix = null;
      camera.clear();
      overlay.clear();
    },
    recenter(fix: TrackedLocation) {
      camera.recenter(fix);
    },
    viewport(): Viewport {
      const center = map.getCenter();
      return {
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      };
    },
    dispose() {
      window.clearTimeout(initialTimer);
      window.clearTimeout(errorTimer);
      camera.dispose();
      overlay.dispose();
      map.remove();
    },
  };
}

export function getMapIssue(error: unknown): MapIssue {
  return error instanceof GPUInitializationError ? "webgl" : "network";
}
