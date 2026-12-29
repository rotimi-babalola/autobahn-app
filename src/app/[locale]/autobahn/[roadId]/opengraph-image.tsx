import { notFound } from "next/navigation";
import type { ImageResponse } from "next/og";
import { createTranslator, isLocale } from "@/i18n";
import { APP_NAME } from "@/lib/brand";
import {
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  OG_PALETTE,
  OG_RADIUS,
  renderOgCardResponse,
} from "@/lib/og-image";
import { resolveCanonicalStaticAutobahnId } from "@/lib/static-autobahn-roads";

export const alt = `${APP_NAME} — Live German Autobahn corridor closures, roadworks, weather alerts, and fuel or EV stops`;

export const size = OG_IMAGE_SIZE;

export const contentType = OG_IMAGE_CONTENT_TYPE;

export const dynamicParams = true;

export function generateStaticParams(): Array<{ roadId: string }> {
  return [];
}

interface CorridorOpenGraphImageParams {
  readonly locale: string;
  readonly roadId: string;
}

interface CorridorOpenGraphImageProps {
  readonly params: Promise<CorridorOpenGraphImageParams> | CorridorOpenGraphImageParams;
}

export default async function CorridorOpenGraphImage({
  params,
}: CorridorOpenGraphImageProps): Promise<ImageResponse> {
  const { locale, roadId: rawRoadId } = await params;

  if (!isLocale(locale)) {
    notFound();
  }

  // Strictly accept canonical lowercase slugs in the bundled offline static
  // catalog (2 × 119 = 238 bounded URLs) so OG image generation performs zero
  // external fetches and non-canonical casing/whitespace variants cannot
  // fragment caches or amplify CPU usage.
  const normalizedRoadId = resolveCanonicalStaticAutobahnId(rawRoadId);
  if (normalizedRoadId === undefined) {
    notFound();
  }

  const t = createTranslator(locale);

  return renderOgCardResponse({
    padding: "56px 72px",
    headerBrandContent: (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "4px",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: "28px",
            fontWeight: 700,
            color: OG_PALETTE.inkOnDark,
          }}
        >
          {APP_NAME}
        </div>
        <div
          style={{
            display: "flex",
            fontSize: "21px",
            fontWeight: 500,
            color: OG_PALETTE.mute,
          }}
        >
          {t("corridorOg.regionLabel")}
        </div>
      </div>
    ),
    headerBadge: {
      label: t("corridorOg.localeBadge"),
      fontWeight: 700,
    },
    body: (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "22px",
          maxWidth: "1040px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: "24px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              whiteSpace: "nowrap",
              backgroundColor: OG_PALETTE.inkOnDark,
              color: OG_PALETTE.canvas,
              borderRadius: OG_RADIUS.card,
              padding: "14px 30px",
              fontSize: "52px",
              fontWeight: 700,
              lineHeight: 1,
            }}
          >
            {normalizedRoadId}
          </div>

          <div
            style={{
              display: "flex",
              fontSize: "48px",
              fontWeight: 700,
              lineHeight: 1.12,
              color: OG_PALETTE.inkOnDark,
              flexShrink: 1,
            }}
          >
            {t("corridorPage.heading", { roadId: normalizedRoadId })}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            fontSize: "28px",
            fontWeight: 400,
            lineHeight: 1.38,
            color: OG_PALETTE.mute,
          }}
        >
          {t("corridorPage.subtitle", { roadId: normalizedRoadId })}
        </div>
      </div>
    ),
    featurePills: [
      { label: t("corridorOg.pills.closuresRoadworks") },
      { label: t("corridorOg.pills.weatherAlerts") },
      { label: t("corridorOg.pills.fuelEvStops") },
    ],
    pillPadding: "14px 24px",
  });
}
