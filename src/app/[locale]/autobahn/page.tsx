import type { Metadata, ResolvingMetadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import {
  createFormatters,
  createTranslator,
  isLocale,
  translateDegradedSource,
  type Locale,
} from "@/i18n";
import { getAutobahnRoadCatalog } from "@/lib/autobahn-catalog";
import { groupAutobahnRoads, toAutobahnSlug } from "@/lib/domain";
import { buildLocalizedPath } from "@/lib/locale-routing";
import { buildDirectoryMetadata, inheritParentSocialImages } from "@/lib/seo-metadata";
import { listTripPresets } from "@/lib/trip-presets";

export const dynamicParams = false;
export const revalidate = 3600;

interface DirectoryPageParams {
  readonly params: Promise<{
    readonly locale: string;
  }>;
}

async function resolveDirectoryLocale(params: DirectoryPageParams["params"]): Promise<Locale> {
  const { locale } = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  return locale;
}

export async function generateMetadata(
  { params }: DirectoryPageParams,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const locale = await resolveDirectoryLocale(params);
  return inheritParentSocialImages(buildDirectoryMetadata(locale), parent);
}

interface NetworkGroupDefinition {
  readonly key: "national" | "regional" | "urban";
  readonly headingId: string;
  readonly heading: string;
  readonly description: string;
  readonly roads: readonly string[];
}

export default async function AutobahnDirectoryPage({ params }: DirectoryPageParams) {
  const locale = await resolveDirectoryLocale(params);
  const catalog = await getAutobahnRoadCatalog();
  const groups = groupAutobahnRoads(catalog.roads);
  const presets = listTripPresets();

  const t = createTranslator(locale);
  const format = createFormatters(locale);
  const renderedRoadCount = groups.national.length + groups.regional.length + groups.urban.length;

  const networkGroups: readonly NetworkGroupDefinition[] = [
    {
      key: "national",
      headingId: "directory-group-national",
      heading: t("directoryPage.groups.nationalHeading"),
      description: t("directoryPage.groups.nationalDescription"),
      roads: groups.national,
    },
    {
      key: "regional",
      headingId: "directory-group-regional",
      heading: t("directoryPage.groups.regionalHeading"),
      description: t("directoryPage.groups.regionalDescription"),
      roads: groups.regional,
    },
    {
      key: "urban",
      headingId: "directory-group-urban",
      heading: t("directoryPage.groups.urbanHeading"),
      description: t("directoryPage.groups.urbanDescription"),
      roads: groups.urban,
    },
  ];

  return (
    <div className="flex min-h-dvh w-full flex-col bg-canvas text-ink">
      <AppHeader brandAsHeading={false} />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 pb-12 pt-24 sm:px-6 lg:px-8 lg:pt-8">
        <div className="flex flex-col gap-2 border-b border-surface-pressed pb-6">
          <h1 className="font-display text-2xl font-bold leading-tight text-ink sm:text-3xl">
            {t("directoryPage.heading")}
          </h1>
          <p className="max-w-3xl text-sm leading-6 text-ink-body sm:text-base">
            {t("directoryPage.subtitle", {
              roadCount: format.number(renderedRoadCount),
              routeCount: format.number(presets.length),
            })}
          </p>
        </div>

        {catalog.isDegraded ? (
          <div
            role="status"
            aria-live="polite"
            data-directory-degraded-notice="true"
            className="rounded-card-sm border border-surface-pressed bg-surface-subtle p-4"
          >
            <p className="text-sm font-medium text-ink">{t("degradedSources.bannerTitle")}</p>
            <p className="mt-1 text-xs leading-5 text-ink-body">
              {t("directoryPage.degradedNotice", {
                source: translateDegradedSource(locale, "autobahn"),
              })}
            </p>
          </div>
        ) : null}

        {groups.major.length > 0 ? (
          <section
            aria-labelledby="directory-major-heading"
            data-directory-section="major"
            className="flex flex-col gap-4 rounded-card border border-surface-pressed bg-canvas p-5 sm:p-6"
          >
            <div className="flex flex-col gap-1">
              <h2
                id="directory-major-heading"
                className="font-display text-lg font-bold text-ink sm:text-xl"
              >
                {t("directoryPage.majorHeading")}
              </h2>
              <p className="text-sm text-ink-body">{t("directoryPage.majorDescription")}</p>
            </div>

            <ul className="flex flex-wrap gap-2.5">
              {groups.major.map((roadId) => (
                <li key={roadId}>
                  <Link
                    href={buildLocalizedPath(locale, `/autobahn/${toAutobahnSlug(roadId)}`)}
                    aria-label={t("directoryPage.roadLinkLabel", { roadId })}
                    className="tabular-nums inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-pill border-2 border-uber-black bg-canvas px-5 text-sm font-bold text-ink transition-colors hover:bg-surface-soft"
                  >
                    {roadId}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section
          aria-labelledby="directory-network-heading"
          data-directory-section="network"
          className="flex flex-col gap-5"
        >
          <h2
            id="directory-network-heading"
            className="font-display text-lg font-bold text-ink sm:text-xl"
          >
            {t("directoryPage.networkHeading")}
          </h2>

          <div className="flex flex-col gap-5">
            {networkGroups
              .filter((group) => group.roads.length > 0)
              .map((group) => (
                <section
                  key={group.key}
                  aria-labelledby={group.headingId}
                  data-directory-group={group.key}
                  className="flex flex-col gap-4 rounded-card border border-surface-pressed bg-canvas p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-col gap-1">
                      <h3
                        id={group.headingId}
                        className="font-display text-base font-bold text-ink"
                      >
                        {group.heading}
                      </h3>
                      <p className="text-xs leading-5 text-ink-body">{group.description}</p>
                    </div>
                    <span className="tabular-nums inline-flex items-center rounded-pill bg-surface-subtle px-3 py-1 text-xs font-medium text-ink-body">
                      {t("directoryPage.groupCount", { count: format.number(group.roads.length) })}
                    </span>
                  </div>

                  <ul className="flex flex-wrap gap-2">
                    {group.roads.map((roadId) => (
                      <li key={roadId}>
                        <Link
                          href={buildLocalizedPath(locale, `/autobahn/${toAutobahnSlug(roadId)}`)}
                          aria-label={t("directoryPage.roadLinkLabel", { roadId })}
                          className="tabular-nums inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-pill bg-surface-soft px-3.5 text-sm font-medium text-ink transition-colors hover:bg-surface-pressed"
                        >
                          {roadId}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        </section>

        <section
          aria-labelledby="directory-routes-heading"
          data-directory-section="routes"
          className="flex flex-col gap-4 rounded-card border border-surface-pressed bg-canvas p-5 sm:p-6"
        >
          <div className="flex flex-col gap-1">
            <h2
              id="directory-routes-heading"
              className="font-display text-lg font-bold text-ink sm:text-xl"
            >
              {t("directoryPage.popularRoutesHeading")}
            </h2>
            <p className="text-sm text-ink-body">{t("directoryPage.popularRoutesDescription")}</p>
          </div>

          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {presets.map((preset) => {
              const origin = preset.originName[locale];
              const destination = preset.destinationName[locale];

              return (
                <li key={preset.slug}>
                  <Link
                    href={buildLocalizedPath(locale, `/route/${preset.slug}`)}
                    aria-label={t("directoryPage.routeLinkLabel", { origin, destination })}
                    className="flex min-h-[44px] min-w-[44px] w-full flex-col justify-center gap-1 rounded-card-sm border border-surface-pressed bg-surface-subtle px-4 py-3 text-left transition-colors hover:border-uber-black hover:bg-surface-soft"
                  >
                    <span className="text-sm font-medium text-ink">
                      {origin} → {destination}
                    </span>
                    <span className="tabular-nums text-xs text-ink-body">
                      {preset.fallbackAutobahnIds.join(" · ")}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </div>
  );
}
