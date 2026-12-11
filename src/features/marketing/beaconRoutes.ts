/** Written by Hadi's Claude. Which pages load the Cloudflare Web Analytics beacon. */

/** Public Cloudflare Web Analytics site token for planu.mn. Public by design: it is in every page's HTML. */
export const CF_BEACON_TOKEN = "b2e48285a8b04e26aee0bbc6ada9b260";

/**
 * No beacon on sign-in (`/auth/*`, where the callback URL carries `?code=`) or share links (`/share`, whose
 * `#fragment` holds a plan snapshot). Cloudflare documents that it drops query strings but says nothing about
 * fragments, so we keep the beacon off these pages entirely. Saved plans (`/plan/<id>`) stay in: the id is a
 * random UUID, not personal data, and the beacon only sees the path.
 */
export function shouldLoadBeacon(pathname: string | null): boolean {
  if (!pathname) return false;
  return !/^\/(auth|share)(\/|$)/.test(pathname);
}
