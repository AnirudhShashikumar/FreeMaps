"use client";

import { useEffect, useRef, useState } from "react";
import { useMapViewport } from "../hooks/useMapViewport.ts";
import { riderFix, trackingStatus, updatedAgo, type BroadcastMessage, type Connection } from "../lib/broadcast/message.ts";
import { subscribeToRider } from "../lib/broadcast/subscribe.ts";
import type { TrackedLocation } from "../types/location.ts";
import { MapNotice } from "./LocationStatus.tsx";
import { RecenterButton } from "./RecenterButton.tsx";

const labels = {
  waiting: "Waiting for location",
  live: "Live",
  delayed: "Delayed",
  lastKnown: "Last known location",
  stopped: "Transmission stopped",
};
const connectivity = {
  connecting: "Connecting…",
  connected: "",
  disconnected: "Connection interrupted",
  failed: "Realtime unavailable",
};

export function LiveMap() {
  const { container, onFix, clearFix, setCurrent, mapIssue, mapAvailable, following, retryMap, recenter } = useMapViewport();
  const [latest, setLatest] = useState<BroadcastMessage | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [now, setNow] = useState(0);
  const previous = useRef<{ update: string; fix: TrackedLocation } | null>(null);
  const location = latest?.type === "location" ? latest : null;
  const hasFix = location !== null;
  const status = trackingStatus(latest, connection, now);

  useEffect(() => subscribeToRider((message) => {
    setNow(Date.now());
    setLatest(message);
  }, setConnection), []);

  useEffect(() => {
    if (!hasFix) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasFix]);

  useEffect(() => setCurrent(status === "live"), [setCurrent, status]);

  useEffect(() => {
    if (!location) {
      if (previous.current) clearFix();
      previous.current = null;
      return;
    }
    const last = previous.current;
    const fix = riderFix(location, last?.update === location.broadcastId ? last.fix : null);
    previous.current = { update: location.broadcastId, fix };
    onFix(fix);
  }, [clearFix, location, onFix]);

  return (
    <main className="map-screen" aria-label="Smart Helmet live location">
      <div ref={container} className="map-canvas" />
      <div className="statuses">
        <MapNotice issue={mapIssue} retry={retryMap} />
        <div className="rider-status">
          <div className="rider-summary" role="status">
            <span className="rider-signal" data-live={status === "live"} aria-hidden="true" />
            <strong>{labels[status]}</strong>
          </div>
          {location && (
            <div className="rider-details">
              <time dateTime={new Date(location.timestamp).toISOString()}>{updatedAgo(location.timestamp, now)}</time>
              <span>GPS ±{Math.ceil(location.accuracy).toLocaleString()} m</span>
            </div>
          )}
          {connectivity[connection] && <span className="rider-details">{connectivity[connection]}</span>}
        </div>
      </div>
      <RecenterButton label="Recenter on the rider" following={following && hasFix}
        disabled={!mapAvailable || !hasFix} onClick={recenter} />
    </main>
  );
}
