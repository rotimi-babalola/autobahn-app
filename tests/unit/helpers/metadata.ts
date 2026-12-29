import type { ResolvedMetadata, ResolvingMetadata } from "next";

type ResolvedOpenGraphImages = NonNullable<NonNullable<ResolvedMetadata["openGraph"]>["images"]>;
type ResolvedTwitterImages = NonNullable<NonNullable<ResolvedMetadata["twitter"]>["images"]>;

export interface ParentSocialImageFixture {
  readonly openGraphImages?: ResolvedOpenGraphImages;
  readonly twitterImages?: ResolvedTwitterImages;
}

export const ROOT_OG_IMAGES_FIXTURE = [
  {
    url: new URL("https://bahnblick.de/opengraph-image"),
    width: 1200,
    height: 630,
    alt: "Bahnblick — Live German Autobahn conditions",
    type: "image/png",
  },
];

const EMPTY_TITLE = { absolute: "", template: null };

/**
 * Builds a type-safe `ResolvingMetadata` promise for unit testing Next.js
 * `generateMetadata(props, parent)` without any `as unknown as` casts.
 */
export function createResolvingMetadata(fixture?: ParentSocialImageFixture): ResolvingMetadata {
  const resolved: ResolvedMetadata = {
    metadataBase: null,
    title: null,
    description: null,
    applicationName: null,
    authors: null,
    generator: null,
    keywords: null,
    referrer: null,
    themeColor: null,
    colorScheme: null,
    viewport: null,
    creator: null,
    publisher: null,
    robots: null,
    alternates: null,
    icons: null,
    openGraph:
      fixture?.openGraphImages !== undefined
        ? {
            type: "website",
            title: EMPTY_TITLE,
            url: null,
            images: fixture.openGraphImages,
          }
        : null,
    manifest: null,
    twitter:
      fixture?.twitterImages !== undefined
        ? {
            card: "summary_large_image",
            site: null,
            siteId: null,
            creator: null,
            creatorId: null,
            description: null,
            title: EMPTY_TITLE,
            images: fixture.twitterImages,
          }
        : null,
    facebook: null,
    pinterest: null,
    verification: null,
    appleWebApp: null,
    formatDetection: null,
    itunes: null,
    abstract: null,
    appLinks: null,
    archives: null,
    assets: null,
    bookmarks: null,
    pagination: {
      previous: null,
      next: null,
    },
    category: null,
    classification: null,
    other: null,
  };

  return Promise.resolve(resolved);
}
