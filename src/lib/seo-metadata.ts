import "server-only";
import type { Metadata, ResolvedMetadata, Viewport } from "next";
import { DEFAULT_LOCALE, getDictionary, SUPPORTED_LOCALES, translate, type Locale } from "@/i18n";
import { APP_NAME } from "@/lib/brand";
import { toAutobahnSlug } from "@/lib/domain";
import { assertServerRuntime, getServerEnv } from "@/lib/env";
import { buildLocalizedPath, stripQueryAndHash } from "@/lib/locale-routing";
import type { TripRoutePreset } from "@/lib/trip-presets";

assertServerRuntime("Localized SEO metadata");

export const ROOT_VIEWPORT: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
};

const OPEN_GRAPH_LOCALE: Readonly<Record<Locale, string>> = {
  en: "en_US",
  de: "de_DE",
};

const APPLE_WEB_APP: NonNullable<Metadata["appleWebApp"]> = {
  capable: true,
  statusBarStyle: "default",
  title: APP_NAME,
};

const SITE_ICONS: NonNullable<Metadata["icons"]> = {
  icon: [
    { url: "/icon.svg", type: "image/svg+xml" },
    { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
  ],
  apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
};

function getAlternateOpenGraphLocales(locale: Locale): string[] {
  return SUPPORTED_LOCALES.filter((candidate) => candidate !== locale).map(
    (candidate) => OPEN_GRAPH_LOCALE[candidate],
  );
}

export interface LocalizedMetadataOverrides {
  readonly title?: string;
  readonly description?: string;
}

function normalizeOptionalOverride(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function buildLocalizedMetadata(
  locale: Locale,
  subPath = "",
  overrides?: LocalizedMetadataOverrides,
): Metadata {
  assertServerRuntime("Localized SEO metadata");
  const { SITE_URL } = getServerEnv();
  const { seo } = getDictionary(locale);
  const cleanSubPath = stripQueryAndHash(subPath);
  const canonicalPath = buildLocalizedPath(locale, cleanSubPath);
  const pageTitle = normalizeOptionalOverride(overrides?.title);
  const description = normalizeOptionalOverride(overrides?.description) ?? seo.description;
  const socialTitle = pageTitle ? seo.titleTemplate.replace("%s", () => pageTitle) : seo.title;

  return {
    metadataBase: new URL(SITE_URL),
    alternates: {
      canonical: canonicalPath,
      languages: {
        de: buildLocalizedPath("de", cleanSubPath),
        en: buildLocalizedPath("en", cleanSubPath),
        "x-default": buildLocalizedPath(DEFAULT_LOCALE, cleanSubPath),
      },
    },
    title: pageTitle ?? {
      default: seo.title,
      template: seo.titleTemplate,
    },
    description,
    openGraph: {
      type: "website",
      siteName: APP_NAME,
      title: socialTitle,
      description,
      url: canonicalPath,
      locale: OPEN_GRAPH_LOCALE[locale],
      alternateLocale: getAlternateOpenGraphLocales(locale),
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
    },
    appleWebApp: APPLE_WEB_APP,
    icons: SITE_ICONS,
  };
}

export function buildDirectoryMetadata(locale: Locale): Metadata {
  assertServerRuntime("Localized SEO metadata");
  return buildLocalizedMetadata(locale, "/autobahn", {
    title: translate(locale, "seo.directoryTitle"),
    description: translate(locale, "seo.directoryDescription"),
  });
}

export function buildCorridorMetadata(locale: Locale, roadId: string): Metadata {
  assertServerRuntime("Localized SEO metadata");
  const canonicalSlug = toAutobahnSlug(roadId);
  const normalizedRoadId = canonicalSlug.toUpperCase();
  return buildLocalizedMetadata(locale, `/autobahn/${canonicalSlug}`, {
    title: translate(locale, "seo.corridorTitle", { roadId: normalizedRoadId }),
    description: translate(locale, "seo.corridorDescription", { roadId: normalizedRoadId }),
  });
}

export function buildRouteMetadata(locale: Locale, preset: TripRoutePreset): Metadata {
  assertServerRuntime("Localized SEO metadata");
  const origin = preset.originName[locale];
  const destination = preset.destinationName[locale];
  return buildLocalizedMetadata(locale, `/route/${preset.slug}`, {
    title: translate(locale, "seo.routeTitle", { origin, destination }),
    description: translate(locale, "seo.routeDescription", { origin, destination }),
  });
}

export interface ParentSocialMetadata {
  readonly openGraph?: {
    readonly images?: NonNullable<ResolvedMetadata["openGraph"]>["images"];
  } | null;
  readonly twitter?: {
    readonly images?: NonNullable<ResolvedMetadata["twitter"]>["images"];
  } | null;
}

export type ResolvingParentSocialMetadata = Promise<ParentSocialMetadata>;

export async function inheritParentSocialImages(
  metadata: Metadata,
  parent: ResolvingParentSocialMetadata,
): Promise<Metadata> {
  assertServerRuntime("Localized SEO metadata");

  const resolvedParent = await parent;
  const parentOpenGraphImages = resolvedParent.openGraph?.images;
  const parentTwitterImages = resolvedParent.twitter?.images;
  const shouldInheritOpenGraph =
    metadata.openGraph !== undefined &&
    metadata.openGraph !== null &&
    metadata.openGraph.images === undefined &&
    Array.isArray(parentOpenGraphImages) &&
    parentOpenGraphImages.length > 0;
  const shouldInheritTwitter =
    metadata.twitter !== undefined &&
    metadata.twitter !== null &&
    metadata.twitter.images === undefined &&
    Array.isArray(parentTwitterImages) &&
    parentTwitterImages.length > 0;

  return {
    ...metadata,
    ...(shouldInheritOpenGraph
      ? {
          openGraph: {
            ...metadata.openGraph,
            images: parentOpenGraphImages,
          },
        }
      : {}),
    ...(shouldInheritTwitter
      ? {
          twitter: {
            ...metadata.twitter,
            images: parentTwitterImages,
          },
        }
      : {}),
  };
}
