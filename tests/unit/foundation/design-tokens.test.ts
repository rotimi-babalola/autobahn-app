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

  it("centralizes dark-surface focus separation halo and completes the MapLibre accessibility CSS contract", async () => {
    const rawCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    const compiled = await postcss([tailwindcss()]).process(rawCss, { from: GLOBALS_CSS_PATH });

    let hasDarkSurfaceFocusHalo = false;
    let hasInsetCanvasFocusOutline = false;
    let hasMapLibreGroupBlackFocus = false;
    let hasMapLibreAttribBlackFocus = false;
    let hasMobile44pxZoomButtons = false;
    let hasMobile44pxAttribButton = false;
    let hasMobile44pxCompactAttribContainer = false;

    const hasDecl = (rule: postcss.Rule, prop: string, expected: string | RegExp) =>
      rule.some((node) => {
        if (node.type !== "decl" || node.prop !== prop) {
          return false;
        }
        const normalized = node.value.replace(/\s+/g, " ").trim();
        return typeof expected === "string" ? normalized === expected : expected.test(normalized);
      });

    compiled.root.walkRules((rule) => {
      if (
        rule.selector.includes(".bg-uber-black:focus-visible") &&
        hasDecl(
          rule,
          "box-shadow",
          /0 0 0 2px var\(--color-canvas\),\s*var\(--tw-shadow,\s*0 0 #0000\)/,
        )
      ) {
        hasDarkSurfaceFocusHalo = true;
      }

      if (
        rule.selector.includes('[data-map-canvas="true"] .maplibregl-canvas:focus-visible') &&
        hasDecl(rule, "outline", "2px solid var(--color-uber-black)") &&
        hasDecl(rule, "outline-offset", "-2px")
      ) {
        hasInsetCanvasFocusOutline = true;
      }

      if (
        rule.selector.includes(
          '[data-map-canvas="true"] .maplibregl-ctrl-group button:focus:focus-visible',
        ) &&
        hasDecl(rule, "outline", "2px solid var(--color-uber-black)") &&
        hasDecl(rule, "box-shadow", "none")
      ) {
        hasMapLibreGroupBlackFocus = true;
      }

      if (
        rule.selector.includes(
          '[data-map-canvas="true"] .maplibregl-ctrl-attrib-button:focus:focus-visible',
        ) &&
        hasDecl(rule, "outline", "2px solid var(--color-uber-black)") &&
        hasDecl(rule, "box-shadow", "none")
      ) {
        hasMapLibreAttribBlackFocus = true;
      }

      const isMobileMediaRule =
        rule.parent?.type === "atrule" &&
        rule.parent.name === "media" &&
        rule.parent.params.includes("max-width: 1023px");

      if (isMobileMediaRule && !rule.selector.includes(":focus")) {
        if (
          rule.selector.includes(".maplibregl-ctrl-group button") &&
          hasDecl(rule, "width", "44px") &&
          hasDecl(rule, "height", "44px")
        ) {
          hasMobile44pxZoomButtons = true;
        }

        if (
          rule.selector.includes(".maplibregl-ctrl-attrib-button") &&
          hasDecl(rule, "width", "44px") &&
          hasDecl(rule, "height", "44px")
        ) {
          hasMobile44pxAttribButton = true;
        }

        if (
          rule.selector.includes(".maplibregl-ctrl-attrib.maplibregl-compact") &&
          !rule.selector.includes("compact-show") &&
          hasDecl(rule, "min-width", "44px") &&
          hasDecl(rule, "min-height", "44px")
        ) {
          hasMobile44pxCompactAttribContainer = true;
        }
      }
    });

    expect(hasDarkSurfaceFocusHalo).toBe(true);
    expect(hasInsetCanvasFocusOutline).toBe(true);
    expect(hasMapLibreGroupBlackFocus).toBe(true);
    expect(hasMapLibreAttribBlackFocus).toBe(true);
    expect(hasMobile44pxZoomButtons).toBe(true);
    expect(hasMobile44pxAttribButton).toBe(true);
    expect(hasMobile44pxCompactAttribContainer).toBe(true);
  });

  it("satisfies WCAG AA contrast ratios across all authored Uber monochrome and semantic status token pairings", () => {
    const rawCss = readFileSync(GLOBALS_CSS_PATH, "utf8");
    const sourceAst = postcss.parse(rawCss, { from: GLOBALS_CSS_PATH });

    const colorTokens = new Map<string, string>();
    sourceAst.walkAtRules("theme", (atRule) => {
      atRule.walkDecls((decl) => {
        if (decl.prop.startsWith("--color-")) {
          colorTokens.set(decl.prop, decl.value.trim().toLowerCase());
        }
      });
    });

    const parseHexLuminance = (hex: string): number => {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      const [r, g, b] = [1, 3, 5].map((offset) => {
        const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };

    const contrastRatio = (fgToken: string, bgToken: string): number => {
      const fgHex = colorTokens.get(fgToken);
      const bgHex = colorTokens.get(bgToken);
      expect(fgHex, `Missing token ${fgToken}`).toBeDefined();
      expect(bgHex, `Missing token ${bgToken}`).toBeDefined();
      const l1 = parseHexLuminance(fgHex!);
      const l2 = parseHexLuminance(bgHex!);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    // Normal text pairings MUST meet WCAG AA >= 4.5:1
    const normalTextPairings: ReadonlyArray<readonly [string, string, string]> = [
      ["--color-ink", "--color-canvas", "primary text on canvas"],
      ["--color-ink", "--color-surface-soft", "primary text on soft pills/chips"],
      ["--color-ink", "--color-surface-subtle", "primary text in input wells & metric tiles"],
      ["--color-ink", "--color-surface-pressed", "primary text on pressed chips"],
      ["--color-ink-body", "--color-canvas", "secondary text on canvas"],
      [
        "--color-ink-body",
        "--color-surface-subtle",
        "placeholders, metric labels & demo-price guidance",
      ],
      ["--color-ink-body", "--color-surface-soft", "secondary text on soft surfaces"],
      ["--color-ink-body", "--color-surface-pressed", "secondary text on hover/pressed pills"],
      ["--color-canvas", "--color-uber-black", "white text on dark active pills & primary CTAs"],
      [
        "--color-canvas",
        "--color-uber-black-elevated",
        "white text on elevated dark hover & count badges",
      ],
      ["--color-status-closure-text", "--color-status-closure-bg", "closure/high-risk badge text"],
      ["--color-status-warning-text", "--color-status-warning-bg", "warning badge text"],
      [
        "--color-status-roadwork-text",
        "--color-status-roadwork-bg",
        "roadwork/moderate-risk badge text",
      ],
      ["--color-status-go-text", "--color-status-go-bg", "go/low-risk/savings badge text"],
      ["--color-ink", "--color-status-closure-bg", "summary heading on high-risk header"],
      ["--color-ink", "--color-status-warning-bg", "summary heading on warning tint"],
      ["--color-ink", "--color-status-roadwork-bg", "summary heading on moderate-risk header"],
      ["--color-ink", "--color-status-go-bg", "summary heading on low-risk header"],
      ["--color-ink", "--color-status-roadwork", "dark icon/count ink on amber roadwork map pin"],
    ];

    for (const [fg, bg, description] of normalTextPairings) {
      expect(
        contrastRatio(fg, bg),
        `${description} (${fg} on ${bg}) must meet WCAG AA normal text >= 4.5:1`,
      ).toBeGreaterThanOrEqual(4.5);
    }

    // Non-text UI indicators, borders, dots, and map glyph contrasts MUST meet WCAG AA >= 3.0:1
    const uiIndicatorPairings: ReadonlyArray<readonly [string, string, string]> = [
      ["--color-ink-hairline", "--color-canvas", "connector hairline & mobile grab handle"],
      ["--color-status-closure", "--color-status-closure-bg", "closure dot/border on tint"],
      ["--color-status-closure", "--color-canvas", "closure indicator on light pill/canvas"],
      ["--color-status-closure", "--color-uber-black", "closure indicator on active dark pill"],
      ["--color-status-warning", "--color-status-warning-bg", "warning dot/border on tint"],
      ["--color-status-warning", "--color-canvas", "warning indicator on light pill/canvas"],
      ["--color-status-warning", "--color-uber-black", "warning indicator on active dark pill"],
      [
        "--color-status-roadwork-text",
        "--color-status-roadwork-bg",
        "roadwork indicator dot/border on light tint",
      ],
      [
        "--color-status-roadwork-text",
        "--color-canvas",
        "roadwork indicator on inactive light pill/canvas",
      ],
      ["--color-status-roadwork", "--color-uber-black", "roadwork indicator on active dark pill"],
      ["--color-status-go", "--color-status-go-bg", "go indicator dot/border on tint"],
      ["--color-status-go", "--color-canvas", "go indicator on light pill/canvas"],
      ["--color-status-go", "--color-uber-black", "go indicator on active dark pill"],
      ["--color-canvas", "--color-status-closure", "white glyph on closure map pin"],
      ["--color-canvas", "--color-status-warning", "white glyph on warning map pin"],
      ["--color-canvas", "--color-status-go", "white glyph on fuel/EV map pin"],
    ];

    for (const [fg, bg, description] of uiIndicatorPairings) {
      expect(
        contrastRatio(fg, bg),
        `${description} (${fg} on ${bg}) must meet WCAG AA UI indicator >= 3.0:1`,
      ).toBeGreaterThanOrEqual(3);
    }
  });
});
