import { z } from "zod";

export const DEFAULT_SITE_URL = "http://localhost:3000";

const UNSAFE_URL_CHAR_PATTERN = /[\u0000-\u001f\u007f\s\\]/;
const EXPLICIT_HTTP_PROTOCOL_PATTERN = /^https?:\/\/[^/]/i;

export function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function createHttpUrlSchema(envName: string, defaultUrl: string) {
  return z.preprocess(
    emptyStringToUndefined,
    z
      .string()
      .transform((value, ctx) => {
        if (UNSAFE_URL_CHAR_PATTERN.test(value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must not contain whitespace, control characters, or backslashes`,
          });
          return z.NEVER;
        }

        let parsed: URL;
        try {
          parsed = new URL(value);
        } catch {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must be a valid HTTP or HTTPS URL`,
          });
          return z.NEVER;
        }

        if (
          (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
          !EXPLICIT_HTTP_PROTOCOL_PATTERN.test(value)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must use the http:// or https:// protocol`,
          });
          return z.NEVER;
        }

        if (parsed.username !== "" || parsed.password !== "") {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must not include embedded credentials`,
          });
          return z.NEVER;
        }

        if (value.includes("?") || value.includes("#")) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${envName} must not include query parameters or a hash fragment`,
          });
          return z.NEVER;
        }

        return parsed.href.replace(/\/+$/, "");
      })
      .default(defaultUrl),
  );
}

export const SiteUrlSchema = createHttpUrlSchema("SITE_URL", DEFAULT_SITE_URL);

export function resolveSiteUrl(rawSiteUrl: string | undefined): string {
  return SiteUrlSchema.parse(rawSiteUrl);
}
