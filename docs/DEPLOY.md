# Deploying IngatObat (free tiers)

This puts the app online at a public `https://….vercel.app` address, with a
real database and reminders that run even when nobody has the site open.

| Part | Service | Free plan notes |
|---|---|---|
| Website + API | [Vercel](https://vercel.com) (Hobby) | Deploys automatically from GitHub |
| Database | [Neon](https://neon.tech) Postgres | Sleeps when idle; the first request after a pause takes ~1 s longer |
| Every-minute reminders | [cron-job.org](https://cron-job.org) | Vercel's free plan only runs its own scheduled jobs once a day |
| AI chat (optional) | [OpenRouter](https://openrouter.ai) | Without a key the assistant runs in demo mode |

Time needed: about 15 minutes. No credit card needed for any of them.

You need these values ready (keep them private, never commit them):

- `CRON_SECRET`: a long random string (at least 16 characters).
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: for push notifications (`npm run vapid` generates a pair).

---

## 1. Create the database (Neon)

1. Go to https://neon.tech and sign up (signing in with GitHub is fine).
2. Create a project. Name: `ingatobat`. Region: **Asia Pacific (Singapore)**,
   closest to Indonesia and to the Vercel region this app uses (`sin1`).
3. Open **Connect** on the project dashboard. Copy **two** connection strings:
   - with **Connection pooling ON** (its host contains `-pooler`): this is `DATABASE_URL`
   - with **Connection pooling OFF**: this is `DATABASE_URL_UNPOOLED`

   Both start with `postgresql://` and end with `?sslmode=require` (sometimes
   followed by `&channel_binding=require`). Copy them whole.

You don't need to create any tables: the first deploy does that.

> Using Vercel's built-in Neon integration (Vercel → Storage → Neon) instead
> also works: it sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for you.

## 2. Deploy on Vercel

1. Go to https://vercel.com and sign up with **GitHub**.
2. **Add New… → Project**, then **Import** the `IngatObat` repository.
   (If it isn't listed, use "Adjust GitHub App Permissions" to give Vercel access to it.)
3. Leave Framework (Next.js) and the build settings as they are: `vercel.json`
   already sets the build command and the region.
4. Open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Neon string with pooling **on** |
   | `DATABASE_URL_UNPOOLED` | Neon string with pooling **off** |
   | `CRON_SECRET` | your random secret |
   | `VAPID_PUBLIC_KEY` | your VAPID public key |
   | `VAPID_PRIVATE_KEY` | your VAPID private key |
   | `DEMO_ACCOUNT` | `true` (shows the "Coba akun demo" button; use `false` to hide it) |
   | `OPENROUTER_API_KEY` | *optional*: enables the real AI assistant and prescription photos |
   | `OPENROUTER_MODEL_PRIMARY` | e.g. `openai/gpt-6-luna` (tools + images) |
   | `OPENROUTER_MODEL_FALLBACK` | e.g. `openai/gpt-4o-mini` |

   Set a monthly credit limit on the key in OpenRouter (Settings → Keys) so a
   public demo can never cost more than you plan.

   Tip: you can paste several `NAME=value` lines into the first Name box at once,
   and Vercel splits them into separate variables.
5. Click **Deploy**. The build creates the database tables (`prisma migrate deploy`)
   and then builds the site. When it's done you get the address, e.g.
   `https://ingatobat-xxxx.vercel.app`.

   Optional: **Settings → Domains** lets you change it to a nicer free
   `….vercel.app` name if it's available.

Every later push to the `main` branch on GitHub redeploys automatically.
After **changing an environment variable**, redeploy (Deployments → ⋯ → Redeploy)
for it to take effect.

## 3. Turn on every-minute reminders (cron-job.org)

1. Sign up at https://cron-job.org (free).
2. **Create cronjob**:
   - **URL:** `https://<your-domain>/api/cron/tick`
   - **Schedule:** every **1 minute**
   - **Advanced → Headers:** add a header with key `Authorization` and value
     `Bearer <your CRON_SECRET>` (the word `Bearer`, a space, then the secret).
3. Save, then use **Test run**. You should see status **200** and a response like
   `{"ok":true,"generated":…,"missed":…,"notified":…}`.

If you can't find the headers option, use this URL instead (less private, still works):
`https://<your-domain>/api/cron/tick?secret=<your CRON_SECRET>`

`vercel.json` also schedules one Vercel run per day (00:05 WIB) as a backup. It
uses the same `CRON_SECRET` automatically.

## 4. Check it on your phone

1. Open the site. Press **Coba akun demo**: you should see Ibu Sari's doses and history.
2. Log out, **Daftar** (register) a new account, and add a medication with a time
   1–2 minutes from now.
3. **Profil → Aktifkan notifikasi**, then **Kirim tes** to get a test notification. On iPhone, first use Share → **Add to Home Screen**
   and open the app from the home screen icon (iOS 16.4+), otherwise iPhone does not allow web push.
4. Lock the phone and wait: the reminder should arrive within about a minute of
   the dose time (cron-job.org calls every minute).
5. Try the chat ("ingetin minum vitamin c setengah 8 pagi") and the **Analisis bahasa** page.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Build fails with `Environment variable not found: DATABASE_URL_UNPOOLED` (or `DATABASE_URL`) | Add both database variables (step 2.4), then redeploy |
| Build fails at `prisma migrate deploy` with a connection error | Check the `DATABASE_URL_UNPOOLED` string is complete, and that the Neon project isn't deleted or suspended |
| Cron test run returns **503** | `CRON_SECRET` is missing or shorter than 16 characters on Vercel. Add it, then redeploy |
| Cron test run returns **401** | The header or `?secret=` doesn't match `CRON_SECRET` exactly (check for spaces) |
| No "Coba akun demo" button | `DEMO_ACCOUNT` isn't `true`, or you didn't redeploy after setting it |
| Notifications never arrive | Check the cron job is running (cron-job.org shows its history), VAPID keys are set, notifications are allowed for the site, and on iPhone that you opened it from the home screen |
| Assistant says "Mode demo" | No `OPENROUTER_API_KEY`. That's expected; add a key to use a real model |
| First page load after a while is slow | Neon's free database sleeps when idle and wakes in about a second |

## Notes

- **Demo account:** shared by every visitor and rebuilt once a day (00:00 WIB).
  Anyone can see what others typed into it that day, so the login page warns not to enter personal data.
- **Preview deployments** (from other branches) use the same environment variables
  unless you set them differently, so they also run migrations on the same database.
- **Cost protection:** chat is limited to 20 messages per minute and 200 per day per user
  (`CHAT_DAILY_LIMIT`). Set a spending limit in your OpenRouter account as well.
- **Running elsewhere** (a VPS, Railway, Render, …): use any Postgres, run
  `npm run build`, `npm run db:migrate` and `npm start`, and either run
  `npm run worker` as a second process or call `/api/cron/tick` every minute.
