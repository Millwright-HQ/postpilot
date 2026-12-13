export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (e) =>
  Response.json({ error: e.message || 'Server error' }, { status: e.status || 500 });
