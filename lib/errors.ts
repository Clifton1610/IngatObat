/** Domain error with an HTTP status and a user-facing Indonesian message. */
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Data") => new AppError(404, "not_found", `${what} tidak ditemukan.`);
