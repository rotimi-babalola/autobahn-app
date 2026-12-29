import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { LOCALE_COOKIE_NAME } from "@/lib/locale-routing";
import { config, middleware } from "@/middleware";

function createRequest(
  url: string,
  options?: {
    readonly acceptLanguage?: string;
    readonly cookie?: string;
  },
): NextRequest {
  const headers = new Headers();
  if (options?.acceptLanguage !== undefined) {
    headers.set("accept-language", options.acceptLanguage);
  }
  if (options?.cookie !== undefined) {
    headers.set("cookie", options.cookie);
  }
  return new NextRequest(url, { headers });
}

function escapeRegExpLiteral(char: string): string {
  return /[.*+?^${}()|[\]\\]/.test(char) ? `\\${char}` : char;
}

/**
 * Compiles a Next.js `config.matcher` path-to-regexp source into a full-path
 * `RegExp` (preserving trailing segments such as `/opengraph-image` and
 * Next.js's optional `.json`/`.rsc` suffix) so non-terminal lookaheads are
 * verified against complete request pathnames rather than isolated fragments.
 */
function compileNextMatcher(source: string): RegExp {
  if (source === "/") {
    return /^\/$/;
  }

  let pattern = "^";
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    if (char === ":") {
      let nameEnd = index + 1;
      while (nameEnd < source.length && /[A-Za-z0-9_]/.test(source[nameEnd] ?? "")) {
        nameEnd += 1;
      }

      if (source[nameEnd] === "(") {
        let depth = 0;
        let cursor = nameEnd;
        while (cursor < source.length) {
          const current = source[cursor];
          if (current === "\\") {
            cursor += 2;
            continue;
          }
          if (current === "(") {
            depth += 1;
          } else if (current === ")") {
            depth -= 1;
            if (depth === 0) {
              break;
            }
          }
          cursor += 1;
        }
        pattern += source.slice(nameEnd, cursor + 1);
        index = cursor + 1;
        continue;
      }

      pattern += "([^/]+)";
      index = nameEnd;
      continue;
    }

    pattern += escapeRegExpLiteral(char ?? "");
    index += 1;
  }

  return new RegExp(`${pattern}(?:\\.json|\\.rsc)?/?$`);
}

