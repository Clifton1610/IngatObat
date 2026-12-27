/**
 * Public base URL of the app. APP_URL wins; on Vercel the production domain
 * is provided automatically (VERCEL_PROJECT_PRODUCTION_URL), so nothing has
 * to be configured there.
 */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}
