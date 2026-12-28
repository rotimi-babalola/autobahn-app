import type { MetadataRoute } from "next";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from "@/i18n/types";
import { getServerEnv } from "@/lib/env";
import { buildLocalizedPath, stripQueryAndHash } from "@/lib/locale-routing";

export interface SitemapRouteEntry {
  readonly path: `/${string}`;
  readonly changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
  readonly priority: number;
}

const SITEMAP_LOCALES: readonly Locale[] = [...SUPPORTED_LOCALES].sort();

// Append future Autobahn corridor (SEO-3) routes here; each entry automatically emits /de and /en URLs.
const SITEMAP_ROUTES: readonly SitemapRouteEntry[] = [
  {
    path: "/",
    changeFrequency: "daily",
    priority: 1,
  },
];

function buildAbsoluteLocalizedUrl(
  normalizedSiteUrl: string,
  locale: Locale,
  cleanPath: string,
): string {
  return `${normalizedSiteUrl}${buildLocalizedPath(locale, cleanPath)}`;
}

export function buildSitemapEntries(
  siteUrl: string,
  routes: readonly SitemapRouteEntry[],
): MetadataRoute.Sitemap {
  const normalizedBase = siteUrl.trim().replace(/\/+$/, "");

  return routes.flatMap((entry) => {
    const cleanPath = stripQueryAndHash(entry.path);
    const localizedUrls: Record<Locale, string> = {
      de: buildAbsoluteLocalizedUrl(normalizedBase, "de", cleanPath),
      en: buildAbsoluteLocalizedUrl(normalizedBase, "en", cleanPath),
    };
    const languages: Record<Locale | "x-default", string> = {
      de: localizedUrls.de,
      en: localizedUrls.en,
      "x-default": localizedUrls[DEFAULT_LOCALE],
    };

    return SITEMAP_LOCALES.map((locale) => ({
      url: localizedUrls[locale],
      changeFrequency: entry.changeFrequency,
      priority: entry.priority,
      alternates: {
        languages: { ...languages },
      },
    }));
  });
}

export default function sitemap(): MetadataRoute.Sitemap {
  const { SITE_URL } = getServerEnv();
  return buildSitemapEntries(SITE_URL, SITEMAP_ROUTES);
}
