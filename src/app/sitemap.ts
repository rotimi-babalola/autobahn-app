import type { MetadataRoute } from "next";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from "@/i18n/types";
import { getAutobahnRoadCatalog } from "@/lib/autobahn-catalog";
import { MAJOR_AUTOBAHN_IDS, sortAutobahnIds, toAutobahnSlug } from "@/lib/domain";
import { getServerEnv } from "@/lib/env";
import { buildLocalizedPath, stripQueryAndHash } from "@/lib/locale-routing";
import { listTripPresets, type TripRoutePreset } from "@/lib/trip-presets";

export const revalidate = 3600;

export interface SitemapRouteEntry {
  readonly path: `/${string}`;
  readonly changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
  readonly priority: number;
}

const SITEMAP_LOCALES: readonly Locale[] = [...SUPPORTED_LOCALES].sort();
const MAJOR_AUTOBAHN_SET: ReadonlySet<string> = new Set(MAJOR_AUTOBAHN_IDS);

const STATIC_SITEMAP_ROUTES: readonly SitemapRouteEntry[] = [
  {
    path: "/",
    changeFrequency: "daily",
    priority: 1,
  },
  {
    path: "/autobahn",
    changeFrequency: "daily",
    priority: 0.9,
  },
];

function buildAbsoluteLocalizedUrl(
  normalizedSiteUrl: string,
  locale: Locale,
  cleanPath: string,
): string {
  return `${normalizedSiteUrl}${buildLocalizedPath(locale, cleanPath)}`;
}

function buildCatalogSitemapRoutes(
  roads: readonly string[],
  presets: readonly TripRoutePreset[],
): SitemapRouteEntry[] {
  const sortedRoads = sortAutobahnIds(roads);

  const corridorRoutes: SitemapRouteEntry[] = sortedRoads.map((roadId) => ({
    path: `/autobahn/${toAutobahnSlug(roadId)}`,
    changeFrequency: "hourly",
    priority: MAJOR_AUTOBAHN_SET.has(roadId) ? 0.9 : 0.7,
  }));

  const popularRoutes: SitemapRouteEntry[] = presets.map((preset) => ({
    path: `/route/${preset.slug}`,
    changeFrequency: "hourly",
    priority: 0.8,
  }));

  return [...STATIC_SITEMAP_ROUTES, ...corridorRoutes, ...popularRoutes];
}

export function buildSitemapEntries(
  siteUrl: string,
  routes: readonly SitemapRouteEntry[],
): MetadataRoute.Sitemap {
  const normalizedBase = siteUrl.trim().replace(/\/+$/, "");
  const seenPaths = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];

  for (const entry of routes) {
    const cleanPath = stripQueryAndHash(entry.path);
    if (seenPaths.has(cleanPath)) {
      continue;
    }
    seenPaths.add(cleanPath);

    const localizedUrls: Record<Locale, string> = {
      de: buildAbsoluteLocalizedUrl(normalizedBase, "de", cleanPath),
      en: buildAbsoluteLocalizedUrl(normalizedBase, "en", cleanPath),
    };
    const languages: Record<Locale | "x-default", string> = {
      de: localizedUrls.de,
      en: localizedUrls.en,
      "x-default": localizedUrls[DEFAULT_LOCALE],
    };

    for (const locale of SITEMAP_LOCALES) {
      entries.push({
        url: localizedUrls[locale],
        changeFrequency: entry.changeFrequency,
        priority: entry.priority,
        alternates: {
          languages: { ...languages },
        },
      });
    }
  }

  return entries;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { SITE_URL } = getServerEnv();
  const [{ roads }, presets] = await Promise.all([
    getAutobahnRoadCatalog(),
    Promise.resolve(listTripPresets()),
  ]);

  return buildSitemapEntries(SITE_URL, buildCatalogSitemapRoutes(roads, presets));
}
