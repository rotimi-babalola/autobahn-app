import type { ImageResponse } from "next/og";
import { APP_NAME } from "@/lib/brand";
import {
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  OG_PALETTE,
  renderOgCardResponse,
  type OgFeaturePill,
} from "@/lib/og-image";

export const alt = `${APP_NAME}, live German Autobahn closures, roadworks, weather alerts, and off-exit fuel or EV stops`;

export const size = OG_IMAGE_SIZE;

export const contentType = OG_IMAGE_CONTENT_TYPE;

const FEATURE_PILLS: readonly OgFeaturePill[] = [
  { label: "Live closures & roadworks" },
  { label: "DWD weather & NINA alerts" },
  { label: "Off-exit fuel & EV stops" },
];

export default async function OpenGraphImage(): Promise<ImageResponse> {
  return renderOgCardResponse({
    padding: "64px 72px",
    headerBrandContent: (
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: "12px",
          fontSize: "24px",
          fontWeight: 500,
          color: OG_PALETTE.mute,
        }}
      >
        <div style={{ display: "flex" }}>Germany</div>
      </div>
    ),
    headerBadge: {
      label: "EN / DE",
      fontWeight: 500,
    },
    body: (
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
    ),
    featurePills: FEATURE_PILLS,
  });
}
