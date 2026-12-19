import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

export default {
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: root,
  turbopack: { root },
  async headers() {
    const sensitive = [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ];
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/",
        headers: [{ key: "Permissions-Policy", value: "geolocation=()" }],
      },
      { source: "/api/ably/token", headers: sensitive },
      { source: "/transmit", headers: [{ key: "Permissions-Policy", value: "geolocation=(self), screen-wake-lock=(self)" }] },
    ];
  },
} satisfies NextConfig;
