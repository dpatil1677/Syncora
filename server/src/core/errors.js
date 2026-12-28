export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new HttpError(400, code, message, details);
export const unauthorized = (code = 'UNAUTHENTICATED', message = 'Please sign in.') =>
  new HttpError(401, code, message);
export const forbidden = (code = 'FORBIDDEN', message = 'You do not have access to this action.') =>
  new HttpError(403, code, message);
// Also used for records of another organization, so their existence is never revealed.
export const notFound = (what = 'Record') => new HttpError(404, 'NOT_FOUND', `${what} not found.`);
export const conflict = (code, message) => new HttpError(409, code, message);
