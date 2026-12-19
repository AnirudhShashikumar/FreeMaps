import { Marker, type GeoJSONSource, type Map as LibreMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import type { Coordinate, TrackedLocation } from "../types/location.ts";
import { accuracyArea, distanceMeters, interpolateCoordinate } from "./geo.ts";

const AREA = "freemaps-accuracy";
const EMPTY_AREA: FeatureCollection = { type: "FeatureCollection", features: [] };
const BLUE = "#1878f3";
const SLATE = "#687789";

export function createLocationOverlay(
  map: LibreMap,
  motion: MediaQueryList,
  onFrame: (position: Coordinate) => void,
) {
  let frame: number | null = null;
  let current = false;
  let marker: Marker | null = null;
  let fix: TrackedLocation | null = null;
  let rendered: Coordinate | null = null;
  let areaCenter: Coordinate | null = null;
  let lastAreaUpdate = -Infinity;
  let drawnAccuracy: number | null = null;
  const dot = document.createElement("div");
  dot.className = "location-dot";
  dot.setAttribute("aria-hidden", "true");

  function setCurrent(value: boolean) {
    if (dot.dataset.current === String(value)) return;
    current = value;
    dot.dataset.current = String(current);
    if (!map.getLayer(AREA)) return;
    map.setPaintProperty(AREA, "fill-color", current ? BLUE : SLATE);
  }

  function draw(position: Coordinate, area: Coordinate, accuracy: number, force = false) {
    if (!marker) {
      marker = new Marker({ element: dot, anchor: "center", subpixelPositioning: true })
        .setLngLat([position.longitude, position.latitude])
        .addTo(map);
    } else if (!rendered || distanceMeters(rendered, position) >= 0.001) {
      marker.setLngLat([position.longitude, position.latitude]);
    }

    rendered = position;
    const now = performance.now();
    const changed = drawnAccuracy !== accuracy || !areaCenter || distanceMeters(areaCenter, area) > 0.2;
    const source = map.getSource<GeoJSONSource>(AREA);
    if (source && (force || (changed && now - lastAreaUpdate >= 32))) {
      source.setData(accuracy > 0 ? accuracyArea(area, accuracy) : EMPTY_AREA);
      areaCenter = area;
      drawnAccuracy = accuracy;
      lastAreaUpdate = now;
    }
    onFrame(position);
  }

  function update(next: TrackedLocation) {
    const previous = fix;
    fix = next;
    stop();
    const from = rendered;
    const startArea = areaCenter ?? previous?.measurement ?? next.measurement;
    const { target, measurement } = next;
    const accuracy = measurement.accuracy;

    if (!from || motion.matches || next.jump || !previous) {
      draw(target, measurement, accuracy, true);
      return;
    }

    const displacement = distanceMeters(from, target);
    if (displacement < 0.15 && distanceMeters(startArea, measurement) < 0.2) {
      if (drawnAccuracy !== accuracy) draw(target, measurement, accuracy, true);
      return;
    }

    const interval = measurement.timestamp - previous.measurement.timestamp;
    const duration = Math.max(75, Math.min(280, interval * 0.35, 135 + displacement * 9));
    const started = performance.now();
    const startPosition = from;

    function animate(now: number) {
      const progress = Math.max(0, Math.min(1, (now - started) / duration));
      const eased = 1 - (1 - progress) ** 2;
      draw(
        interpolateCoordinate(startPosition, target, eased),
        interpolateCoordinate(startArea, measurement, eased),
        accuracy,
        progress === 1,
      );
      frame = progress < 1 ? requestAnimationFrame(animate) : null;
    }

    frame = requestAnimationFrame(animate);
  }

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function addLayers() {
    if (map.getSource(AREA)) return;
    map.addSource(AREA, { type: "geojson", data: EMPTY_AREA, tolerance: 0, maxzoom: 18 });
    map.addLayer({
      id: AREA,
      type: "fill",
      source: AREA,
      paint: {
        "fill-color": current ? BLUE : SLATE,
        "fill-opacity": 0.15,
      },
    });
    if (fix) draw(fix.target, fix.measurement, fix.measurement.accuracy, true);
  }

  function finishMotion() {
    if (motion.matches && fix && frame !== null) {
      stop();
      draw(fix.target, fix.measurement, fix.measurement.accuracy, true);
    }
  }

  motion.addEventListener("change", finishMotion);
  setCurrent(false);

  return {
    addLayers,
    setCurrent,
    update,
    clear() {
      stop();
      marker?.remove();
      marker = null;
      fix = null;
      rendered = null;
      areaCenter = null;
      drawnAccuracy = null;
      map.getSource<GeoJSONSource>(AREA)?.setData(EMPTY_AREA);
    },
    dispose() {
      stop();
      motion.removeEventListener("change", finishMotion);
      marker?.remove();
    },
  };
}
