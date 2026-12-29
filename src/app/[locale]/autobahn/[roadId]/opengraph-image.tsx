import { notFound } from "next/navigation";
import { ImageResponse } from "next/og";
import { createTranslator, isLocale } from "@/i18n";
import { resolveStaticCorridorRoadId } from "@/lib/autobahn-catalog";
import { APP_NAME } from "@/lib/brand";
import {
  INTER_FONT_FAMILY,
  loadInterFonts,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  OG_PALETTE,
  OG_RADIUS,
  renderOgBrandMark,
} from "@/lib/og-image";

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

  const normalizedRoadId = resolveStaticCorridorRoadId(rawRoadId);
  if (normalizedRoadId === undefined) {
    notFound();
  }

  const t = createTranslator(locale);
  const fonts = await loadInterFonts();

  const featurePills = [
    t("corridorOg.pills.closuresRoadworks"),
    t("corridorOg.pills.weatherAlerts"),
    t("corridorOg.pills.fuelEvStops"),
  ] as const;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: OG_PALETTE.canvas,
        color: OG_PALETTE.inkOnDark,
        padding: "56px 72px",
        fontFamily: INTER_FONT_FAMILY,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: "20px",
          }}
        >
          {renderOgBrandMark()}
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
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: OG_PALETTE.elevated,
            color: OG_PALETTE.inkOnDark,
            borderRadius: OG_RADIUS.pill,
            padding: "12px 24px",
            fontSize: "22px",
            fontWeight: 700,
          }}
        >
          {t("corridorOg.localeBadge")}
        </div>
      </div>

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

      <div
        style={{
          display: "flex",
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "16px",
        }}
      >
        {featurePills.map((label) => (
          <div
            key={label}
            style={{
              display: "flex",
              alignItems: "center",
              backgroundColor: OG_PALETTE.elevated,
              color: OG_PALETTE.inkOnDark,
              borderRadius: OG_RADIUS.pill,
              padding: "14px 24px",
              fontSize: "21px",
              fontWeight: 500,
            }}
          >
            {label}
          </div>
        ))}
      </div>
    </div>,
    {
      ...size,
      fonts,
    },
  );
}
