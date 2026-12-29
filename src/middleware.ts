import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/i18n/types";
import { normalizeAutobahnId, toAutobahnSlug } from "@/lib/domain";
import { buildLocalizedPath, LOCALE_COOKIE_NAME, negotiateLocale } from "@/lib/locale-routing";
import { isKnownStaticAutobahnId } from "@/lib/static-autobahn-roads";

const ROOT_NEGOTIATION_VARY = "Accept-Language, Cookie";
const CORRIDOR_PATH_PATTERN = /^\/([^/]+)\/autobahn\/([^/]+)\/?$/;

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

  const canonicalCorridorPath = tryCanonicalizeCorridorPath(pathname);
  if (canonicalCorridorPath !== null) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = canonicalCorridorPath;
    return NextResponse.redirect(redirectUrl, 308);
  }

  return NextResponse.next();
}

export const config = {
  // Canonical lowercase corridor URLs (`a1`..`a995` and their `.rsc`/`.json`
  // payloads) bypass Edge Middleware entirely.
  matcher: ["/", "/:locale(de|en)/autobahn/:roadId((?!a\\d{1,3}(?:$|\\.))[^/]+)"],
};
