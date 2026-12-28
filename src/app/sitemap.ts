import type { MetadataRoute } from "next";
import { getServerEnv } from "@/lib/env";

export interface SitemapRouteEntry {
  path: `/${string}`;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
  priority: number;
}

// Append future localized (SEO-2) and Autobahn corridor (SEO-3) routes here.
const SITEMAP_ROUTES: readonly SitemapRouteEntry[] = [
  {
    path: "/",
    changeFrequency: "daily",
    priority: 1,
  },
];

function buildSitemapUrl(siteUrl: string, routePath: `/${string}`): string {
  const normalizedBase = siteUrl.replace(/\/+$/, "");
  const normalizedPath = routePath.replace(/^\/+|\/+$/g, "");
  return normalizedPath.length === 0 ? normalizedBase : `${normalizedBase}/${normalizedPath}`;
}

export function buildSitemapEntries(
  siteUrl: string,
  routes: readonly SitemapRouteEntry[],
): MetadataRoute.Sitemap {
  return routes.map((entry) => ({
    url: buildSitemapUrl(siteUrl, entry.path),
    changeFrequency: entry.changeFrequency,
    priority: entry.priority,
  }));
}

export default function sitemap(): MetadataRoute.Sitemap {
  const { SITE_URL } = getServerEnv();
  return buildSitemapEntries(SITE_URL, SITEMAP_ROUTES);
}
