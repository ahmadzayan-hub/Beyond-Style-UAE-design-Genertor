/** Deliberately small, versioned storefront protocol. Never carry design,
 * account, session or staff data across the frame boundary. */
export const SHOPIFY_PARENT_ORIGINS = [
  "https://beyondstyle.ae",
  "https://www.beyondstyle.ae",
  "https://1jd1cv-mr.myshopify.com",
] as const;

export const EMBED_VERSION = 1;
export const EMBED_MIN_HEIGHT = 480;
export const EMBED_MAX_HEIGHT = 2400;

export type ParentOrigin = typeof SHOPIFY_PARENT_ORIGINS[number];
export type EmbedChannel = { origin: ParentOrigin; channel: string };
export type EmbedStatusType = "beyondstyle:embed:ready" | "beyondstyle:embed:unavailable";

export function embedLanguage(search: string): "ar" | "en" {
  return new URLSearchParams(search).get("lang") === "en" ? "en" : "ar";
}

/** A channel is pinned to the first exact, trusted parent for this load.
 * Repeated init messages may acknowledge that same channel, never replace it. */
export function acceptEmbedInit(
  data: unknown,
  origin: string,
  fromParent: boolean,
  current: EmbedChannel | null,
): EmbedChannel | null {
  if (!fromParent || !SHOPIFY_PARENT_ORIGINS.some((allowed) => allowed === origin)) return null;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = data as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["type", "version", "channel"].includes(key))) return null;
  if (value.type !== "beyondstyle:embed:init" || value.version !== EMBED_VERSION) return null;
  if (typeof value.channel !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(value.channel)) return null;
  if (current && (current.origin !== origin || current.channel !== value.channel)) return null;
  return { origin: origin as ParentOrigin, channel: value.channel };
}

export function boundedEmbedHeight(height: number): number {
  if (!Number.isFinite(height)) return EMBED_MIN_HEIGHT;
  return Math.max(EMBED_MIN_HEIGHT, Math.min(EMBED_MAX_HEIGHT, Math.ceil(height)));
}

export function embedStatusMessage(channel: EmbedChannel, type: EmbedStatusType) {
  return { type, version: EMBED_VERSION, channel: channel.channel };
}

export function embedHeightMessage(channel: EmbedChannel, height: number) {
  return {
    type: "beyondstyle:embed:height" as const,
    version: EMBED_VERSION,
    channel: channel.channel,
    height: boundedEmbedHeight(height),
  };
}

/** Only an actual successful readiness response can open the studio. */
export function isReadyResponse(status: number, body: unknown): boolean {
  return status === 200 && !!body && typeof body === "object"
    && !Array.isArray(body) && (body as Record<string, unknown>).status === "ready";
}

/** Probe a fresh random key and remove only that key. Existing design/account
 * storage is untouched, including when storage is denied or read-only. */
export function hasUsableSessionStorage(
  getStorage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">,
  randomKey: () => string = () => crypto.randomUUID(),
): boolean {
  let storage: ReturnType<typeof getStorage> | undefined;
  let key: string | undefined;
  let wrote = false;
  try {
    storage = getStorage();
    key = `bs_embed_probe_${randomKey()}`;
    if (storage.getItem(key) !== null) return false;
    storage.setItem(key, key);
    wrote = true;
    const persisted = storage.getItem(key) === key;
    storage.removeItem(key);
    wrote = false;
    return persisted && storage.getItem(key) === null;
  } catch {
    return false;
  } finally {
    if (wrote && storage && key) {
      try { storage.removeItem(key); } catch { /* Storage may be revoked mid-probe. */ }
    }
  }
}
