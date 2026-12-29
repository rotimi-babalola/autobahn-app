import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { assembleTripPlan, mergeDegradedSources } from "@/lib/trip-plan";
import { AppShell } from "@/components/AppShell";
import { SubpageBreadcrumb } from "@/components/SubpageBreadcrumb";
import { createTranslator, isLocale, type Locale } from "@/i18n";
import { resolveCorridorRoad, type AutobahnRoadCatalogResult } from "@/lib/autobahn-catalog";
import { buildLocalizedPath } from "@/lib/locale-routing";
import { buildCorridorMetadata } from "@/lib/seo-metadata";
import { buildCorridorRoute } from "@/modules/route-engine";
import type { TripPlanResponse } from "@/types/trip-plan";

export const dynamicParams = true;
export const revalidate = 300;

export function generateStaticParams(): Array<{ roadId: string }> {
  return [];
}

const DEFAULT_CORRIDOR_VEHICLE_TYPE = "e10" as const;

const resolveCorridorRoadForRequest = cache(resolveCorridorRoad);

interface CorridorPageParams {
  readonly params: Promise<{
    readonly locale: string;
    readonly roadId: string;
  }>;
}

interface ResolvedCorridorPageContext {
  readonly locale: Locale;
  readonly roadId: string;
  readonly catalog: AutobahnRoadCatalogResult;
}

async function resolveValidCorridorPageContext(
  params: CorridorPageParams["params"],
): Promise<ResolvedCorridorPageContext> {
  const { locale, roadId } = await params;
  if (!isLocale(locale)) {
    notFound();
  }

  const resolution = await resolveCorridorRoadForRequest(roadId);
  if (resolution.status === "not_found") {
    notFound();
  }

  if (resolution.status === "redirect") {
    permanentRedirect(buildLocalizedPath(locale, `/autobahn/${resolution.canonicalSlug}`));
  }

  return {
    locale,
    roadId: resolution.roadId,
    catalog: resolution.catalog,
  };
}

export async function generateMetadata({ params }: CorridorPageParams): Promise<Metadata> {
  const { locale, roadId } = await resolveValidCorridorPageContext(params);
  return buildCorridorMetadata(locale, roadId);
}

export default async function AutobahnCorridorPage({ params }: CorridorPageParams) {
  const { locale, roadId, catalog } = await resolveValidCorridorPageContext(params);

  const route = await buildCorridorRoute(roadId, new Date().toISOString());
  const assembledPlan = await assembleTripPlan(route, DEFAULT_CORRIDOR_VEHICLE_TYPE);
  const plan: TripPlanResponse = catalog.isDegraded
    ? {
        ...assembledPlan,
        degradedSources: mergeDegradedSources(assembledPlan.degradedSources, ["autobahn"]),
      }
    : assembledPlan;

  const t = createTranslator(locale);

  return (
    <AppShell
      key={roadId}
      initialMode="corridor"
      initialVehicleType={DEFAULT_CORRIDOR_VEHICLE_TYPE}
      initialCorridorDraft={{ roadId }}
      initialRoads={catalog.roads}
      initialRequestState={{ status: "ready", plan }}
      pageHeader={{
        title: t("corridorPage.heading", { roadId }),
        subtitle: t("corridorPage.subtitle", { roadId }),
        breadcrumb: <SubpageBreadcrumb locale={locale} currentLabel={roadId} />,
      }}
    />
  );
}
