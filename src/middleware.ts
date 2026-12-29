import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/i18n/types";
import { normalizeAutobahnId, toAutobahnSlug } from "@/lib/domain";
import { buildLocalizedPath, LOCALE_COOKIE_NAME, negotiateLocale } from "@/lib/locale-routing";
import { isKnownStaticAutobahnId } from "@/lib/static-autobahn-roads";
import { resolveTripPresetSlug } from "@/lib/trip-presets";

const ROOT_NEGOTIATION_VARY = "Accept-Language, Cookie";
const CORRIDOR_PATH_PATTERN = /^\/([^/]+)\/autobahn\/([^/]+)\/?$/;
const ROUTE_PATH_PATTERN = /^\/([^/]+)\/route\/([^/]+)\/?$/;

/**
 * Canonicalizes non-canonical corridor slugs (e.g. `/de/autobahn/A3`,
 * `/en/autobahn/a%203`) before ISR cache lookup so casing variants cannot
 * collide on case-insensitive disk caches or fragment ISR cache keys, while
 * preserving query strings. Only redirects roads in `STATIC_AUTOBAHN_ROADS`,
 * which is guaranteed to be a subset of `getAutobahnRoadCatalog().roads`.
 */
function tryCanonicalizeCorridorPath(pathname: string): string | null {
  const match = CORRIDOR_PATH_PATTERN.exec(pathname);
  if (!match) {
    return null;
  }

  const locale = match[1];
  const rawRoadSegment = match[2];
  if (!isLocale(locale) || rawRoadSegment === undefined) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawRoadSegment);
  } catch {
    return null;
  }

  const normalized = normalizeAutobahnId(decoded);
  if (normalized === undefined || !isKnownStaticAutobahnId(normalized)) {
    return null;
  }

  const canonicalSlug = toAutobahnSlug(normalized);
  if (rawRoadSegment === canonicalSlug && !pathname.endsWith("/")) {
    return null;
  }

  return buildLocalizedPath(locale, `/autobahn/${canonicalSlug}`);
}

/**
 * Canonicalizes non-canonical popular route slugs (e.g. `/en/route/Munich-Hamburg`)
 * before ISR cache lookup so casing variants cannot collide on case-insensitive
 * disk caches or fragment ISR cache keys, while preserving query strings.
 */
function tryCanonicalizeRoutePath(pathname: string): string | null {
  const match = ROUTE_PATH_PATTERN.exec(pathname);
  if (!match) {
    return null;
  }

  const locale = match[1];
  const rawSlugSegment = match[2];
  if (!isLocale(locale) || rawSlugSegment === undefined) {
    return null;
  }

  const resolution = resolveTripPresetSlug(rawSlugSegment);
  if (resolution.status === "not_found") {
    return null;
  }

  if (resolution.status === "valid" && !pathname.endsWith("/")) {
    return null;
  }

  const canonicalSlug =
    resolution.status === "redirect" ? resolution.canonicalSlug : resolution.preset.slug;
  return buildLocalizedPath(locale, `/route/${canonicalSlug}`);
}

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  if (pathname === "/") {
    const targetLocale = negotiateLocale({
      cookieLocale: request.cookies.get(LOCALE_COOKIE_NAME)?.value,
      acceptLanguage: request.headers.get("accept-language"),
    });

    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = buildLocalizedPath(targetLocale);

    const response = NextResponse.redirect(redirectUrl, 307);
    response.headers.set("Vary", ROOT_NEGOTIATION_VARY);
    return response;
  }

  const canonicalRedirectPath =
    tryCanonicalizeCorridorPath(pathname) ?? tryCanonicalizeRoutePath(pathname);
  if (canonicalRedirectPath !== null) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = canonicalRedirectPath;
    return NextResponse.redirect(redirectUrl, 308);
  }

  return NextResponse.next();
}

export const config = {
  // Canonical lowercase corridor URLs (`a1`..`a995`) and route slugs
  // (`munich-hamburg`, plus `.rsc`/`.json` payloads) bypass Edge Middleware entirely.
  matcher: [
    "/",
    "/:locale(de|en)/autobahn/:roadId((?!a\\d{1,3}(?:$|\\.))[^/]+)",
    "/:locale(de|en)/route/:slug((?![a-z0-9-]+(?:$|\\.))[^/]+)",
  ],
};
