import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(CURRENT_DIR, "../fixtures");

function loadJsonFixture(relativePath) {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, relativePath), "utf8"));
}

const ROADS_FIXTURE = loadJsonFixture("autobahn/roads.json");
const OSRM_MUNICH_HAMBURG_FIXTURE = loadJsonFixture("osrm/munich-hamburg-750km.json");
const OSRM_FRANKFURT_COLOGNE_FIXTURE = {
  code: "Ok",
  routes: [
    {
      distance: 190_400,
      duration: 7_200,
      geometry: {
        type: "LineString",
        coordinates: [
          [8.6821, 50.1109],
          [8.585, 50.048],
          [8.332, 50.118],
          [8.075, 50.381],
          [7.612, 50.451],
          [7.265, 50.642],
          [7.0321, 50.9413],
          [6.9603, 50.9375],
        ],
      },
      legs: [
        {
          distance: 190_400,
          duration: 7_200,
          steps: [
            { distance: 5_000, duration: 360, name: "B 43", ref: "B 43" },
            { distance: 180_400, duration: 6_480, name: "Autobahn A3", ref: "A 3;E 35" },
            { distance: 5_000, duration: 360, name: "A 559", ref: "A 559" },
          ],
        },
      ],
    },
  ],
};
const A3_SERVICES = {
  roadworks: loadJsonFixture("autobahn/a3-roadworks.json"),
  closure: loadJsonFixture("autobahn/a3-closure.json"),
  warning: loadJsonFixture("autobahn/a3-warning.json"),
  parking_lorry: loadJsonFixture("autobahn/a3-parking-lorry.json"),
  electric_charging_station: loadJsonFixture("autobahn/a3-electric-charging-station.json"),
};

const A7_SERVICES = {
  roadworks: {
    roadworks: [
      {
        identifier: "rw-a7-kassel",
        title: "A7 | Kasseler Berge - Hann. Münden",
        subtitle: "Fahrbahnerneuerung",
        description: ["Verengte Fahrstreifen Richtung Norden"],
        coordinate: { lat: "51.4180", long: "9.6920" },
        isBlocked: "false",
        startTimestamp: "2026-04-12T06:00:00.000+0200",
      },
    ],
  },
  closure: {
    closure: [
      {
        identifier: "cl-a7-fulda",
        title: "A7 | AS Fulda-Mitte",
        subtitle: "Sperrung Ausfahrt Richtung Kassel",
        description: ["Umleitung über Fulda-Süd"],
        coordinate: { lat: "50.5558", long: "9.6808" },
        isBlocked: "true",
        startTimestamp: "2026-04-15T20:00:00.000+0200",
      },
    ],
  },
  warning: {
    warning: [
      {
        identifier: "warn-a7-hannover",
        title: "A7 | Kreuz Hannover-Ost",
        subtitle: "Stau 4 km",
        description: ["Hohes Verkehrsaufkommen Richtung Hamburg"],
        coordinate: { lat: "52.4200", long: "9.7800" },
        isBlocked: "false",
      },
      {
        identifier: "warn-a7-elbtunnel",
        title: "A7 | Elbtunnel Hamburg",
        subtitle: "Stau 3 km",
        description: ["Hohes Verkehrsaufkommen Richtung Norden"],
        coordinate: { lat: "53.5413", long: "9.9264" },
        isBlocked: "false",
      },
    ],
  },
  parking_lorry: { parking_lorry: [] },
  electric_charging_station: { electric_charging_station: [] },
};

const BRIGHTSKY_WEATHER_TEMPLATE = loadJsonFixture("weather-alerts/brightsky-weather-hourly.json");
const BRIGHTSKY_ALERTS_TEMPLATE = loadJsonFixture("weather-alerts/brightsky-alerts-dwd.json");
const NINA_MOWAS_TEMPLATE = loadJsonFixture("weather-alerts/nina-mowas-mapdata.json");
const NINA_LHP_TEMPLATE = loadJsonFixture("weather-alerts/nina-lhp-mapdata.json");
const NINA_POLICE_TEMPLATE = loadJsonFixture("weather-alerts/nina-police-mapdata.json");
const NINA_GEOJSON_BY_ID = {
  "mow.DE-BY-WUE-SE007-20261115-001": loadJsonFixture(
    "weather-alerts/nina-warning-on-route.geojson.json",
  ),
  "mow.DE-BY-PA-SE009-20261115-002": loadJsonFixture(
    "weather-alerts/nina-warning-far-same-state.geojson.json",
  ),
  "mow.GENERIC-PROXIMITY-20261115-006": loadJsonFixture(
    "weather-alerts/nina-warning-near-route.geojson.json",
  ),
  "lhp.DE-HE-MAIN-20261115-001": loadJsonFixture(
    "weather-alerts/nina-warning-near-route.geojson.json",
  ),
  "pol.DE-BY-WUE-20261115-002": loadJsonFixture(
    "weather-alerts/nina-warning-on-route.geojson.json",
  ),
};

