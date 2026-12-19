import type { LocationCondition, LocationState, TrackedLocation } from "../types/location.ts";
import { isFresh, LocationFilter, readPosition, STALE_AFTER_MS } from "./location-filter.ts";

const WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 15_000,
};

export const INITIAL_LOCATION_STATE: LocationState = {
  condition: "requesting",
  hasFix: false,
  isCurrent: false,
};

type TrackerWindow = Pick<Window, "isSecureContext" | "setTimeout" | "clearTimeout" |
  "addEventListener" | "removeEventListener"> & {
  navigator: Partial<Pick<Navigator, "geolocation" | "permissions">>;
};

export class LocationTracker {
  private readonly filter = new LocationFilter();
  private watchId: number | null = null;
  private session = 0;
  private staleTimer: number | null = null;
  private startTimer: number | null = null;
  private permission: PermissionStatus | null = null;
  private state = INITIAL_LOCATION_STATE;
  private lastFix: TrackedLocation | null = null;
  private active = false;
  private pageHidden = false;
  private readonly browser: TrackerWindow;
  private readonly document: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  private readonly onState: (state: LocationState) => void;
  private readonly onFix: (position: TrackedLocation) => void;
  private readonly now: () => number;

  constructor(
    browser: TrackerWindow,
    document: LocationTracker["document"],
    onState: LocationTracker["onState"],
    onFix: LocationTracker["onFix"],
    now = Date.now,
  ) {
    this.browser = browser;
    this.document = document;
    this.onState = onState;
    this.onFix = onFix;
    this.now = now;
  }

  start() {
    if (this.active) return;
    if (!this.browser.isSecureContext) {
      this.setState("insecure");
      return;
    }
    if (!this.browser.navigator.geolocation) {
      this.setState("unsupported");
      return;
    }

    this.active = true;
    this.document.addEventListener("visibilitychange", this.onVisibility);
    this.browser.addEventListener("pagehide", this.onPageHide);
    this.browser.addEventListener("pageshow", this.onPageShow);

    // React's development remount can cancel this before requesting permission.
    this.startTimer = this.browser.setTimeout(() => {
      this.startTimer = null;
      if (!this.active) return;
      void this.observePermission();
      this.resume();
    }, 0);
  }

  retry() {
    if (!this.active || !this.isVisible()) return;
    this.closeWatch();
    if (!this.lastFix) this.setState(this.permission?.state === "granted" ? "acquiring" : "requesting");
    this.openWatch();
  }

  dispose() {
    this.active = false;
    if (this.startTimer !== null) this.browser.clearTimeout(this.startTimer);
    this.startTimer = null;
    this.closeWatch();
    this.clearStaleTimer();
    this.permission?.removeEventListener("change", this.onPermission);
    this.permission = null;
    this.document.removeEventListener("visibilitychange", this.onVisibility);
    this.browser.removeEventListener("pagehide", this.onPageHide);
    this.browser.removeEventListener("pageshow", this.onPageShow);
  }

  private async observePermission() {
    try {
      const permission = await this.browser.navigator.permissions?.query({ name: "geolocation" });
      if (!this.active || !permission) return;
      this.permission = permission;
      permission.addEventListener("change", this.onPermission);
      this.onPermission();
    } catch {
      // Some browsers expose Permissions without supporting this descriptor.
    }
  }

  private onPermission = (change?: Event) => {
    if (this.permission?.state === "denied") {
      this.closeWatch();
      this.clearStaleTimer();
      this.setState("denied");
    } else if (this.permission?.state === "granted") {
      // A permission query can resolve after the watcher has already reported denial.
      if (this.state.condition === "denied" && !change) return;
      if (!this.lastFix && (change || this.state.condition === "requesting")) this.setState("acquiring");
      this.resume();
    }
  };

  private isVisible() {
    return !this.pageHidden && this.document.visibilityState === "visible";
  }

  private onVisibility = () => {
    if (this.isVisible()) this.resume();
    else this.pause();
  };

  private onPageHide = () => {
    this.pageHidden = true;
    this.pause();
  };

  private onPageShow = () => {
    this.pageHidden = false;
    this.onVisibility();
  };

  private pause() {
    this.closeWatch();
    this.clearStaleTimer();
  }

  private resume() {
    if (!this.active || !this.isVisible() || this.startTimer !== null) return;
    if (this.permission?.state === "denied") {
      this.setState("denied");
      return;
    }
    if (this.lastFix && !isFresh(this.lastFix.measurement.timestamp, this.now())) {
      this.setState("stale");
    } else if (this.state.isCurrent) {
      this.scheduleExpiry();
    }
    this.openWatch();
  }

  private openWatch() {
    if (this.watchId !== null) return;
    const geolocation = this.browser.navigator.geolocation;
    if (!geolocation) return;
    const session = ++this.session;
    try {
      const watchId = geolocation.watchPosition(
        (position) => {
          if (session !== this.session || !this.active || !this.isVisible()) return;
          const fix = this.filter.add(readPosition(position), this.now());
          if (!fix) return;
          this.lastFix = fix;
          this.onFix(fix);
          this.setState(fix.measurement.accuracy > 65 ? "weak" : "live", true);
          this.scheduleExpiry();
        },
        (error) => {
          if (session !== this.session || !this.active || !this.isVisible()) return;
          if (error.code === 1) {
            this.closeWatch();
            this.clearStaleTimer();
            this.setState("denied");
          } else {
            this.setState(error.code === 3 ? "timeout" : "unavailable");
          }
        },
        WATCH_OPTIONS,
      );
      if (session === this.session) this.watchId = watchId;
      else geolocation.clearWatch(watchId);
    } catch {
      this.setState("unavailable");
    }
  }

  private closeWatch() {
    this.session += 1;
    if (this.watchId !== null) this.browser.navigator.geolocation?.clearWatch(this.watchId);
    this.watchId = null;
  }

  private scheduleExpiry() {
    this.clearStaleTimer();
    if (!this.lastFix) return;
    const remaining = this.lastFix.measurement.timestamp + STALE_AFTER_MS - this.now();
    this.staleTimer = this.browser.setTimeout(() => {
      this.staleTimer = null;
      if (this.state.condition !== "denied") this.setState("stale");
    }, Math.max(0, remaining));
  }

  private clearStaleTimer() {
    if (this.staleTimer !== null) this.browser.clearTimeout(this.staleTimer);
    this.staleTimer = null;
  }

  private setState(condition: LocationCondition, isCurrent = false) {
    const hasFix = this.lastFix !== null;
    if (this.state.condition === condition && this.state.hasFix === hasFix &&
        this.state.isCurrent === isCurrent) return;
    this.state = { condition, isCurrent, hasFix };
    this.onState(this.state);
  }
}
