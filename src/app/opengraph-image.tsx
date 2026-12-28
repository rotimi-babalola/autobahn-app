import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { APP_NAME } from "@/lib/brand";

export const alt = `${APP_NAME} — Live German Autobahn closures, roadworks, weather alerts, and off-exit fuel or EV stops`;

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = "image/png";

const INTER_FONT_FAMILY = "Inter";

const OG_PALETTE = {
  canvas: "#000000",
  elevated: "#282828",
  inkOnDark: "#ffffff",
  mute: "#afafaf",
} as const;

const OG_RADIUS = {
  card: "16px",
  pill: "999px",
} as const;

interface InterFontSpec {
  readonly weight: 400 | 500 | 700;
  readonly filename: string;
}

const INTER_FONT_SPECS: readonly InterFontSpec[] = [
  { weight: 400, filename: "inter-latin-400-normal.woff" },
  { weight: 500, filename: "inter-latin-500-normal.woff" },
  { weight: 700, filename: "inter-latin-700-normal.woff" },
];

type ImageResponseFonts = NonNullable<
  NonNullable<ConstructorParameters<typeof ImageResponse>[1]>["fonts"]
>;

let cachedInterFontsPromise: Promise<ImageResponseFonts> | null = null;

function loadInterFonts(): Promise<ImageResponseFonts> {
  if (!cachedInterFontsPromise) {
    const fontsDir = path.join(process.cwd(), "src", "assets", "fonts");
    cachedInterFontsPromise = Promise.all(
      INTER_FONT_SPECS.map(async (spec) => ({
        name: INTER_FONT_FAMILY,
        data: await readFile(path.join(fontsDir, spec.filename)),
        weight: spec.weight,
        style: "normal" as const,
      })),
    ).catch((error: unknown) => {
      cachedInterFontsPromise = null;
      throw error;
    });
  }
  return cachedInterFontsPromise;
}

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
          <div
            style={{
              width: "80px",
              height: "80px",
              borderRadius: OG_RADIUS.card,
              backgroundColor: OG_PALETTE.elevated,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg
              width="68"
              height="68"
              viewBox="0 0 512 512"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d="M176 416L220 96H244L224 416H176Z" fill={OG_PALETTE.inkOnDark} />
              <path d="M336 416L292 96H268L288 416H336Z" fill={OG_PALETTE.inkOnDark} />
              <rect x="248" y="136" width="16" height="52" rx="8" fill={OG_PALETTE.inkOnDark} />
              <rect x="248" y="230" width="16" height="56" rx="8" fill={OG_PALETTE.inkOnDark} />
              <rect x="248" y="330" width="16" height="62" rx="8" fill={OG_PALETTE.inkOnDark} />
            </svg>
          </div>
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