const FEIERTAGE_BY_FIXTURE = loadJsonFixture("holidays/feiertage-by-2026.json");
const FEIERTAGE_HE_FIXTURE = loadJsonFixture("holidays/feiertage-he-2026.json");
const SCHULFERIEN_BY_FIXTURE = loadJsonFixture("holidays/schulferien-by-2026.json");
const SCHULFERIEN_HE_FIXTURE = loadJsonFixture("holidays/schulferien-he-2026.json");
const TANKERKOENIG_FRANKFURT_FIXTURE = loadJsonFixture("tankerkoenig/list-a3-frankfurt.json");
const TANKERKOENIG_WUERZBURG_FIXTURE = loadJsonFixture("tankerkoenig/list-a3-wuerzburg.json");

const HOUR_MS = 3_600_000;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function buildAlignedBrightSkyWeather(parsedUrl) {
  const dateParam = parsedUrl.searchParams.get("date");
  const lastDateParam = parsedUrl.searchParams.get("last_date");
  const requestedStartMs = dateParam ? Date.parse(dateParam) : Number.NaN;
  const requestedEndMs = lastDateParam ? Date.parse(lastDateParam) : Number.NaN;
  const anchorMs =
    Number.isFinite(requestedStartMs) &&
    Number.isFinite(requestedEndMs) &&
    requestedEndMs >= requestedStartMs
      ? Math.round((requestedStartMs + requestedEndMs) / 2)
      : Number.isFinite(requestedStartMs)
        ? requestedStartMs + HOUR_MS
        : Date.now();

  let validIndex = 0;
  const weather = BRIGHTSKY_WEATHER_TEMPLATE.weather.map((entry) => {
    if (!Number.isFinite(Date.parse(entry.timestamp))) {
      return entry;
    }
    const timestamp = new Date(anchorMs + validIndex * HOUR_MS).toISOString();
    validIndex += 1;
    return { ...entry, timestamp };
  });

  return {
    ...BRIGHTSKY_WEATHER_TEMPLATE,
    weather,
  };
}

function buildActiveBrightSkyAlerts() {
  const nowMs = Date.now();
  const onset = new Date(nowMs - HOUR_MS).toISOString();
  const expires = new Date(nowMs + 6 * HOUR_MS).toISOString();
  return {
    alerts: BRIGHTSKY_ALERTS_TEMPLATE.alerts.map((alert) => ({
      ...alert,
      effective: onset,
      onset,
      expires,
    })),
  };
}

function buildActiveNinaMapData(template) {
  const nowMs = Date.now();
  const startDate = new Date(nowMs - HOUR_MS).toISOString();
  const expiresDate = new Date(nowMs + 6 * HOUR_MS).toISOString();
  return template.map((entry) => ({
    ...entry,
    startDate,
    expiresDate,
  }));
}