describe("root locale negotiation middleware (src/middleware.ts)", () => {
  it("scopes Next.js middleware matcher to root '/' and non-canonical corridor/route/OG slugs only", () => {
    expect(config.matcher).toEqual([
      "/",
      "/:locale(de|en)/autobahn/:roadId((?!a\\d{1,3}(?:$|\\.))[^/]+)",
      "/:locale(de|en)/autobahn/:roadId((?!a\\d{1,3}/)[^/]+)/opengraph-image",
      "/:locale(de|en)/route/:slug((?![a-z0-9-]+(?:$|\\.))[^/]+)",
    ]);

    const compiledMatchers = config.matcher.map(compileNextMatcher);
    const matchesMiddleware = (pathname: string): boolean =>
      compiledMatchers.some((matcher) => matcher.test(pathname));

    expect(matchesMiddleware("/")).toBe(true);

    // Canonical corridor pages and RSC/JSON payloads bypass Edge Middleware
    for (const bypassedPath of [
      "/de",
      "/en",
      "/de/autobahn",
      "/en/autobahn",
      "/de/autobahn/a3",
      "/en/autobahn/a100",
      "/de/autobahn/a3.rsc",
      "/en/autobahn/a100.json",
      "/de/autobahn/a3/opengraph-image",
      "/en/autobahn/a7/opengraph-image",
      "/de/autobahn/a995/opengraph-image",
      "/en/autobahn/a999/opengraph-image",
      "/en/autobahn/a03/opengraph-image",
      "/fr/autobahn/a3/opengraph-image",
      "/en/route/munich-hamburg",
      "/en/route/munich-hamburg.rsc",
      "/de/route/munich-hamburg.json",
      "/en/route/unknown-drive",
      "/opengraph-image",
      "/sitemap.xml",
      "/api/roads",
    ]) {
      expect(matchesMiddleware(bypassedPath), `Expected bypass for ${bypassedPath}`).toBe(false);
    }

    // Non-canonical corridor pages, corridor OG variants, and route slugs invoke Edge Middleware
    for (const interceptedPath of [
      "/de/autobahn/A3",
      "/en/autobahn/a%203",
      "/de/autobahn/A%20100",
      "/de/autobahn/A3/opengraph-image",
      "/en/autobahn/A7/opengraph-image",
      "/de/autobahn/a%203/opengraph-image",
      "/de/autobahn/%20a3/opengraph-image",
      "/de/autobahn/a3x/opengraph-image",
      "/de/autobahn/invalid/opengraph-image",
      "/en/route/Munich-Hamburg",
      "/de/route/FRANKFURT-COLOGNE",
      "/de/route/munich%20hamburg",
    ]) {
      expect(matchesMiddleware(interceptedPath), `Expected match for ${interceptedPath}`).toBe(
        true,
      );
    }
  });

  it("redirects GET / with HTTP 307 and Vary: Accept-Language, Cookie honoring NEXT_LOCALE cookie over Accept-Language", () => {
    const deCookieResponse = middleware(
      createRequest("https://bahnblick.de/", {
        cookie: `${LOCALE_COOKIE_NAME}=de`,
        acceptLanguage: "en-US,en;q=0.9",
      }),
    );

    expect(deCookieResponse.status).toBe(307);
    expect(deCookieResponse.headers.get("location")).toBe("https://bahnblick.de/de");
    expect(deCookieResponse.headers.get("vary")).toBe("Accept-Language, Cookie");

    const enCookieResponse = middleware(
      createRequest("https://bahnblick.de/", {
        cookie: `${LOCALE_COOKIE_NAME}=en`,
        acceptLanguage: "de-DE,de;q=0.9",
      }),
    );

    expect(enCookieResponse.status).toBe(307);
    expect(enCookieResponse.headers.get("location")).toBe("https://bahnblick.de/en");
    expect(enCookieResponse.headers.get("vary")).toBe("Accept-Language, Cookie");
  });

  it("negotiates regional and weighted Accept-Language headers, ignores q=0, and falls back to /en", () => {
    const cases: ReadonlyArray<{
      readonly label: string;
      readonly acceptLanguage?: string;
      readonly cookie?: string;
      readonly expectedPath: string;
    }> = [
      { label: "de-DE", acceptLanguage: "de-DE,de;q=0.9,en;q=0.8", expectedPath: "/de" },
      { label: "de-AT", acceptLanguage: "de-AT", expectedPath: "/de" },
      { label: "de-CH", acceptLanguage: "de-CH,fr;q=0.8", expectedPath: "/de" },
      {
        label: "weighted q prioritizing de over en",
        acceptLanguage: "fr-FR,fr;q=0.9,de-DE;q=0.8,en;q=0.7",
        expectedPath: "/de",
      },
      {
        label: "ignores q=0 for de",
        acceptLanguage: "de;q=0,en;q=0.5",
        expectedPath: "/en",
      },
      {
        label: "invalid cookie falls through to Accept-Language",
        cookie: `${LOCALE_COOKIE_NAME}=fr`,
        acceptLanguage: "de-AT;q=0.8",
        expectedPath: "/de",
      },
      {
        label: "English Accept-Language",
        acceptLanguage: "en-GB,en;q=0.9",
        expectedPath: "/en",
      },
      {
        label: "unsupported language defaults to /en",
        acceptLanguage: "fr-FR,es-ES;q=0.9",
        expectedPath: "/en",
      },
      {
        label: "missing Accept-Language defaults to /en",
        expectedPath: "/en",
      },
    ];

    for (const testCase of cases) {
      const response = middleware(
        createRequest("https://bahnblick.de/", {
          acceptLanguage: testCase.acceptLanguage,
          cookie: testCase.cookie,
        }),
      );
      expect(response.status, testCase.label).toBe(307);
      expect(response.headers.get("location"), testCase.label).toBe(
        `https://bahnblick.de${testCase.expectedPath}`,
      );
      expect(response.headers.get("vary"), testCase.label).toBe("Accept-Language, Cookie");
    }
  });

  it("preserves incoming query parameters verbatim on root redirect", () => {
    const query = "?utm_source=newsletter&ref=a3%20campaign&tag=one&tag=two&empty=";
    const response = middleware(
      createRequest(`https://bahnblick.de/${query}`, {
        acceptLanguage: "de-DE,de;q=0.9",
      }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`https://bahnblick.de/de${query}`);
    expect(response.headers.get("vary")).toBe("Accept-Language, Cookie");
  });

  it("bypasses API, framework, metadata, static asset, already-localized, and unknown paths without redirecting", () => {
    const passthroughPaths = [
      "/api/roads",
      "/api/trip",
      "/_next/static/chunks/app.js",
      "/_vercel/insights/script.js",
      "/manifest.webmanifest",
      "/robots.txt",
      "/sitemap.xml",
      "/opengraph-image",
      "/icon.svg",
      "/icon-192.png",
      "/de",
      "/en",
      "/de/autobahn/a3",
      "/en/route/munich-hamburg",
      "/fr",
      "/unknown",
      "/does-not-exist",
    ];

    for (const pathname of passthroughPaths) {
      const response = middleware(
        createRequest(`https://bahnblick.de${pathname}`, {
          cookie: `${LOCALE_COOKIE_NAME}=de`,
          acceptLanguage: "de-DE",
        }),
      );
      expect(response.status, `Expected passthrough for ${pathname}`).toBe(200);
      expect(response.headers.get("location"), `Expected no redirect for ${pathname}`).toBeNull();
      expect(response.headers.get("x-middleware-next"), `Expected next() for ${pathname}`).toBe(
        "1",
      );
    }
  });

  it("permanently redirects (308) non-canonical uppercase or spaced Autobahn corridor URLs while passing through invalid or unknown IDs", () => {
    const redirectCases = [
      {
        from: "https://bahnblick.de/de/autobahn/A3",
        expectedLocation: "https://bahnblick.de/de/autobahn/a3",
      },
      {
        from: "https://bahnblick.de/en/autobahn/a%203?utm_source=search",
        expectedLocation: "https://bahnblick.de/en/autobahn/a3?utm_source=search",
      },
      {
        from: "https://bahnblick.de/de/autobahn/A%20100",
        expectedLocation: "https://bahnblick.de/de/autobahn/a100",
      },
    ];

    for (const testCase of redirectCases) {
      const response = middleware(createRequest(testCase.from));
      expect(response.status, testCase.from).toBe(308);
      expect(response.headers.get("location"), testCase.from).toBe(testCase.expectedLocation);
    }

    for (const passthroughPath of [
      "/de/autobahn/a3",
      "/en/autobahn/a3",
      "/de/autobahn/invalid",
      "/en/autobahn/a999",
      "/en/autobahn/A999",
      "/fr/autobahn/A3",
      "/de/autobahn/%E0%A4%A",
    ]) {
      const response = middleware(createRequest(`https://bahnblick.de${passthroughPath}`));
      expect(response.status, passthroughPath).toBe(200);
      expect(response.headers.get("location"), passthroughPath).toBeNull();
      expect(response.headers.get("x-middleware-next"), passthroughPath).toBe("1");
    }
  });

  it("permanently redirects (308) non-canonical mixed-case or encoded popular route slugs while passing through unknown or invalid slugs", () => {
    const redirectCases = [
      {
        from: "https://bahnblick.de/en/route/Munich-Hamburg",
        expectedLocation: "https://bahnblick.de/en/route/munich-hamburg",
      },
      {
        from: "https://bahnblick.de/de/route/FRANKFURT-COLOGNE?utm_source=search",
        expectedLocation: "https://bahnblick.de/de/route/frankfurt-cologne?utm_source=search",
      },
      {
        from: "https://bahnblick.de/en/route/%6dunich-hamburg",
        expectedLocation: "https://bahnblick.de/en/route/munich-hamburg",
      },
    ];

    for (const testCase of redirectCases) {
      const response = middleware(createRequest(testCase.from));
      expect(response.status, testCase.from).toBe(308);
      expect(response.headers.get("location"), testCase.from).toBe(testCase.expectedLocation);
    }

    for (const passthroughPath of [
      "/en/route/munich-hamburg",
      "/de/route/munich-hamburg",
      "/en/route/unknown-drive",
      "/en/route/Unknown-Drive",
      "/de/route/munich%20hamburg",
      "/fr/route/Munich-Hamburg",
      "/de/route/%E0%A4%A",
    ]) {
      const response = middleware(createRequest(`https://bahnblick.de${passthroughPath}`));
      expect(response.status, passthroughPath).toBe(200);
      expect(response.headers.get("location"), passthroughPath).toBeNull();
      expect(response.headers.get("x-middleware-next"), passthroughPath).toBe("1");
    }
  });

  it("returns HTTP 404 before ISR cache lookup for non-canonical or unknown corridor OG image paths while passing through canonical static corridor OG paths", () => {
    for (const validOgPath of [
      "/de/autobahn/a3/opengraph-image",
      "/en/autobahn/a7/opengraph-image",
      "/de/autobahn/a995/opengraph-image",
    ]) {
      const response = middleware(createRequest(`https://bahnblick.de${validOgPath}`));
      expect(response.status, validOgPath).toBe(200);
      expect(response.headers.get("location"), validOgPath).toBeNull();
      expect(response.headers.get("x-middleware-next"), validOgPath).toBe("1");
    }

    for (const rejectedOgPath of [
      "/de/autobahn/A3/opengraph-image",
      "/en/autobahn/A7/opengraph-image",
      "/de/autobahn/a%203/opengraph-image",
      "/de/autobahn/%20a3/opengraph-image",
      "/en/autobahn/a03/opengraph-image",
      "/en/autobahn/a999/opengraph-image",
      "/de/autobahn/invalid/opengraph-image",
      "/fr/autobahn/a3/opengraph-image",
    ]) {
      const response = middleware(createRequest(`https://bahnblick.de${rejectedOgPath}`));
      expect(response.status, rejectedOgPath).toBe(404);
      expect(response.headers.get("location"), rejectedOgPath).toBeNull();
    }
  });
});
