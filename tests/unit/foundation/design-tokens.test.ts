import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const GLOBALS_CSS_PATH = path.resolve(import.meta.dirname, "../../../src/app/globals.css");

describe("Uber monochrome & semantic design tokens (src/app/globals.css)", () => {
  it("declares Tailwind CSS v4 import and all DESIGN.md Section 5 @theme tokens", () => {
    const css = readFileSync(GLOBALS_CSS_PATH, "utf8");

    expect(css).toContain('@import "tailwindcss";');
    expect(css).toContain("@theme {");

    const requiredTokens: Record<string, string> = {
      // Uber Monochrome Chrome
      "--color-uber-black": "#000000",
      "--color-uber-black-elevated": "#282828",
      "--color-canvas": "#ffffff",
      "--color-surface-soft": "#efefef",
      "--color-surface-subtle": "#f3f3f3",
      "--color-surface-pressed": "#e2e2e2",
      "--color-ink": "#000000",
      "--color-ink-body": "#5e5e5e",
      "--color-ink-hairline": "#4b4b4b",
      "--color-ink-muted": "#afafaf",

      // Isolated Semantic Status & MapLibre Tokens (WCAG AA)
      "--color-status-closure": "#e11900",
      "--color-status-closure-bg": "#ffefed",
      "--color-status-closure-text": "#ab1300",
      "--color-status-warning": "#e05a00",
      "--color-status-warning-bg": "#fff3eb",
      "--color-status-warning-text": "#9a3b00",
      "--color-status-roadwork": "#f59e0b",
      "--color-status-roadwork-bg": "#fffbeb",
      "--color-status-roadwork-text": "#92400e",
      "--color-status-webcam": "#276ef1",
      "--color-status-webcam-bg": "#eef3fe",
      "--color-status-webcam-text": "#174291",
      "--color-status-go": "#05944f",
      "--color-status-go-bg": "#e6f2ed",
      "--color-status-go-text": "#035830",

      // Shape & Elevation
      "--radius-input": "8px",
      "--radius-card-sm": "12px",
      "--radius-card": "16px",
      "--radius-pill-tab": "36px",
      "--radius-pill": "999px",
      "--shadow-card": "0 4px 16px rgba(0, 0, 0, 0.16)",
      "--shadow-float": "0 2px 8px rgba(0, 0, 0, 0.12)",
    };

    for (const [token, value] of Object.entries(requiredTokens)) {
      expect(css).toContain(`${token}: ${value};`);
    }
  });

  it("configures Inter display ss01 feature settings and crisp black focus outline", () => {
    const css = readFileSync(GLOBALS_CSS_PATH, "utf8");

    expect(css).toContain("--font-display:");
    expect(css).toContain("--font-sans:");
    expect(css).toContain('font-feature-settings: "ss01"');
    expect(css).toContain("outline: 2px solid var(--color-uber-black);");
  });
});
