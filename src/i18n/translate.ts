import { de } from "./de";
import { en, type EnDictionary } from "./en";
import type { DictionaryShape, DotPath, Locale, PathValue, TranslationArgs } from "./types";

export type Dictionary = DictionaryShape<EnDictionary>;

export type TranslationKey = DotPath<EnDictionary>;

export type Translator = <K extends TranslationKey>(
  key: K,
  ...args: TranslationArgs<PathValue<EnDictionary, K>>
) => string;

type NestedDictionary = {
  readonly [key: string]: string | NestedDictionary;
};

export const dictionaries: Readonly<Record<Locale, Dictionary>> = {
  en,
  de,
};

function flattenDictionary(
  source: NestedDictionary,
  prefix = "",
  out: Map<string, string> = new Map(),
): ReadonlyMap<string, string> {
  for (const [key, value] of Object.entries(source)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out.set(fullKey, value);
    } else {
      flattenDictionary(value, fullKey, out);
    }
  }
  return out;
}

const FLAT_DICTIONARIES: Readonly<Record<Locale, ReadonlyMap<string, string>>> = {
  en: flattenDictionary(en),
  de: flattenDictionary(de),
};

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}

function interpolateTemplate(template: string, params?: Record<string, string | number>): string {
  if (!params) {
    return template;
  }

  return template.replace(/\{([^{}]+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export function translate<K extends TranslationKey>(
  locale: Locale,
  key: K,
  ...args: TranslationArgs<PathValue<EnDictionary, K>>
): string {
  const template = FLAT_DICTIONARIES[locale].get(key) ?? key;
  const params = args[0] as Record<string, string | number> | undefined;
  return interpolateTemplate(template, params);
}

const TRANSLATORS: Readonly<Record<Locale, Translator>> = {
  en: (key, ...args) => translate("en", key, ...args),
  de: (key, ...args) => translate("de", key, ...args),
};

export function createTranslator(locale: Locale): Translator {
  return TRANSLATORS[locale];
}

function lookupOwn(record: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export function translateTripReason(locale: Locale, reasonKey: string): string {
  const dict = dictionaries[locale];
  return (
    lookupOwn(dict.reasons, reasonKey) ??
    lookupOwn(dict.weather.hazards, reasonKey) ??
    lookupOwn(dict.holidays.kinds, reasonKey) ??
    reasonKey
  );
}

export function translateDegradedSource(locale: Locale, sourceKey: string): string {
  const dict = dictionaries[locale];
  const direct = lookupOwn(dict.degradedSources.sources, sourceKey);
  if (direct !== undefined) {
    return direct;
  }

  const colonIndex = sourceKey.indexOf(":");
  if (colonIndex > 0 && colonIndex < sourceKey.length - 1) {
    const roadId = sourceKey.slice(0, colonIndex);
    const serviceKey = sourceKey.slice(colonIndex + 1);
    const serviceLabel = lookupOwn(dict.degradedSources.autobahnServices, serviceKey) ?? serviceKey;

    return translate(locale, "degradedSources.roadScoped", {
      roadId,
      service: serviceLabel,
    });
  }

  return sourceKey;
}

export function translateWeatherCondition(locale: Locale, condition: string): string {
  const trimmed = condition.trim();
  if (trimmed.length === 0) {
    return "--";
  }
  return lookupOwn(dictionaries[locale].weather.conditions, trimmed.toLowerCase()) ?? trimmed;
}

export function translateWeatherHazard(locale: Locale, hazard: string): string {
  return lookupOwn(dictionaries[locale].weather.hazards, hazard) ?? hazard;
}
