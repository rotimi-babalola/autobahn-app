export const SUPPORTED_LOCALES = ["en", "de"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_STORAGE_KEY = "autobahn-copilot.locale";

export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

export const LOCALE_COOKIE_MAX_AGE_SECONDS = 31_536_000;

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "de";
}

export type DictionaryShape<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : DictionaryShape<T[K]>;
};

export type ExtractPlaceholders<S extends string> =
  S extends `${string}{${infer Param}}${infer Rest}` ? Param | ExtractPlaceholders<Rest> : never;

export type AssertPlaceholderParity<En, De> = {
  [K in keyof En]: K extends keyof De
    ? En[K] extends string
      ? De[K] extends string
        ? [ExtractPlaceholders<En[K]>] extends [ExtractPlaceholders<De[K]>]
          ? [ExtractPlaceholders<De[K]>] extends [ExtractPlaceholders<En[K]>]
            ? true
            : false
          : false
        : false
      : AssertPlaceholderParity<En[K], De[K]>
    : false;
};

type ParityLeafUnion<T> = T extends boolean
  ? T
  : T extends Record<string, unknown>
    ? ParityLeafUnion<T[keyof T]>
    : false;

export type AllParityChecksTrue<T> = [ParityLeafUnion<T>] extends [true] ? true : false;

export type DotPath<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? Prefix extends ""
      ? K
      : `${Prefix}.${K}`
    : DotPath<T[K], Prefix extends "" ? K : `${Prefix}.${K}`>;
}[keyof T & string];

export type PathValue<T, P extends string> = P extends `${infer Head}.${infer Tail}`
  ? Head extends keyof T
    ? PathValue<T[Head], Tail>
    : never
  : P extends keyof T
    ? T[P]
    : never;

export type TranslationArgs<Template extends string> =
  ExtractPlaceholders<Template> extends never
    ? []
    : [params: Record<ExtractPlaceholders<Template>, string | number>];
