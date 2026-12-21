export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (e) =>
  Response.json({ error: e.message || 'Server error' }, { status: e.status || 500 });

/**
 * A failure reported by a social platform, with what we need to debug it later:
 * which step failed, the HTTP status, the platform's own error code and log/trace id, and its raw reply.
 */
export class PlatformError extends Error {
  constructor(message, { platform, step, httpStatus = null, code = null, logId = null, raw = null } = {}) {
    super(message);
    Object.assign(this, { platform, step, httpStatus, code, logId, raw });
  }
}

const clip = (v, n = 2000) => {
  if (v == null) return null;
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

/** Plain, storable record of any error (PlatformError or not). */
export function errorDetail(err, extra = {}) {
  return {
    at: new Date().toISOString(),
    ...extra,
    step: err?.step ?? null,
    httpStatus: err?.httpStatus ?? null,
    code: err?.code != null ? String(err.code) : null,
    message: String(err?.message || err),
    logId: err?.logId ?? null,
    raw: clip(err?.raw),
  };
}
