export const DEFAULT_HTTP_TIMEOUT_MS = 8000;
export const DEFAULT_HTTP_CACHE_MAX_ENTRIES = 500;

const MAX_TIMEOUT_MS = 2_147_483_647;
const SENSITIVE_QUERY_PARAM_LIST = [
  "apikey",
  "api_key",
  "token",
  "access_token",
  "key",
  "secret",
  "password",
] as const;
const SENSITIVE_QUERY_PARAMS = new Set<string>(SENSITIVE_QUERY_PARAM_LIST);
const SENSITIVE_QUERY_PARAM_REGEX = new RegExp(
  `([?&#](?:${SENSITIVE_QUERY_PARAM_LIST.join("|")})=)[^&#\\s]*`,
  "gi",
);
const URL_USERINFO_REGEX = /(https?:\/\/)([^/\s@]+)@/gi;

export type UpstreamErrorKind = "timeout" | "http" | "parse" | "network";

export interface FetchJsonWithCacheOptions<T = unknown> {
  ttlSeconds: number;
  timeoutMs?: number;
  cacheKey?: string;
  headers?: HeadersInit;
  parse?: (data: unknown) => T;
}

function redactSensitiveText(text: string): string {
  return text
    .replace(URL_USERINFO_REGEX, "$1REDACTED@")
    .replace(SENSITIVE_QUERY_PARAM_REGEX, "$1REDACTED");
}

function sanitizeUrlForError(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = "REDACTED";
      parsed.password = "";
    }
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, "REDACTED");
      }
    }
    if (parsed.hash) {
      parsed.hash = redactSensitiveText(parsed.hash);
    }
    return parsed.toString();
  } catch {
    return redactSensitiveText(rawUrl);
  }
}

export class UpstreamError extends Error {
  readonly kind: UpstreamErrorKind;
  readonly url: string;

  constructor(
    kind: UpstreamErrorKind,
    rawUrl: string,
    formatMessage: (safeUrl: string) => string,
    options?: ErrorOptions,
  ) {
    const safeUrl = sanitizeUrlForError(rawUrl);
    super(formatMessage(safeUrl), options);
    this.name = "UpstreamError";
    this.kind = kind;
    this.url = safeUrl;
  }
}

export class UpstreamTimeoutError extends UpstreamError {
  readonly timeoutMs: number;

  constructor(url: string, timeoutMs: number) {
    super(
      "timeout",
      url,
      (safeUrl) => `Upstream request to ${safeUrl} timed out after ${timeoutMs}ms`,
    );
    this.name = "UpstreamTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export class UpstreamHttpError extends UpstreamError {
  readonly status: number;
  readonly statusText: string;

  constructor(url: string, status: number, statusText: string) {
    const suffix = statusText ? ` ${statusText}` : "";
    super(
      "http",
      url,
      (safeUrl) => `Upstream request to ${safeUrl} failed with HTTP ${status}${suffix}`,
    );
    this.name = "UpstreamHttpError";
    this.status = status;
    this.statusText = statusText;
  }
}

export class UpstreamParseError extends UpstreamError {
  constructor(url: string, cause?: unknown) {
    super(
      "parse",
      url,
      (safeUrl) => `Upstream response from ${safeUrl} could not be parsed as JSON`,
      { cause },
    );
    this.name = "UpstreamParseError";
  }
}

export class UpstreamNetworkError extends UpstreamError {
  constructor(url: string, detail?: string) {
    const sanitizedDetail = detail ? redactSensitiveText(detail) : undefined;
    const suffix = sanitizedDetail ? `: ${sanitizedDetail}` : "";
    super("network", url, (safeUrl) => `Upstream network request to ${safeUrl} failed${suffix}`);
    this.name = "UpstreamNetworkError";
  }
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

class TtlCache<V> {
  private readonly entries = new Map<string, CacheEntry<V>>();

  constructor(private readonly maxEntries: number) {}

