import { normalizeNonEmptyString } from "./shared";
import type { AlertSeverity, OfficialAlert } from "./types";

export const SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = {
  extreme: 4,
  severe: 3,
  moderate: 2,
  minor: 1,
};

export function normalizeSeverity(raw: string | null | undefined): AlertSeverity {
  const normalized = normalizeNonEmptyString(raw)?.toLowerCase();
  if (
    normalized === "minor" ||
    normalized === "moderate" ||
    normalized === "severe" ||
    normalized === "extreme"
  ) {
    return normalized;
  }
  return "minor";
}

export function resolveDepartureMs(departureIso: string): number {
  const parsed = Date.parse(departureIso);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function isExpiredBeforeDeparture(
  expiresIso: string | undefined,
  departureMs: number,
): boolean {
  if (expiresIso === undefined) {
    return false;
  }
  const expiresMs = Date.parse(expiresIso);
  return Number.isFinite(expiresMs) && expiresMs <= departureMs;
}

export function buildOfficialAlert(fields: Readonly<OfficialAlert>): OfficialAlert {
  const alert: OfficialAlert = {
    id: fields.id,
    source: fields.source,
    severity: fields.severity,
    headline: fields.headline,
  };

  if (fields.description !== undefined) {
    alert.description = fields.description;
  }
  if (fields.effectiveIso !== undefined) {
    alert.effectiveIso = fields.effectiveIso;
  }
  if (fields.expiresIso !== undefined) {
    alert.expiresIso = fields.expiresIso;
  }
  if (fields.state !== undefined) {
    alert.state = fields.state;
  }

  return alert;
}

export function pickSeverityOrder<T extends { readonly severity: AlertSeverity }>(
  existing: T,
  incoming: T,
): readonly [primary: T, secondary: T] {
  return SEVERITY_RANK[incoming.severity] > SEVERITY_RANK[existing.severity]
    ? [incoming, existing]
    : [existing, incoming];
}

export function compareBySeveritySourceId(
  a: { readonly severity: AlertSeverity; readonly source: string; readonly id: string },
  b: { readonly severity: AlertSeverity; readonly source: string; readonly id: string },
): number {
  const severityDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
  if (severityDiff !== 0) {
    return severityDiff;
  }
  if (a.source !== b.source) {
    return a.source < b.source ? -1 : 1;
  }
  if (a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}

function mergeAlertMetadata(existing: OfficialAlert, incoming: OfficialAlert): OfficialAlert {
  const [primary, secondary] = pickSeverityOrder(existing, incoming);

  return buildOfficialAlert({
    id: primary.id,
    source: primary.source,
    severity: primary.severity,
    headline: primary.headline,
    description: primary.description ?? secondary.description,
    effectiveIso: primary.effectiveIso ?? secondary.effectiveIso,
    expiresIso: primary.expiresIso ?? secondary.expiresIso,
    state: primary.state ?? secondary.state,
  });
}

export function deduplicateAndSortAlerts(alerts: readonly OfficialAlert[]): OfficialAlert[] {
  const byId = new Map<string, OfficialAlert>();

  for (const alert of alerts) {
    const existing = byId.get(alert.id);
    byId.set(alert.id, existing === undefined ? alert : mergeAlertMetadata(existing, alert));
  }

  return Array.from(byId.values()).sort(compareBySeveritySourceId);
}
