"use client";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { CF_BEACON_TOKEN, shouldLoadBeacon } from "./beaconRoutes";

/** Written by Hadi's Claude. Cloudflare Web Analytics; Cloudflare's auto-injection does not reach Worker responses. */
export function CloudflareBeacon() {
  if (!shouldLoadBeacon(usePathname())) return null;
  return (
    <Script
      defer
      strategy="afterInteractive"
      src="https://static.cloudflareinsights.com/beacon.min.js"
      data-cf-beacon={JSON.stringify({ token: CF_BEACON_TOKEN })}
    />
  );
}
