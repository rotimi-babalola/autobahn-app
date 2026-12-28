import { ImageResponse } from "next/og";

export const alt =
  "Autobahn Co-Pilot — Live German Autobahn closures, roadworks, weather alerts, and off-exit fuel or EV stops";

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = "image/png";

interface FeaturePill {
  readonly label: string;
  readonly dotColor: "#e11900" | "#f59e0b" | "#05944f";
}

const FEATURE_PILLS: readonly FeaturePill[] = [
  { label: "Live closures & roadworks", dotColor: "#e11900" },
  { label: "DWD weather & NINA alerts", dotColor: "#f59e0b" },
  { label: "Off-exit fuel & EV stops", dotColor: "#05944f" },
];

export default function OpenGraphImage(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#000000",
        color: "#ffffff",
        padding: "64px 72px",
        fontFamily: "sans-serif",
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
              borderRadius: "16px",
              backgroundColor: "#282828",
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
              <path d="M176 416L220 96H244L224 416H176Z" fill="#ffffff" />
              <path d="M336 416L292 96H268L288 416H336Z" fill="#ffffff" />
              <rect x="248" y="136" width="16" height="52" rx="8" fill="#ffffff" />
              <rect x="248" y="230" width="16" height="56" rx="8" fill="#ffffff" />
              <rect x="248" y="330" width="16" height="62" rx="8" fill="#ffffff" />
            </svg>
          </div>
          <div
            style={{
              display: "flex",
              fontSize: "24px",
              fontWeight: 500,
              color: "#afafaf",
              letterSpacing: "-0.01em",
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
            backgroundColor: "#282828",
            color: "#ffffff",
            borderRadius: "999px",
            padding: "12px 24px",
            fontSize: "22px",
            fontWeight: 700,
            letterSpacing: "0.02em",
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
            letterSpacing: "-0.03em",
            color: "#ffffff",
          }}
        >
          Autobahn Co-Pilot
        </div>

        <div
          style={{
            display: "flex",
            fontSize: "30px",
            fontWeight: 400,
            lineHeight: 1.38,
            color: "#afafaf",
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
              backgroundColor: "#282828",
              color: "#ffffff",
              borderRadius: "999px",
              padding: "15px 24px",
              fontSize: "21px",
              fontWeight: 500,
            }}
          >
            <div
              style={{
                width: "12px",
                height: "12px",
                borderRadius: "999px",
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
    },
  );
}
