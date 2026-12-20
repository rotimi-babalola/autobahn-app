import { MAP_MARKER_COLORS } from "./map-markers";

export const DESTINATION_SQUARE_IMAGE_ID = "autobahn-destination-square";

export const MAP_ICON_IDS = {
  closure: "autobahn-icon-closure",
  warning: "autobahn-icon-warning",
  roadwork: "autobahn-icon-roadwork",
  fuelStop: "autobahn-icon-fuel-stop",
  evStop: "autobahn-icon-ev-stop",
  weatherNormal: "autobahn-icon-weather-normal",
  weatherHazard: "autobahn-icon-weather-hazard",
  weatherIce: "autobahn-icon-weather-ice",
} as const;

export type MapIconId = (typeof MAP_ICON_IDS)[keyof typeof MAP_ICON_IDS];

export interface RgbaImageData {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

// 12x12 monochrome glyph bitmaps upscaled 2x to 24x24 RGBA sprites (12x12 logical px at pixelRatio 2).
const CLOSURE_GLYPH = [
  "............",
  "............",
  "............",
  "............",
  "..########..",
  "..########..",
  "..########..",
  "..########..",
  "............",
  "............",
  "............",
  "............",
] as const;

const WARNING_GLYPH = [
  "............",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  ".....##.....",
  "............",
  ".....##.....",
  ".....##.....",
  "............",
  "............",
] as const;

const ROADWORK_GLYPH = [
  "............",
  ".....##.....",
  ".....##.....",
  "....####....",
  "....####....",
  "...######...",
  "...##..##...",
  "..########..",
  "..########..",
  ".##########.",
  "............",
  "............",
] as const;

const FUEL_GLYPH = [
  "............",
  "...#####....",
  "...#####.#..",
  "...#...#..#.",
  "...#...#..#.",
  "...#####..#.",
  "...#####..#.",
  "...#####.#..",
  "...#####....",
  "..#######...",
  "............",
  "............",
] as const;

const EV_GLYPH = [
  "............",
  "......###...",
  ".....###....",
  "....###.....",
  "...######...",
  "...######...",
  ".....###....",
  "....###.....",
  "...###......",
  "...##.......",
  "............",
  "............",
] as const;

const CLOUD_GLYPH = [
  "............",
  "............",
  "....####....",
  "...######...",
  "..########..",
  ".##########.",
  ".##########.",
  ".##########.",
  "..########..",
  "............",
  "............",
  "............",
] as const;

const ICE_GLYPH = [
  "............",
  ".....##.....",
  "..#..##..#..",
  "...######...",
  "....####....",
  ".##########.",
  ".##########.",
  "....####....",
  "...######...",
  "..#..##..#..",
  ".....##.....",
  "............",
] as const;

function parseRgbHex(hex: string): readonly [number, number, number] {
  const normalized = hex.replace("#", "");
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ];
}

function rasterizeGlyph(bitmap: readonly string[], hexColor: string): RgbaImageData {
  const scale = 2;
  const baseSize = bitmap.length;
  if (baseSize === 0 || bitmap.some((line) => line.length !== baseSize)) {
    throw new Error(`Glyph bitmap must be a non-empty square grid (rows=${baseSize}).`);
  }

  const size = baseSize * scale;
  const data = new Uint8Array(size * size * 4);
  const [r, g, b] = parseRgbHex(hexColor);

  for (let row = 0; row < baseSize; row += 1) {
    const line = bitmap[row];
    if (line === undefined) {
      continue;
    }
    for (let col = 0; col < baseSize; col += 1) {
      if (line[col] !== "#") {
        continue;
      }
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const offset = ((row * scale + dy) * size + (col * scale + dx)) * 4;
          data[offset] = r;
          data[offset + 1] = g;
          data[offset + 2] = b;
          data[offset + 3] = 255;
        }
      }
    }
  }

  return { width: size, height: size, data };
}

export function createDestinationSquareImage(): RgbaImageData {
  // 34x34px at pixelRatio 2 => 17x17 logical px (2.5px white halo + 12px black square)
  const size = 34;
  const haloWidth = 5;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      const isInnerSquare =
        x >= haloWidth && x < size - haloWidth && y >= haloWidth && y < size - haloWidth;
      const channel = isInnerSquare ? 0 : 255;
      data[offset] = channel;
      data[offset + 1] = channel;
      data[offset + 2] = channel;
      data[offset + 3] = 255;
    }
  }

  return { width: size, height: size, data };
}

export function createMarkerIconImages(): Readonly<Record<MapIconId, RgbaImageData>> {
  return {
    [MAP_ICON_IDS.closure]: rasterizeGlyph(CLOSURE_GLYPH, MAP_MARKER_COLORS.closures.ink),
    [MAP_ICON_IDS.warning]: rasterizeGlyph(WARNING_GLYPH, MAP_MARKER_COLORS.warnings.ink),
    [MAP_ICON_IDS.roadwork]: rasterizeGlyph(ROADWORK_GLYPH, MAP_MARKER_COLORS.roadworks.ink),
    [MAP_ICON_IDS.fuelStop]: rasterizeGlyph(FUEL_GLYPH, MAP_MARKER_COLORS.stops.ink),
    [MAP_ICON_IDS.evStop]: rasterizeGlyph(EV_GLYPH, MAP_MARKER_COLORS.stops.ink),
    [MAP_ICON_IDS.weatherNormal]: rasterizeGlyph(CLOUD_GLYPH, MAP_MARKER_COLORS.weather.ink),
    [MAP_ICON_IDS.weatherHazard]: rasterizeGlyph(
      CLOUD_GLYPH,
      MAP_MARKER_COLORS.weather.hazardAccent,
    ),
    [MAP_ICON_IDS.weatherIce]: rasterizeGlyph(ICE_GLYPH, MAP_MARKER_COLORS.weather.iceAccent),
  };
}
