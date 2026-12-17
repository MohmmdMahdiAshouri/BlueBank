import { createHash } from 'node:crypto';

function normalizeCanonicalValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : normalizeCanonicalValue(item)));
  }

  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  const keys = Object.keys(record).sort();

  for (const key of keys) {
    const entry = record[key];
    if (entry !== undefined) {
      sorted[key] = normalizeCanonicalValue(entry);
    }
  }

  return sorted;
}

export function canonicalizePayload(payload: unknown): string {
  return JSON.stringify(normalizeCanonicalValue(payload));
}

export function computeStepUpPayloadHash(action: string, payloadSummary: unknown): string {
  const canonical = canonicalizePayload(payloadSummary);
  return createHash('sha256').update(`${action}:${canonical}`, 'utf8').digest('hex');
}

export function extractStepUpPayloadSummary(
  body: unknown,
  bindFields?: readonly string[],
): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {};
  }

  const record = body as Record<string, unknown>;
  if (!bindFields || bindFields.length === 0) {
    return record;
  }

  const summary: Record<string, unknown> = {};
  for (const field of bindFields) {
    if (record[field] !== undefined) {
      summary[field] = record[field];
    }
  }

  return summary;
}
