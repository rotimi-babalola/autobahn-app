import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE_NAME, type Locale } from "@/i18n/types";

export { LOCALE_COOKIE_NAME };

const LANGUAGE_TAG_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/i;
const QUALITY_PARAM_PATTERN = /^q\s*=\s*(.+)$/i;
const QUALITY_VALUE_PATTERN = /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/;

interface ParsedLanguageEntry {
  readonly locale: Locale;
  readonly quality: number;
  readonly index: number;
}

function parseQuality(params: readonly string[]): number | null {
  if (params.length === 0) {
    return 1;
  }

  // RFC 9110 §12.5.4 permits at most a single weight (;q=...) parameter per entry.
  if (params.length > 1) {
    return null;
  }

  const match = QUALITY_PARAM_PATTERN.exec((params[0] ?? "").trim());
  if (!match) {
    return null;
  }

  const rawValue = (match[1] ?? "").trim();
  if (!QUALITY_VALUE_PATTERN.test(rawValue)) {
    return null;
  }

  return Number(rawValue);
}

export function parseAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) {
    return DEFAULT_LOCALE;
  }

  const candidates: ParsedLanguageEntry[] = [];
  const rawEntries = header.split(",");

  for (let index = 0; index < rawEntries.length; index++) {
    const entry = (rawEntries[index] ?? "").trim();
    if (entry.length === 0) {
      continue;
    }

    const [rawTag = "", ...params] = entry.split(";");
    const tag = rawTag.trim();
    if (!LANGUAGE_TAG_PATTERN.test(tag)) {
      continue;
    }

    const quality = parseQuality(params);
    if (quality === null || quality === 0) {
      continue;
    }

    const primarySubtag = (tag.split("-")[0] ?? "").toLowerCase();
    if (!isLocale(primarySubtag)) {
      continue;
    }

    candidates.push({ locale: primarySubtag, quality, index });
  }

  if (candidates.length === 0) {
    return DEFAULT_LOCALE;
  }

  candidates.sort((a, b) => b.quality - a.quality || a.index - b.index);
  return candidates[0]?.locale ?? DEFAULT_LOCALE;
}

export interface NegotiateLocaleInput {
  readonly cookieLocale?: string | null;
  readonly acceptLanguage?: string | null;
}

export function negotiateLocale(input: NegotiateLocaleInput): Locale {
  if (isLocale(input.cookieLocale)) {
    return input.cookieLocale;
  }
  return parseAcceptLanguage(input.acceptLanguage);
}

interface ParsedUrlParts {
  readonly segments: readonly string[];
  readonly search: string;
  readonly hash: string;
}

function splitUrlParts(rawPath: string): ParsedUrlParts {
  const hashIndex = rawPath.indexOf("#");
  const hash = hashIndex >= 0 ? rawPath.slice(hashIndex) : "";
  const beforeHash = hashIndex >= 0 ? rawPath.slice(0, hashIndex) : rawPath;

  const queryIndex = beforeHash.indexOf("?");
  const search = queryIndex >= 0 ? beforeHash.slice(queryIndex) : "";
  const pathname = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;

  const segments = pathname.split("/").filter((segment) => segment.length > 0);
  return { segments, search, hash };
}

function formatLocalizedPath(
  locale: Locale,
  segments: readonly string[],
  search: string,
  hash: string,
): `/${Locale}${string}` {
  const path = segments.length === 0 ? `/${locale}` : `/${locale}/${segments.join("/")}`;
  return `${path}${search}${hash}` as `/${Locale}${string}`;
}

export function stripQueryAndHash(path: string): string {
  const { segments } = splitUrlParts(path);
  return segments.length === 0 ? "/" : `/${segments.join("/")}`;
}

export function extractLocaleFromPathname(pathname: string): Locale | null {
  const { segments } = splitUrlParts(pathname);
  const firstSegment = segments[0];
  return isLocale(firstSegment) ? firstSegment : null;
}

function stripLeadingLocaleSegments(segments: readonly string[]): readonly string[] {
  return segments.length > 0 && isLocale(segments[0]) ? segments.slice(1) : segments;
}

export function stripLocaleFromPathname(pathname: string): string {
  const { segments } = splitUrlParts(pathname);
  const remainingSegments = stripLeadingLocaleSegments(segments);
  return remainingSegments.length === 0 ? "/" : `/${remainingSegments.join("/")}`;
}

export function buildLocalizedPath(locale: Locale, subPath = ""): `/${Locale}${string}` {
  const { segments, search, hash } = splitUrlParts(subPath);
  return formatLocalizedPath(locale, segments, search, hash);
}

export function switchLocaleInPath(path: string, targetLocale: Locale): `/${Locale}${string}` {
  const { segments, search, hash } = splitUrlParts(path);
  const remainingSegments = stripLeadingLocaleSegments(segments);
  return formatLocalizedPath(targetLocale, remainingSegments, search, hash);
}

const BYPASS_PREFIX_SEGMENTS = new Set(["api", "_next", "_vercel"]);
const BYPASS_EXACT_PATHS = new Set([
  "/manifest.webmanifest",
  "/robots.txt",
  "/sitemap.xml",
  "/opengraph-image",
]);
const FILE_EXTENSION_SEGMENT_PATTERN = /^[^.].*\.[a-z0-9]{1,16}$/i;

export function isLocaleBypassPath(pathname: string): boolean {
  const { segments } = splitUrlParts(pathname);
  if (segments.length === 0) {
    return false;
  }

  const firstSegment = segments[0] ?? "";
  if (BYPASS_PREFIX_SEGMENTS.has(firstSegment)) {
    return true;
  }

  const normalizedPath = `/${segments.join("/")}`;
  if (BYPASS_EXACT_PATHS.has(normalizedPath)) {
    return true;
  }

  const lastSegment = segments[segments.length - 1] ?? "";
  return FILE_EXTENSION_SEGMENT_PATTERN.test(lastSegment);
}
