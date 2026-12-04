/**
 * Resolves the tenant backend base URL at runtime.
 *
 * Priority:
 *   1. NEXT_PUBLIC_BACKEND_URL — explicit override (use this for local dev,
 *      where the backend runs on a different port, e.g. http://app.localhost:3055).
 *   2. The platform's answer for this domain (lib/storeDomain.ts). The browser
 *      reads it from the page: <html data-backend-url>.
 *   3. The list below, for when the platform can't be asked. New stores don't
 *      need to be added to it.
 *
 * Leave NEXT_PUBLIC_BACKEND_URL unset in production: it would send every
 * store to one backend.
 */
const api: Record<string, string> = {
  "localhost": "http://localhost:3044",
  "app.localhost": "http://app.localhost:3055",
  "demo.localhost": "http://demo.localhost:3055",
  "ranosh.novaslash.com": "https://api-ranosh.novaslash.com",
  "gravity.novaslash.com": "https://api-gravity.novaslash.com",
  "demo.novaslash.com": "https://api-demo.novaslash.com",
  "mk.novaslash.com": "https://api-mk.novaslash.com",
  "nuxi-eg.com": "https://api.nuxi-eg.com",
  "www.nuxi-eg.com": "https://api.nuxi-eg.com",
  "test-shop.novaslash.com": "https://api-test-shop.novaslash.com",
  "ayotk.com": "https://api.ayotk.com",
  "www.ayotk.com": "https://api.ayotk.com",
}

export function getBackendUrl(): string {
  if (typeof window !== "undefined") {
    return (
      process.env.NEXT_PUBLIC_BACKEND_URL ||
      document.documentElement.dataset.backendUrl ||
      backendUrlForHost(window.location.hostname)
    );
  }

  return process.env.NEXT_PUBLIC_BACKEND_URL ?? "";
}

export const isLocalHost = (hostname: string) =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");

/**
 * The backend for a storefront host (port ignored) as far as this file knows.
 * Server code wants `resolveStoreDomain` (lib/storeDomain.ts), which asks the platform.
 */
export function backendUrlForHost(host?: string | null): string {
  const override = process.env.NEXT_PUBLIC_BACKEND_URL;
  if (override) return override;

  const hostname = host?.split(":")[0].toLowerCase() ?? "";
  if (Object.hasOwn(api, hostname)) return api[hostname];

  // A new store on our own domain needs no entry: x.novaslash.com → api-x.novaslash.com.
  // Only our domain: the host is the visitor's to choose, and the server fetches this URL.
  const store = /^([a-z0-9-]+)\.novaslash\.com$/.exec(hostname)?.[1];
  return store ? `https://api-${store}.novaslash.com` : "";
}

/**
 * A stored image as an absolute URL. Images on R2 are stored as full URLs and
 * are returned as they are; older ones are backend paths ("/uploads/...").
 */
export function withBackend(base: string, path: string): string {
  return /^https?:\/\//i.test(path) ? path : `${base}${path}`;
}

/** An absolute https URL — the only kind of link Merchant Center and crawlers accept for images. */
export function isHttpsUrl(url?: string | null): url is string {
  if (!url) return false
  try {
    return new URL(url).protocol === "https:"
  } catch {
    return false
  }
}

export function getTenantKey(): string {
  if (typeof window !== "undefined") {
    return window.location.hostname ?? "";
  }

  return "";
}