function resolveUpstreamMock(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") {
    return null;
  }

  if (
    parsed.origin === "https://router.project-osrm.org" &&
    parsed.pathname.startsWith("/route/v1/driving/")
  ) {
    const coordSegment = parsed.pathname.slice("/route/v1/driving/".length);
    const pairMatch =
      /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(
        coordSegment,
      );
    if (pairMatch) {
      const originLon = Number(pairMatch[1]);
      const originLat = Number(pairMatch[2]);
      const destLon = Number(pairMatch[3]);
      const destLat = Number(pairMatch[4]);

      const isMunichHamburg =
        Math.abs(originLat - 48.1351) < 0.05 &&
        Math.abs(originLon - 11.582) < 0.05 &&
        Math.abs(destLat - 53.5511) < 0.05 &&
        Math.abs(destLon - 9.9937) < 0.05;
      if (isMunichHamburg) {
        return jsonResponse(OSRM_MUNICH_HAMBURG_FIXTURE);
      }

      const isFrankfurtCologne =
        Math.abs(originLat - 50.1109) < 0.05 &&
        Math.abs(originLon - 8.6821) < 0.05 &&
        Math.abs(destLat - 50.9375) < 0.05 &&
        Math.abs(destLon - 6.9603) < 0.05;
      if (isFrankfurtCologne) {
        return jsonResponse(OSRM_FRANKFURT_COLOGNE_FIXTURE);
      }

      const midLon = Number(((originLon + destLon) / 2).toFixed(4));
      const midLat = Number(((originLat + destLat) / 2).toFixed(4));
      return jsonResponse({
        code: "Ok",
        routes: [
          {
            distance: 320_000,
            duration: 11_400,
            geometry: {
              type: "LineString",
              coordinates: [
                [originLon, originLat],
                [midLon, midLat],
                [destLon, destLat],
              ],
            },
            legs: [
              {
                distance: 320_000,
                duration: 11_400,
                steps: [{ distance: 320_000, duration: 11_400, name: "Autobahn A3", ref: "A 3" }],
              },
            ],
          },
        ],
      });
    }
  }

  if (parsed.origin === "https://verkehr.autobahn.de") {
    if (parsed.pathname === "/o/autobahn/" || parsed.pathname === "/o/autobahn") {
      return jsonResponse(ROADS_FIXTURE);
    }
    const serviceMatch = /^\/o\/autobahn\/([^/]+)\/services\/([^/]+)$/.exec(parsed.pathname);
    if (serviceMatch) {
      const roadId = decodeURIComponent(serviceMatch[1]);
      const service = decodeURIComponent(serviceMatch[2]);
      if (roadId === "A3" && Object.hasOwn(A3_SERVICES, service)) {
        return jsonResponse(A3_SERVICES[service]);
      }
      if (roadId === "A7" && Object.hasOwn(A7_SERVICES, service)) {
        return jsonResponse(A7_SERVICES[service]);
      }
      return jsonResponse({ [service]: [] });
    }
  }

  if (parsed.origin === "https://api.brightsky.dev") {
    if (parsed.pathname === "/weather") {
      return jsonResponse(buildAlignedBrightSkyWeather(parsed));
    }
    if (parsed.pathname === "/alerts") {
      return jsonResponse(buildActiveBrightSkyAlerts());
    }
  }

  if (parsed.origin === "https://warnung.bund.de") {
    if (parsed.pathname === "/api31/mowas/mapData.json") {
      return jsonResponse(buildActiveNinaMapData(NINA_MOWAS_TEMPLATE));
    }
    if (parsed.pathname === "/api31/lhp/mapData.json") {
      return jsonResponse(buildActiveNinaMapData(NINA_LHP_TEMPLATE));
    }
    if (parsed.pathname === "/api31/police/mapData.json") {
      return jsonResponse(buildActiveNinaMapData(NINA_POLICE_TEMPLATE));
    }
    const warningPrefix = "/api31/warnings/";
    if (parsed.pathname.startsWith(warningPrefix) && parsed.pathname.endsWith(".geojson")) {
      const id = decodeURIComponent(
        parsed.pathname.slice(warningPrefix.length, -".geojson".length),
      );
      if (Object.hasOwn(NINA_GEOJSON_BY_ID, id)) {
        return jsonResponse(NINA_GEOJSON_BY_ID[id]);
      }
      return new Response("Not Found", { status: 404 });
    }
  }

  if (parsed.origin === "https://feiertage-api.de" && parsed.pathname === "/api/") {
    const land = parsed.searchParams.get("nur_land");
    if (land === "BY") {
      return jsonResponse(FEIERTAGE_BY_FIXTURE);
    }
    if (land === "HE") {
      return jsonResponse(FEIERTAGE_HE_FIXTURE);
    }
    return jsonResponse({});
  }

  if (parsed.origin === "https://www.mehr-schulferien.de") {
    if (parsed.pathname === "/api/v2.1/federal-states/bayern/periods") {
      return jsonResponse(SCHULFERIEN_BY_FIXTURE);
    }
    if (parsed.pathname === "/api/v2.1/federal-states/hessen/periods") {
      return jsonResponse(SCHULFERIEN_HE_FIXTURE);
    }
    return jsonResponse({ data: [] });
  }

  if (
    parsed.origin === "https://creativecommons.tankerkoenig.de" &&
    parsed.pathname === "/json/list.php"
  ) {
    const lng = Number(parsed.searchParams.get("lng"));
    return jsonResponse(
      lng < 9.2 ? TANKERKOENIG_FRANKFURT_FIXTURE : TANKERKOENIG_WUERZBURG_FIXTURE,
    );
  }

  return new Response(`Blocked unexpected external request in E2E server: ${rawUrl}`, {
    status: 503,
  });
}

const originalFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = async function mockedE2EServerFetch(input, init) {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input instanceof Request
          ? input.url
          : String(input);

  const mocked = resolveUpstreamMock(url);
  if (mocked !== null) {
    return mocked;
  }

  return originalFetch(input, init);
};
