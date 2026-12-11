import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/postcss";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const GLOBALS_CSS_PATH = path.resolve(import.meta.dirname, "../../../src/app/globals.css");

const REQUIRED_THEME_TOKENS: Record<string, string> = {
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

  // Typography
  "--font-display": "var(--font-sans)",
};

describe("Uber monochrome & semantic design tokens (src/app/globals.css)", () => {
  it("declares all DESIGN.md @theme tokens and compiles cleanly with Tailwind CSS v4", async () => {
    const rawCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    const sourceAst = postcss.parse(rawCss, { from: GLOBALS_CSS_PATH });

    const authoredThemeTokens = new Map<string, string>();
    sourceAst.walkAtRules("theme", (atRule) => {
      atRule.walkDecls((decl) => {
        if (decl.prop.startsWith("--")) {
          authoredThemeTokens.set(decl.prop, decl.value.replace(/\s+/g, " ").trim());
        }
      });
    });

    for (const [token, expectedValue] of Object.entries(REQUIRED_THEME_TOKENS)) {
      expect(authoredThemeTokens.get(token)).toBe(expectedValue);
    }
    expect(authoredThemeTokens.get("--font-sans")).toContain("var(--font-inter)");

    const compiled = await postcss([tailwindcss()]).process(rawCss, { from: GLOBALS_CSS_PATH });
    expect(compiled.warnings()).toHaveLength(0);

    const declaredVars = new Set<string>();
    compiled.root.walkDecls((decl) => {
      if (decl.prop.startsWith("--")) {
        declaredVars.add(decl.prop);
      }
    });

    for (const token of Object.keys(REQUIRED_THEME_TOKENS)) {
      expect(declaredVars.has(token)).toBe(true);
    }
    expect(declaredVars.has("--font-sans")).toBe(true);
  });

  it("has no unresolved CSS variables without fallback beyond next/font --font-inter", async () => {
    const rawCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    const compiled = await postcss([tailwindcss()]).process(rawCss, { from: GLOBALS_CSS_PATH });

    const declaredVars = new Set<string>();
    compiled.root.walkDecls((decl) => {
      if (decl.prop.startsWith("--")) {
        declaredVars.add(decl.prop);
      }
    });

    const unresolvedWithoutFallback = new Set<string>();
    compiled.root.walkDecls((decl) => {
      for (const match of decl.value.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)\s*([,)])/g)) {
        const [, varName, delimiter] = match;
        if (delimiter === ")" && varName && !declaredVars.has(varName)) {
          unresolvedWithoutFallback.add(varName);
        }
      }
    });

    expect(unresolvedWithoutFallback).toEqual(new Set(["--font-inter"]));
  });

  it("emits display ss01 feature settings and crisp black focus-visible outline in @layer base", async () => {
    const rawCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    const compiled = await postcss([tailwindcss()]).process(rawCss, { from: GLOBALS_CSS_PATH });

    let hasDisplayFeatureSettings = false;
    let hasBlackFocusOutline = false;

    compiled.root.walkRules((rule) => {
      if (
        rule.selector.includes("h1") &&
        rule.selector.includes(".font-display") &&
        rule.some(
          (node) =>
            node.type === "decl" &&
            node.prop === "font-feature-settings" &&
            node.value === '"ss01"',
        )
      ) {
        hasDisplayFeatureSettings = true;
      }

      if (
        rule.selector.includes(":focus-visible") &&
        rule.some(
          (node) =>
            node.type === "decl" &&
            node.prop === "outline" &&
            node.value === "2px solid var(--color-uber-black)",
        )
      ) {
        hasBlackFocusOutline = true;
      }
    });

    expect(hasDisplayFeatureSettings).toBe(true);
    expect(hasBlackFocusOutline).toBe(true);
  });
});