  get(key: string, now: number): { hit: true; value: V } | { hit: false } {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return { hit: false };
    }
    if (now >= entry.expiresAt) {
      this.entries.delete(key);
      return { hit: false };
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { hit: true, value: entry.value };
  }

  set(key: string, value: V, ttlMs: number, now: number): void {
    this.entries.delete(key);
    if (this.entries.size >= this.maxEntries) {
      this.evict(now);
    }
    this.entries.set(key, { value, expiresAt: now + ttlMs });
  }

  clear(): void {
    this.entries.clear();
  }

  private evict(now: number): void {
    for (const [k, entry] of this.entries) {
      if (now >= entry.expiresAt) {
        this.entries.delete(k);
      }
    }
    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.entries.delete(oldestKey);
    }
  }
}

const responseCache = new TtlCache<unknown>(DEFAULT_HTTP_CACHE_MAX_ENTRIES);
const inFlightRequests = new Map<string, Promise<unknown>>();
let cacheGeneration = 0;

export function clearHttpCache(): void {
  cacheGeneration += 1;
  responseCache.clear();
  inFlightRequests.clear();
}

function mergeJsonHeaders(input?: HeadersInit): Headers {
  const headers = new Headers(input);
  if (!headers.has("accept")) {
    headers.set("accept", "application/json");
  }
  return headers;
}

async function fetchJsonOnce(
  url: string,
  timeoutMs: number,
  headers?: HeadersInit,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  let phase: "network" | "parse" = "network";
  try {
    const response = await fetch(url, {
      headers: mergeJsonHeaders(headers),
      signal: controller.signal,
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new UpstreamHttpError(url, response.status, response.statusText);
    }

    phase = "parse";
    return await response.json();
  } catch (error: unknown) {
    if (error instanceof UpstreamError) {
      throw error;
    }
    if (controller.signal.aborted) {
      throw new UpstreamTimeoutError(url, timeoutMs);
    }
    if (phase === "parse") {
      throw new UpstreamParseError(url, error);
    }
    const detail = error instanceof Error ? error.message : undefined;
    throw new UpstreamNetworkError(url, detail);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonWithCache<T>(
  url: string,
  options: FetchJsonWithCacheOptions<T> & { parse: (data: unknown) => T },
): Promise<T>;
export async function fetchJsonWithCache(
  url: string,
  options: FetchJsonWithCacheOptions<unknown>,
): Promise<unknown>;
export async function fetchJsonWithCache<T = unknown>(
  url: string,
  options: FetchJsonWithCacheOptions<T>,
): Promise<T | unknown> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new RangeError(
      `timeoutMs must be a positive finite number <= ${MAX_TIMEOUT_MS}, received ${timeoutMs}`,
    );
  }

  const parse = options.parse;
  const applyParse = (data: unknown): T | unknown => (parse ? parse(data) : data);

  const useCache = options.ttlSeconds > 0;
  if (!useCache) {
    const data = await fetchJsonOnce(url, timeoutMs, options.headers);
    return applyParse(data);
  }

  const key = options.cacheKey ?? url;
  const cached = responseCache.get(key, Date.now());
  if (cached.hit) {
    return applyParse(cached.value);
  }

  const generation = cacheGeneration;
  let requestPromise = inFlightRequests.get(key);
  let ownsInFlight = false;

  if (requestPromise === undefined) {
    requestPromise = fetchJsonOnce(url, timeoutMs, options.headers);
    inFlightRequests.set(key, requestPromise);
    ownsInFlight = true;
  }

  try {
    const rawData = await requestPromise;
    const parsed = applyParse(rawData);
    if (generation === cacheGeneration) {
      responseCache.set(key, rawData, options.ttlSeconds * 1000, Date.now());
    }
    return parsed;
  } finally {
    if (ownsInFlight && inFlightRequests.get(key) === requestPromise) {
      inFlightRequests.delete(key);
    }
  }
}
