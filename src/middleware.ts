import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/i18n/types";
import { normalizeAutobahnId, toAutobahnSlug } from "@/lib/domain";
import { buildLocalizedPath, LOCALE_COOKIE_NAME, negotiateLocale } from "@/lib/locale-routing";
import { isKnownStaticAutobahnId } from "@/lib/static-autobahn-roads";
import { resolveTripPresetSlug } from "@/lib/trip-presets";

const ROOT_NEGOTIATION_VARY = "Accept-Language, Cookie";

interface CanonicalSlugRule {
  readonly pattern: RegExp;
  readonly pathPrefix: string;
  readonly resolveCanonicalSlug: (rawSegment: string) => string | null;
}

function resolveCanonicalCorridorSlug(rawRoadSegment: string): string | null {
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

  return toAutobahnSlug(normalized);
}

function resolveCanonicalRouteSlug(rawSlugSegment: string): string | null {
  const resolution = resolveTripPresetSlug(rawSlugSegment);
  if (resolution.status === "not_found") {
    return null;
  }

  return resolution.status === "redirect" ? resolution.canonicalSlug : resolution.preset.slug;
}

const CANONICAL_SLUG_RULES: readonly CanonicalSlugRule[] = [
  {
    pattern: /^\/([^/]+)\/autobahn\/([^/]+)\/?$/,
    pathPrefix: "/autobahn",
    resolveCanonicalSlug: resolveCanonicalCorridorSlug,
  },
  {
    pattern: /^\/([^/]+)\/route\/([^/]+)\/?$/,
    pathPrefix: "/route",
    resolveCanonicalSlug: resolveCanonicalRouteSlug,
  },
];

/**
 * Canonicalizes non-canonical corridor and popular-route slugs (e.g.
 * `/de/autobahn/A3`, `/en/autobahn/a%203`, `/en/route/Munich-Hamburg`) before
 * ISR cache lookup so casing or encoding variants cannot collide on
 * case-insensitive disk caches or fragment ISR cache keys, while preserving
 * query strings.
 */
function tryCanonicalizeLocalizedSlugPath(pathname: string): string | null {
  for (const rule of CANONICAL_SLUG_RULES) {
    const match = rule.pattern.exec(pathname);
    if (!match) {
      continue;
    }

    const locale = match[1];
    const rawSegment = match[2];
    if (!isLocale(locale) || rawSegment === undefined) {
      return null;
    }

    const canonicalSlug = rule.resolveCanonicalSlug(rawSegment);
    if (canonicalSlug === null) {
      return null;
    }

    if (rawSegment === canonicalSlug && !pathname.endsWith("/")) {
      return null;
    }

    return buildLocalizedPath(locale, `${rule.pathPrefix}/${canonicalSlug}`);
  }

  return null;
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

  const canonicalRedirectPath = tryCanonicalizeLocalizedSlugPath(pathname);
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
