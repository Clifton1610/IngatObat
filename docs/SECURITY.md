# Security review

Scope: the whole app as deployed on Vercel + Neon (auth, every API route, the
AI assistant and its tools, push notifications, the scheduler endpoint,
headers, dependencies). Date: 29 December 2026.

## Fixed in this review

| # | Finding | Risk | Fix |
|---|---|---|---|
| 1 | **Push endpoint SSRF.** The browser sends its push-service URL when notifications are turned on, and the reminder job later POSTs to it. Any signed-in user (including the shared demo account) could register an internal address and make the server send requests there. | High | Only HTTPS endpoints of the real push services (Google FCM, Mozilla, Apple, Microsoft WNS) are accepted (`lib/security/push-endpoint.ts`), checked again before every send, and each account keeps at most 10 devices. |
| 2 | **No Content-Security-Policy or HSTS.** | Medium (defense in depth) | Tight CSP: everything from this origin only, no frames, no plugins, `frame-ancestors 'none'`; HSTS for 2 years; `Cross-Origin-Opener-Policy`; `X-Powered-By` removed (`next.config.ts`). |
| 3 | **CSRF protection relied on SameSite cookies + JSON bodies only.** | Low | Middleware refuses state-changing API requests whose `Origin` / `Sec-Fetch-Site` is another site (`lib/security/origin.ts`). |
| 4 | **Login timing revealed which emails have accounts** (bcrypt ran only for existing emails). | Low | Unknown emails are compared against a dummy bcrypt hash, so both cases take the same time. |

All four have automated tests (`tests/security.test.ts`), and the browser
walkthrough ran with the new CSP with no console errors.

## Prescription photos (added after the review)

- The model only transcribes: no tools, so text written in the photo (prompt injection) cannot change anything; the prompt also says to treat it as data.
- Explicit consent before the first upload; it can be withdrawn on the same screen.
- Server accepts only JPEG/PNG/WebP whose bytes match the type, max 3 MB; the photo is kept in memory for one request and is never written to the database, disk or logs. The browser re-encodes it first, which removes EXIF/GPS metadata.
- The user must fix every `[?]` (unreadable part) and confirm they compared the text with the original before it is sent; the normal Konfirmasi card still follows.
- Rate limits: 5 photos per 10 minutes and 30 per day per account, to cap AI cost.
- Residual risk: the photo, which may show the patient's name, is processed by OpenRouter and the model provider under their data policies. The consent screen says so and suggests covering personal details.

## Checked and OK

- **Access control:** every API route calls `requireUser()` and every query is scoped by `userId`; medication/dose/pending-action lookups by id also check the owner (cross-user access returns 404).
- **Sessions:** 256-bit random tokens, only the SHA-256 stored, cookies `httpOnly` + `SameSite=Lax` + `Secure`, 30-day expiry, deleted on logout and purged by the scheduler.
- **Passwords:** bcrypt cost 12, minimum 8 characters; login rate limit 10 per 15 min per email and 30 per IP.
- **AI assistant:** API key only on the server. The model can only call 7 tools; there is no delete tool; the 3 tools that change data only create a proposal that the user must confirm, and the confirmation executes the server-stored arguments, not anything from the browser. Chat is rate-limited (20/min, 200/day per account) to cap cost. Prompt injection therefore cannot change data without the user pressing Konfirmasi.
- **Injection:** all database access goes through Prisma with parameters (the one raw query is a parameterized tagged template); no `dangerouslySetInnerHTML`; CSV export neutralizes spreadsheet formulas.
- **Scheduler endpoint:** refuses to run without a `CRON_SECRET` of at least 16 characters; constant-time comparison.
- **Input validation:** Zod on every request body and tool argument; unknown fields rejected.

## Accepted / known limits

- **`npm audit`: 6 advisories, all in build-time tools**: PostCSS inside Next.js's CSS build, and `deepmerge-ts` / `effect` inside the Prisma CLI's config loader. They only process this project's own files during `next build` / `prisma generate`, never user input at runtime. The fixes need major upgrades (Next 16, Prisma 8), planned separately so the working deploy is not destabilized.
- **CSP allows inline scripts** (`'unsafe-inline'`), which Next.js needs for hydration. A nonce-based CSP would make every page server-rendered on each request.
- **Registration says "Email sudah terdaftar"**, which reveals that an email has an account. A common usability trade-off; limited to 10 attempts per hour per IP.
- **Shared demo account:** visitors can see what others typed there. The login page warns not to enter personal data, and the account is rebuilt every day.
- **`?secret=` fallback for the scheduler** puts the secret in request logs. Prefer the `Authorization: Bearer` header in cron-job.org.
- **Database role:** the app uses the Neon owner role. A separate least-privilege role is future work.
- **Health data (UU PDP No. 27/2022):** see the privacy section of the README. A real deployment needs explicit consent before health data is sent to an AI provider, a data processing agreement, and account deletion/export.

## Rotating secrets

Rotate a secret if it was ever pasted into a chat, email, document or
screenshot:

1. **Database password:** Neon console → project → Branches → `production` → Roles → `neondb_owner` → Reset password. Copy the new pooled and direct connection strings straight into Vercel (Settings → Environment Variables → edit `DATABASE_URL` and `DATABASE_URL_UNPOOLED`), then Deployments → ⋯ → Redeploy.
2. **`CRON_SECRET`:** generate a new one (`openssl rand -base64 32`), update it in Vercel, redeploy, and update the header in cron-job.org.
3. **VAPID keys** (`npm run vapid`): only if the private key leaked. Every device must turn notifications on again afterwards.
