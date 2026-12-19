"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMapViewport } from "../hooks/useMapViewport.ts";
import { INITIAL_LOCATION_STATE } from "../lib/geolocation.ts";
import type { Connection } from "../lib/broadcast/message.ts";
import type { Transmitter } from "../lib/broadcast/transmit.ts";
import type { LocationCondition } from "../types/location.ts";
import { MapNotice } from "./LocationStatus.tsx";
import { RecenterButton } from "./RecenterButton.tsx";

const gpsLabels: Record<LocationCondition, string> = {
  requesting: "Allow location access to transmit",
  acquiring: "Acquiring GPS…",
  weak: "GPS accuracy is limited",
  live: "",
  denied: "Allow location access in browser settings",
  unavailable: "GPS temporarily unavailable",
  timeout: "GPS acquisition timed out",
  stale: "Waiting for a fresh GPS fix",
  unsupported: "This browser cannot share location",
  insecure: "Open this page over HTTPS to share location",
};

export function TransmitterMap() {
  const { container, onFix, clearFix, setCurrent, mapIssue, mapAvailable, following, retryMap, recenter } = useMapViewport();
  const controller = useRef<Transmitter | null>(null);
  const lifetime = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const [status, setStatus] = useState<"idle" | "starting" | "active" | "stopping">("idle");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [fallback, setFallback] = useState("");
  const [connection, setConnection] = useState<Connection>("connecting");
  const [gps, setGps] = useState(INITIAL_LOCATION_STATE);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [sent, setSent] = useState<number | null>(null);

  useEffect(() => () => {
    lifetime.current?.abort();
    void controller.current?.stop(false);
  }, []);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || controller.current) return;
    lock.current = true;
    const active = new AbortController();
    lifetime.current = active;
    setStatus("starting");
    setNotice("");
    setGps(INITIAL_LOCATION_STATE);
    setConnection("connecting");
    setAccuracy(null);
    setSent(null);
    try {
      const { openTransmitter } = await import("../lib/broadcast/transmit.ts");
      controller.current = await openTransmitter(code.trim(), active.signal, {
        gps: (state) => { setGps(state); setCurrent(state.isCurrent); },
        fix: (fix) => { onFix(fix); setAccuracy(fix.measurement.accuracy); },
        sent: (timestamp) => { setSent(timestamp); setConnection("connected"); },
        connection: setConnection,
      });
      setCode("");
      setStatus("active");
    } catch (error) {
      if (!active.signal.aborted) {
        setNotice(error instanceof Error && error.name !== "AbortError" ? error.message : "Transmitter connection timed out.");
        setStatus("idle");
      }
    } finally {
      lock.current = false;
    }
  }

  async function stop() {
    const current = controller.current;
    if (!current || lock.current) return;
    lock.current = true;
    setStatus("stopping");
    lifetime.current?.abort();
    const delivered = await current.stop(true);
    controller.current = null;
    clearFix();
    setAccuracy(null);
    setGps(INITIAL_LOCATION_STATE);
    setNotice(delivered ? "Transmission stopped." : "Transmission stopped on this phone. Viewers may see the last known location.");
    setStatus("idle");
    lock.current = false;
  }

  async function copy() {
    const url = new URL("/", window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied("Viewing link copied.");
      setFallback("");
    } catch {
      setCopied("");
      setFallback(url);
    }
  }

  const connectionText = {
    connecting: "Connecting…",
    connected: sent ? "Transmitting" : "Connected · waiting to send GPS",
    disconnected: "Connection interrupted · reconnecting",
    failed: "Publishing unavailable",
  };
  const statusText = status === "starting" ? "Checking access…" : status === "stopping" ? "Stopping…" :
    status === "active" ? connectionText[connection] : notice || "Ready to transmit";

  return (
    <main className="map-screen" aria-label="Smart Helmet transmitter">
      <div ref={container} className="map-canvas" />
      <div className="statuses">
        <MapNotice issue={mapIssue} retry={retryMap} />
        <div className="rider-status transmitter">
          <strong role="status">{statusText}</strong>
          {status === "idle" || status === "starting" ? (
            <form onSubmit={start}>
              <label htmlFor="transmitter-code">Transmitter access code</label>
              <input id="transmitter-code" type="password" autoComplete="off" required
                value={code} onChange={(event) => setCode(event.target.value)} disabled={status === "starting"} />
              <button type="submit" disabled={status === "starting"}>Start Transmitting</button>
            </form>
          ) : (
            <>
              {gpsLabels[gps.condition] && <span role="status">{gpsLabels[gps.condition]}</span>}
              {["denied", "timeout", "unavailable", "stale"].includes(gps.condition) &&
                <button type="button" onClick={() => controller.current?.retryGps()}>Retry GPS</button>}
              <button type="button" onClick={stop} disabled={status === "stopping"}>Stop Transmitting</button>
            </>
          )}
          {accuracy !== null && <span className="rider-details">GPS ±{Math.ceil(accuracy).toLocaleString()} m</span>}
          {sent && <span className="rider-details">Last sent <time dateTime={new Date(sent).toISOString()}>
            {new Date(sent).toLocaleTimeString()}</time></span>}
          <button type="button" onClick={copy}>Copy Viewing Link</button>
          {copied && <span role="status">{copied}</span>}
          {fallback && <input aria-label="Viewing link" value={fallback} readOnly onFocus={(event) => event.target.select()} />}
          <p>Anyone with the viewing link can see your shared location.</p>
        </div>
      </div>
      <RecenterButton following={following && gps.hasFix} disabled={!mapAvailable || !gps.hasFix} onClick={recenter} />
    </main>
  );
}
