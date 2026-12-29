import { ImageResponse } from "next/og";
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

export const alt = `${APP_NAME} — Live German Autobahn closures, roadworks, weather alerts, and off-exit fuel or EV stops`;

export const size = OG_IMAGE_SIZE;

export const contentType = OG_IMAGE_CONTENT_TYPE;

interface FeaturePill {
  readonly label: string;
  readonly dotColor: "#e11900" | "#f59e0b" | "#05944f";
}

const FEATURE_PILLS: readonly FeaturePill[] = [
  { label: "Live closures & roadworks", dotColor: "#e11900" },
  { label: "DWD weather & NINA alerts", dotColor: "#f59e0b" },
  { label: "Off-exit fuel & EV stops", dotColor: "#05944f" },
];

export default async function OpenGraphImage(): Promise<ImageResponse> {
  const fonts = await loadInterFonts();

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
        padding: "64px 72px",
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
              fontSize: "24px",
              fontWeight: 500,
              color: OG_PALETTE.mute,
            }}
          >
            Germany · Live route intelligence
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
            fontWeight: 500,
          }}
        >
          EN / DE
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "24px",
          maxWidth: "1000px",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: "82px",
            fontWeight: 700,
            lineHeight: 1.05,
            color: OG_PALETTE.inkOnDark,
          }}
        >
          {APP_NAME}
        </div>

        <div
          style={{
            display: "flex",
            fontSize: "30px",
            fontWeight: 400,
            lineHeight: 1.38,
            color: OG_PALETTE.mute,
          }}
        >
          Live closures, roadworks, ETA-aligned weather &amp; NINA alerts, holiday congestion, and
          off-exit fuel or EV stops.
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
        {FEATURE_PILLS.map((pill) => (
          <div
            key={pill.label}
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: "12px",
              backgroundColor: OG_PALETTE.elevated,
              color: OG_PALETTE.inkOnDark,
              borderRadius: OG_RADIUS.pill,
              padding: "15px 24px",
              fontSize: "21px",
              fontWeight: 500,
            }}
          >
            <div
              style={{
                width: "12px",
                height: "12px",
                borderRadius: OG_RADIUS.pill,
                backgroundColor: pill.dotColor,
              }}
            />
            <div style={{ display: "flex" }}>{pill.label}</div>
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
