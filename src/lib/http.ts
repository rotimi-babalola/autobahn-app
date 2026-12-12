export const DEFAULT_HTTP_TIMEOUT_MS = 8000;

const SENSITIVE_QUERY_PARAM_LIST = ["apikey", "api_key", "token"] as const;
const SENSITIVE_QUERY_PARAMS = new Set<string>(SENSITIVE_QUERY_PARAM_LIST);
const SENSITIVE_QUERY_PARAM_REGEX = new RegExp(
  `([?&](?:${SENSITIVE_QUERY_PARAM_LIST.join("|")})=)[^&\\s]*`,
  "gi",
);

export interface FetchJsonWithCacheOptions {
  ttlSeconds: number;
  timeoutMs?: number;
  cacheKey?: string;
  headers?: HeadersInit;
}

export class UpstreamTimeoutError extends Error {
  readonly url: string;
  readonly timeoutMs: number;

  constructor(url: string, timeoutMs: number) {
    super(`Upstream request to ${url} timed out after ${timeoutMs}ms`);
    this.name = "UpstreamTimeoutError";
    this.url = url;
    this.timeoutMs = timeoutMs;
  }
}

export class UpstreamHttpError extends Error {
  readonly url: string;
  readonly status: number;
  readonly statusText: string;

  constructor(url: string, status: number, statusText: string) {
    const suffix = statusText ? ` ${statusText}` : "";
    super(`Upstream request to ${url} failed with HTTP ${status}${suffix}`);
    this.name = "UpstreamHttpError";
    this.url = url;
    this.status = status;
    this.statusText = statusText;
  }
}

export class UpstreamParseError extends Error {
  readonly url: string;

  constructor(url: string, cause?: unknown) {
    super(`Upstream response from ${url} could not be parsed as JSON`, { cause });
    this.name = "UpstreamParseError";
    this.url = url;
  }
}

export class UpstreamNetworkError extends Error {
  readonly url: string;

  constructor(url: string, detail?: string) {
    const suffix = detail ? `: ${detail}` : "";
    super(`Upstream network request to ${url} failed${suffix}`);
    this.name = "UpstreamNetworkError";
    this.url = url;
  }
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const responseCache = new Map<string, CacheEntry>();

export function clearHttpCache(): void {
  responseCache.clear();
}

function redactSensitiveParams(text: string): string {
  return text.replace(SENSITIVE_QUERY_PARAM_REGEX, "$1REDACTED");
}

function sanitizeUrlForError(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, "REDACTED");
      }
    }
    return parsed.toString();
  } catch {
    return redactSensitiveParams(rawUrl);
  }
}

function mergeJsonHeaders(input?: HeadersInit): Headers {
  const headers = new Headers(input);
  if (!headers.has("accept")) {
    headers.set("accept", "application/json");
  }
  return headers;
}

export async function fetchJsonWithCache(
  url: string,
  options: FetchJsonWithCacheOptions,
): Promise<unknown> {
  const key = options.cacheKey ?? url;
  const useCache = options.ttlSeconds > 0;

  if (useCache) {
    const cached = responseCache.get(key);
    if (cached !== undefined) {
      if (Date.now() < cached.expiresAt) {
        return cached.value;
      }
      responseCache.delete(key);
    }
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  const sanitizedUrl = sanitizeUrlForError(url);
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: mergeJsonHeaders(options.headers),
        signal: controller.signal,
      });
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        throw new UpstreamTimeoutError(sanitizedUrl, timeoutMs);
      }
      const detail = error instanceof Error ? redactSensitiveParams(error.message) : undefined;
      throw new UpstreamNetworkError(sanitizedUrl, detail);
    }

    if (!response.ok) {
      throw new UpstreamHttpError(sanitizedUrl, response.status, response.statusText);
    }

    let data: unknown;
    try {
      data = await response.json();
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        throw new UpstreamTimeoutError(sanitizedUrl, timeoutMs);
      }
      throw new UpstreamParseError(sanitizedUrl, error);
    }

    if (useCache) {
      responseCache.set(key, {
        value: data,
        expiresAt: Date.now() + options.ttlSeconds * 1000,
      });
    }

    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError(`concurrency must be a positive integer, received ${concurrency}`);
  }

  if (items.length === 0) {
    return [];
  }

  const results = new Array<R>(items.length);
  let nextIndex = 0;
  let failed = false;

  const workerCount = Math.min(concurrency, items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (!failed) {
      const currentIndex = nextIndex;
      if (currentIndex >= items.length) {
        return;
      }
      nextIndex += 1;

      try {
        results[currentIndex] = await mapper(items[currentIndex] as T, currentIndex);
      } catch (error: unknown) {
        failed = true;
        throw error;
      }
    }
  });

  await Promise.all(workers);
  return results;
}
