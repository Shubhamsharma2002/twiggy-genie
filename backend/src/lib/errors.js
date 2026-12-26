// Errors that are safe to show to the client / the agent. `code` is stable and
// machine-readable so the agent can react to it (e.g. ALLERGEN_BLOCKED -> offer alternative).
export class AppError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
