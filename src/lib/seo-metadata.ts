import "server-only";
import type { Metadata, Viewport } from "next";
import { DEFAULT_LOCALE, getDictionary, SUPPORTED_LOCALES, type Locale } from "@/i18n";
import { APP_NAME } from "@/lib/brand";
import { assertServerRuntime, getServerEnv } from "@/lib/env";
import { buildLocalizedPath, stripQueryAndHash } from "@/lib/locale-routing";

assertServerRuntime("Root SEO metadata");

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

function buildMetadataDocument(params: {
  readonly locale: Locale;
  readonly canonicalUrl: string;
  readonly alternates: NonNullable<Metadata["alternates"]>;
  readonly subject: string;
}): Metadata {
  assertServerRuntime(params.subject);
  const { SITE_URL } = getServerEnv();
  const { seo } = getDictionary(params.locale);

  return {
    metadataBase: new URL(SITE_URL),
    alternates: params.alternates,
    title: {
      default: seo.title,
      template: seo.titleTemplate,
    },
    description: seo.description,
    openGraph: {
      type: "website",
      siteName: APP_NAME,
      title: seo.title,
      description: seo.description,
      url: params.canonicalUrl,
      locale: OPEN_GRAPH_LOCALE[params.locale],
      alternateLocale: getAlternateOpenGraphLocales(params.locale),
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title,
      description: seo.description,
    },
    appleWebApp: APPLE_WEB_APP,
    icons: SITE_ICONS,
  };
}

export function buildLocalizedMetadata(locale: Locale, subPath = ""): Metadata {
  const cleanSubPath = stripQueryAndHash(subPath);
  const canonicalPath = buildLocalizedPath(locale, cleanSubPath);

  return buildMetadataDocument({
    locale,
    canonicalUrl: canonicalPath,
    alternates: {
      canonical: canonicalPath,
      languages: {
        de: buildLocalizedPath("de", cleanSubPath),
        en: buildLocalizedPath("en", cleanSubPath),
        "x-default": buildLocalizedPath(DEFAULT_LOCALE, cleanSubPath),
      },
    },
    subject: "Localized SEO metadata",
  });
}

export function buildRootMetadata(): Metadata {
  return buildMetadataDocument({
    locale: DEFAULT_LOCALE,
    canonicalUrl: "/",
    alternates: {
      canonical: "/",
    },
    subject: "Root SEO metadata",
  });
}
