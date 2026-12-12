import { z } from "zod";

export const DEFAULT_OSRM_BASE_URL = "https://router.project-osrm.org";

export interface ServerEnv {
  OSRM_BASE_URL: string;
  TANKERKOENIG_API_KEY: string | undefined;
}

function assertServerRuntime(): void {
  if (typeof window !== "undefined") {
    throw new Error(
      "Server-only environment configuration cannot be accessed in a browser runtime.",
    );
  }
}

assertServerRuntime();

function emptyStringToUndefined(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

const OsrmBaseUrlSchema = z.preprocess(
  emptyStringToUndefined,
  z
    .string()
    .url("OSRM_BASE_URL must be a valid HTTP or HTTPS URL")
    .refine(
      (value) => {
        const { protocol } = new URL(value);
        return protocol === "http:" || protocol === "https:";
      },
      { message: "OSRM_BASE_URL must use the http:// or https:// protocol" },
    )
    .transform((value) => value.replace(/\/+$/, ""))
    .default(DEFAULT_OSRM_BASE_URL),
);

const OptionalSecretSchema = z.preprocess(emptyStringToUndefined, z.string().min(1).optional());

const ServerEnvSchema = z.object({
  OSRM_BASE_URL: OsrmBaseUrlSchema,
  TANKERKOENIG_API_KEY: OptionalSecretSchema,
});

export function getServerEnv(): ServerEnv {
  assertServerRuntime();
  const parsed = ServerEnvSchema.parse({
    OSRM_BASE_URL: process.env.OSRM_BASE_URL,
    TANKERKOENIG_API_KEY: process.env.TANKERKOENIG_API_KEY,
  });

  return {
    OSRM_BASE_URL: parsed.OSRM_BASE_URL,
    TANKERKOENIG_API_KEY: parsed.TANKERKOENIG_API_KEY,
  };
}
