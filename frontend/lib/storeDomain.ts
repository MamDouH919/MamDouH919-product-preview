import { backendUrlForHost, isLocalHost } from "./getBackendUrl";

/**
 * Which API a storefront domain belongs to, asked of the platform (server
 * only: PLATFORM_API_URL, read at runtime) so a store on its own domain needs
 * no rebuild. The addresses in getBackendUrl.ts answer when the platform can't.
 */
export type StoreDomain = {
  backendUrl: string;
  /** Set on the www. twin of a store's domain (or the reverse): where to redirect. */
  canonicalHost?: string;
};

type Answer = { apiUrl: string; canonicalHost: string | null };

/** Same pace as the store's languages and settings. */
const TTL_MS = 60_000;
const FAILURE_TTL_MS = 15_000;
const TIMEOUT_MS = 1_500;
/** The host is the visitor's to choose, so the cache must not grow with it. */
const MAX_ENTRIES = 500;
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** `value: null` is a domain the platform doesn't know, or couldn't be asked about. */
const cache = new Map<string, { value: Answer | null; expires: number }>();
const inflight = new Map<string, Promise<Answer | null>>();

async function ask(platform: string, hostname: string): Promise<Answer | null> {
  // A failed ask keeps the last known answer.
  let value = cache.get(hostname)?.value ?? null;
  let ttl = FAILURE_TTL_MS;
  try {
    const res = await fetch(`${platform.replace(/\/+$/, "")}/platform/storefronts/${hostname}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (res.ok) {
      value = (await res.json()) as Answer;
      ttl = TTL_MS;
    } else if (res.status === 404) {
      value = null;
      // Short, so a store just added isn't left waiting.
    }
  } catch {
    // Unreachable or too slow.
  }
  if (!cache.has(hostname) && cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  cache.set(hostname, { value, expires: Date.now() + ttl });
  return value;
}

function refresh(platform: string, hostname: string): Promise<Answer | null> {
  let pending = inflight.get(hostname);
  if (!pending) {
    pending = ask(platform, hostname).finally(() => inflight.delete(hostname));
    inflight.set(hostname, pending);
  }
  return pending;
}

export async function resolveStoreDomain(host?: string | null): Promise<StoreDomain> {
  const hostname = (host ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  const platform = process.env.PLATFORM_API_URL;
  const usable = platform && !process.env.NEXT_PUBLIC_BACKEND_URL && HOSTNAME.test(hostname) && !isLocalHost(hostname);

  let answer: Answer | null = null;
  if (usable) {
    const cached = cache.get(hostname);
    // Past its time, the last answer is used while a fresh one is fetched.
    if (cached && cached.expires <= Date.now()) void refresh(platform, hostname);
    answer = cached ? cached.value : await refresh(platform, hostname);
  }
  if (answer) return { backendUrl: answer.apiUrl, canonicalHost: answer.canonicalHost ?? undefined };
  return { backendUrl: backendUrlForHost(hostname), canonicalHost: FALLBACK_CANONICAL_HOST[hostname] };
}

/** Alias host → canonical host, for when the platform can't be asked. */
const FALLBACK_CANONICAL_HOST: Record<string, string> = {
  "www.nuxi-eg.com": "nuxi-eg.com",
  "www.ayotk.com": "ayotk.com",
};
