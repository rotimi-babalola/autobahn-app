import { NextResponse, type NextRequest } from "next/server";
import {
  buildLocalizedPath,
  extractLocaleFromPathname,
  isLocaleBypassPath,
  LOCALE_COOKIE_NAME,
  negotiateLocale,
} from "@/lib/locale-routing";

const ROOT_NEGOTIATION_VARY = "Accept-Language, Cookie";

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  if (
    pathname !== "/" ||
    isLocaleBypassPath(pathname) ||
    extractLocaleFromPathname(pathname) !== null
  ) {
    return NextResponse.next();
  }

  const targetLocale = negotiateLocale({
    cookieLocale: request.cookies.get(LOCALE_COOKIE_NAME)?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });

  const redirectUrl = new URL(request.url);
  redirectUrl.pathname = buildLocalizedPath(targetLocale);

  const response = NextResponse.redirect(redirectUrl, 307);
  response.headers.set("Vary", ROOT_NEGOTIATION_VARY);
  return response;
}

export const config = {
  matcher: ["/"],
};
