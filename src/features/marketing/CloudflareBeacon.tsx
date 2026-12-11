"use client";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { CF_BEACON_TOKEN, shouldLoadBeacon } from "./beaconRoutes";

/** Written by Hadi's Claude. Cloudflare Web Analytics. The zone's automatic injection must stay off (JS-snippet
 * installation): it would add a second beacon to every page, `/auth` and `/share` included. See docs/agent/cloudflare.md. */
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
