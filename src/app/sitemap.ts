import type { MetadataRoute } from "next";
import { getServerEnv } from "@/lib/env";

interface SitemapRouteEntry {
  path: string;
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

function buildSitemapUrl(siteUrl: string, routePath: string): string {
  const normalizedPath = routePath.replace(/^\/+/, "");
  return normalizedPath.length === 0 ? siteUrl : `${siteUrl}/${normalizedPath}`;
}

export default function sitemap(): MetadataRoute.Sitemap {
  const { SITE_URL } = getServerEnv();

  return SITEMAP_ROUTES.map((entry) => ({
    url: buildSitemapUrl(SITE_URL, entry.path),
    changeFrequency: entry.changeFrequency,
    priority: entry.priority,
  }));
}
