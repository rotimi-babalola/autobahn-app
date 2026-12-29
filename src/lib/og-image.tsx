import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ImageResponse } from "next/og";
import { assertServerRuntime } from "@/lib/env";

assertServerRuntime("Open Graph image helper");

export const OG_IMAGE_SIZE = {
  width: 1200,
  height: 630,
} as const;

export const OG_IMAGE_CONTENT_TYPE = "image/png" as const;

export const INTER_FONT_FAMILY = "Inter" as const;

export const OG_PALETTE = {
  canvas: "#000000",
  elevated: "#282828",
  inkOnDark: "#ffffff",
  mute: "#afafaf",
} as const;

export const OG_RADIUS = {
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

export type ImageResponseFonts = NonNullable<
  NonNullable<ConstructorParameters<typeof ImageResponse>[1]>["fonts"]
>;

let cachedInterFontsPromise: Promise<ImageResponseFonts> | null = null;

export async function loadInterFonts(): Promise<ImageResponseFonts> {
  assertServerRuntime("Open Graph image helper");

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

export function renderOgBrandMark() {
  return (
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
  );
}
