import type { Metadata, ResolvingMetadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { SubpageBreadcrumb } from "@/components/SubpageBreadcrumb";
import { createTranslator, isLocale, type Locale } from "@/i18n";
import { buildLocalizedPath } from "@/lib/locale-routing";
import { buildRouteMetadata, inheritParentSocialImages } from "@/lib/seo-metadata";
import { assembleTripPlan } from "@/lib/trip-plan";
import {
  buildFallbackTripRoute,
  resolveTripPresetSlug,
  type TripRoutePreset,
} from "@/lib/trip-presets";
import { buildTripRoute, type RouteContext } from "@/modules/route-engine";

export const dynamicParams = true;
export const revalidate = 300;

export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

const DEFAULT_ROUTE_VEHICLE_TYPE = "e10" as const;

interface RoutePageParams {
  readonly params: Promise<{
    readonly locale: string;
    readonly slug: string;
  }>;
}

interface ResolvedRoutePageContext {
  readonly locale: Locale;
  readonly preset: TripRoutePreset;
}

async function resolveValidRoutePageContext(
  params: RoutePageParams["params"],
): Promise<ResolvedRoutePageContext> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) {
    notFound();
  }

  const resolution = resolveTripPresetSlug(slug);
  if (resolution.status === "not_found") {
    notFound();
  }

  if (resolution.status === "redirect") {
    permanentRedirect(buildLocalizedPath(locale, `/route/${resolution.canonicalSlug}`));
  }

  return {
    locale,
    preset: resolution.preset,
  };
}

export async function generateMetadata(
  { params }: RoutePageParams,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { locale, preset } = await resolveValidRoutePageContext(params);
  return inheritParentSocialImages(buildRouteMetadata(locale, preset), parent);
}

export default async function PopularRoutePage({ params }: RoutePageParams) {
  const { locale, preset } = await resolveValidRoutePageContext(params);
  const nowIso = new Date().toISOString();

  let route: RouteContext;
  let isRouteDegraded = false;

  try {
    const computedRoute = await buildTripRoute(
      preset.origin.point,
      preset.destination.point,
      nowIso,
    );
    route = {
      ...computedRoute,
      origin: preset.origin,
      destination: preset.destination,
    };
  } catch {
    route = buildFallbackTripRoute(preset, nowIso);
    isRouteDegraded = true;
  }

  const plan = await assembleTripPlan(route, DEFAULT_ROUTE_VEHICLE_TYPE, {
    routeDegraded: isRouteDegraded,
  });

  const t = createTranslator(locale);
  const originName = preset.originName[locale];
  const destinationName = preset.destinationName[locale];

  return (
    <AppShell
      key={preset.slug}
      initialMode="trip"
      initialVehicleType={DEFAULT_ROUTE_VEHICLE_TYPE}
      initialTripDraft={{
        originText: preset.origin.label,
        originSuggestion: preset.origin,
        destinationText: preset.destination.label,
        destinationSuggestion: preset.destination,
      }}
      initialRequestState={{ status: "ready", plan }}
      pageHeader={{
        title: t("routePage.heading", { origin: originName, destination: destinationName }),
        subtitle: t("routePage.subtitle", { origin: originName, destination: destinationName }),
        breadcrumb: (
          <SubpageBreadcrumb locale={locale} currentLabel={`${originName} → ${destinationName}`} />
        ),
      }}
    />
  );
}
