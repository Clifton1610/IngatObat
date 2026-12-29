# IngatObat

A mobile-first medication reminder web app for Indonesian users (UI in Bahasa Indonesia), built on a **hybrid architecture**: a deterministic database and scheduler own all medication data and reminders, and an AI assistant sits on top as a tool-calling helper that can only *propose* changes.

**Deploying:** see [docs/DEPLOY.md](docs/DEPLOY.md) (Vercel + Neon Postgres + a free scheduler, all on free tiers).
**Prompts:** [docs/PROMPTS.md](docs/PROMPTS.md) (system prompt, tools, context window, example inputs → problems → outputs; generated from the code).
**Security:** [docs/SECURITY.md](docs/SECURITY.md) (review, fixes, known limits, how to rotate secrets).

> Portfolio project. Not a medical device and not affiliated with any company. The assistant does not diagnose, and the allergy check uses a small demo rule set, not a clinical database.

<p>
  <img src="docs/screenshots/hari-ini.png" width="240" alt="Hari Ini screen">
  <img src="docs/screenshots/asisten.png" width="240" alt="Assistant confirmation card with allergy warning">
  <img src="docs/screenshots/kepatuhan.png" width="240" alt="Adherence dashboard">
</p>
<p>
  <img src="docs/screenshots/resep.png" width="240" alt="A pasted doctor's prescription becomes daily reminders in one confirmation card">
  <img src="docs/screenshots/simulator-alarm.png" width="240" alt="WIB scheduler simulator ringing an alarm">
  <img src="docs/screenshots/foto-resep.png" width="240" alt="Prescription photo: check and edit the transcription before sending">
</p>

## Contents

- [Architecture](#architecture)
- [Folder structure](#folder-structure)
- [Local setup](#local-setup)
- [Data model](#data-model)
- [REST API](#rest-api)
- [Assistant tools](#assistant-tools)
- [Indonesian language layer](#indonesian-language-layer)
- [Prescription → daily reminders](#prescription--daily-reminders) (typed or from a photo)
- [WIB scheduler simulator and alarm](#wib-scheduler-simulator-and-alarm)
- [System prompt and context window](#system-prompt-and-context-window)
- [Key design decisions](#key-design-decisions)
- [Security and clinical-safety checklist](#security--clinical-safety-checklist)
- [Testing](#testing)
- [Out of scope / future work](#out-of-scope--future-work)

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser / PWA"]
    UI["Screens: Hari Ini, Obat, Asisten, Kepatuhan, Profil"]
    SW["Service worker (Web Push)"]
  end

  subgraph Server["Next.js server (Node)"]
    API["REST API routes<br/>(Zod validation, auth)"]
    Domain["Domain services<br/>doses, medications,<br/>adherence, profile"]
    Rules["Pure rules<br/>dose-rules.ts, safety.ts, time.ts"]
    Chat["Chat orchestrator<br/>red-flag check → LLM tool loop"]
    LLM["OpenRouter client<br/>retries, timeout, fallback"]
  end

  Worker["Scheduler tick, every minute<br/>/api/cron/tick (Vercel)<br/>or worker process (local)"]
  DB[("PostgreSQL")]
  Push["Web Push service"]
  WA["WhatsApp webhook<br/>(stub)"]
  OR["OpenRouter API"]

  UI -- "fetch / NDJSON stream" --> API
  API --> Domain --> DB
  Domain --> Rules
  API --> Chat --> LLM --> OR
  Chat -- "tool calls" --> Domain
  Worker --> Domain
  Worker --> Push --> SW
  Worker -.-> WA
```

Every mutation from the assistant goes through a confirmation step:

```mermaid
sequenceDiagram
  actor U as User
  participant C as Chat UI
  participant S as /api/chat
  participant L as LLM (OpenRouter)
  participant T as Tool executor
  participant DB as Database

  U->>C: "Ingatkan saya minum Amlodipine 5 mg jam 08:00"
  C->>S: POST message
  S->>S: Red-flag check (rules, no LLM)
  S->>L: system prompt + last 20 messages + tool schemas
  L-->>S: tool_call create_reminder(args)
  S->>T: validate args with Zod
  T->>DB: rule-based allergy check against profile
  T->>DB: INSERT PendingAction (args, expires in 10 min)
  T-->>S: {status: awaiting_user_confirmation}
  S-->>C: stream text + confirmation card
  Note over DB: No medication written yet
  U->>C: tap "Konfirmasi"
  C->>S: POST /api/chat/actions/:id {decision: confirm}
  S->>DB: atomic claim: pending → executing (owner + not expired)
  S->>DB: execute the STORED args (create medication)
  S-->>C: result: executed
```

## Folder structure

```
app/
  (auth)/masuk, (auth)/daftar     Login and register pages
  (app)/hari-ini                  Today view (main screen)
  (app)/obat, obat/baru, obat/[id]  Medication list, create, edit
  (app)/asisten                   Streaming chat assistant
  (app)/asisten/cara-kerja        System prompt, tools, context budget, live examples
  (app)/simulator                 WIB scheduler simulator with alarm
  (app)/kepatuhan                 Adherence dashboard
  (app)/profil                    Patient profile + notification settings
  (app)/bahasa                    "Analisis bahasa" demo of the language layer
  (print)/kepatuhan/cetak         Printable summary for clinicians
  api/...                         REST routes (see below)
components/                       UI components (DoseCard, MedicationForm, chat cards…)
lib/
  time.ts                         All WIB ↔ UTC handling (single source)
  dose-rules.ts                   Pure rules: schedule, missed, snooze, undo, stock, adherence, streak
  safety.ts                       Rule-based allergy check + red-flag detection
  validation.ts                   Zod schemas for every input
  auth.ts, api.ts
  services/                       DB-backed domain services (doses, medications, adherence, profile)
  ai/
    tools.ts                      Tool schemas (Zod → JSON Schema) + executor
    pending.ts                    PendingAction confirm/cancel (execute-once)
    chat.ts                       Turn orchestration (red flags → mock or LLM loop)
    openrouter.ts                 Streaming client with retries/fallback
    system-prompt.ts              Indonesian safety-enforcing system prompt
    mock.ts                       Scripted assistant for no-API-key mode
    prompt-catalog.ts             Prompt, context budget and worked examples (page + docs/PROMPTS.md)
  language/                       Indonesian language layer (rule-based, see docs/linguistic-design.md)
    normalize.ts, lexicon.ts      Informal spelling → standard forms
    time-expressions.ts           Indonesian time grammar, anchors, ambiguity
    dosage.ts                     Prescription signa (Latin + Indonesian)
    drug-names.ts                 Loanword spelling rules for drug names
    negation.ts                   Negation scope, hypotheticals, intensity
    prescription.ts               Whole prescriptions: R/ items, signa, Roman numerals, duration
  simulator.ts                    In-memory day replay using the real dose rules
  security/                       Push endpoint allowlist, cross-site request check
  client/alarm.ts                 Web Audio alarm + vibration
  notify/push.ts, notify/whatsapp.ts
  worker-tick.ts                  One scheduler tick (generate → mark missed → notify → housekeeping)
  demo.ts                         Shared demo account, rebuilt daily
  rate-limit.ts, cron-auth.ts     DB-backed rate limits; scheduler secret check
app/api/cron/tick                 Scheduler endpoint (serverless replacement for the worker)
worker/index.ts                   Background worker process for local use (node-cron)
prisma/schema.prisma, seed.ts
public/sw.js, manifest.webmanifest, icons/
tests/                            Vitest unit + integration tests
evaluation/                       Linguistic challenge set, v1 baseline, eval runner
docs/                             linguistic-design.md, language-evaluation.md, screenshots
```

## Local setup

Requirements: Node.js 20.3+, npm, and PostgreSQL 14+ (the included `docker-compose.yml` starts one).

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run db:up
```

This starts Postgres in Docker with the credentials already in `.env.example`, plus the `ingatobat_test` database for the tests. Using your own Postgres instead? Put its URL in `DATABASE_URL` and `DATABASE_URL_UNPOOLED`, and create a second database whose name contains `test` for `TEST_DATABASE_URL`.

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

Optional, for push notifications: run `npm run vapid` and copy the two keys into `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in `.env`. Without them everything else works.

Then run the web app and the reminder worker in two terminals:

```bash
npm run dev
```

```bash
npm run worker
```

Open http://localhost:3000 and press **Coba akun demo** (or log in with demo@ingatobat.test / demo12345). The demo account has three medications and four weeks of history.

**AI assistant.** With `OPENROUTER_API_KEY` empty, the assistant runs in **demo mode**: a rule-based script that calls the same tools and shows the same confirmation cards, so the whole flow works without a key. To use a real model, set `OPENROUTER_API_KEY` and pick two tool-capable models (`OPENROUTER_MODEL_PRIMARY`, `OPENROUTER_MODEL_FALLBACK`) from https://openrouter.ai/models.

**Push notifications** need a secure context: `localhost` works, and any other host needs HTTPS. On iPhone/iPad they only work after "Add to Home Screen" (iOS 16.4+); the app explains this in the UI.

**Changing the schema.** Edit `prisma/schema.prisma`, then run `npm run db:migrate:dev -- --name <change>` to create a migration. Deploys apply migrations automatically (`prisma migrate deploy` in `vercel-build`).

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js app |
| `npm run worker` | Reminder worker for local use (on Vercel, `/api/cron/tick` does this) |
| `npm test` | Vitest suite (uses the Postgres test database) |
| `npm run lint` | TypeScript type check |
| `npm run db:up` | Start local Postgres (Docker) |
| `npm run db:migrate` / `db:migrate:dev` | Apply migrations / create a new one |
| `npm run db:seed` | (Re)create the demo account only; other users are never touched |
| `npm run vapid` | Generate VAPID keys |
| `npm run eval:language` | Language-layer evaluation report |
| `npm run docs:prompts` | Regenerate docs/PROMPTS.md from the live prompt, tools and examples |

## Data model

| Model | Purpose |
| --- | --- |
| `User`, `Session` | Email + bcrypt password; sessions store only a SHA-256 of the cookie token |
| `Profile` | Age, sex, weight (kg), allergies, intolerances, pregnancy/breastfeeding status |
| `Medication` | Name, strength, form, instructions, notes, daily WIB times, start/end date, quantity per dose, unit, stock, `scheduleEffectiveFrom`, soft-delete `archivedAt` |
| `DoseEvent` | One scheduled dose. **Unique (medicationId, scheduledAt)**. Status pending/snoozed/taken/skipped/missed, snooze count, taken time, deducted quantity, `notifiedAt`, who/when changed |
| `DoseStatusLog` | Append-only audit trail of every status change (from, to, actor, time) |
| `PushSubscription` | Web Push endpoint per device |
| `ChatMessage` | Chat history (+ rendered cards) |
| `PendingAction` | Assistant-proposed mutation awaiting confirmation (validated args, 10-min expiry, execute-once status) |

All timestamps are stored in UTC. Calendar dates (`startDate`, `endDate`) are WIB dates stored as `YYYY-MM-DD`.

## REST API

All routes except auth require a valid session; every resource is looked up by `id` **and** `userId`. Mutating routes accept only `application/json` bodies, validated with Zod.

| Method | Route | Description |
| --- | --- | --- |
| POST | `/api/auth/register` | Create account + session |
| POST | `/api/auth/login` | Log in (rate-limited) |
| POST | `/api/auth/logout` | End session |
| GET | `/api/auth/me` | Current user |
| GET | `/api/medications` | List (`?archived=1` to include deleted) |
| POST | `/api/medications` | Create. Returns **409 `safety_warning`** if the allergy check matches and `acknowledgeWarnings` is not set |
| GET / PATCH / DELETE | `/api/medications/:id` | Read, update (future doses only), soft delete |
| GET | `/api/today` | Today's doses (generated on demand, missed updated) + low-stock list |
| POST | `/api/doses/:id` | `{action:"take"}`, `{action:"snooze",minutes:15\|30}`, `{action:"skip",reason}`, `{action:"undo"}` |
| GET | `/api/adherence?days=7\|30` | Adherence %, streak, daily bars, missed list, per medication |
| GET | `/api/adherence/export?days=7\|30` | CSV export |
| GET / PUT | `/api/profile` | Read / update profile (with `missingFields`) |
| GET | `/api/push/public-key` | VAPID public key |
| POST / DELETE | `/api/push/subscribe` | Register / remove this device |
| POST | `/api/push/test` | Send a test notification |
| GET | `/api/chat` | History (last 50) with live confirmation-card status |
| POST | `/api/chat` | Send a message; reply streams as NDJSON events (`text`, `card`, `status`, `done`, `error`) |
| DELETE | `/api/chat` | Clear chat history (cancels open proposals) |
| POST | `/api/chat/actions/:id` | `{decision:"confirm"\|"cancel"}` for a PendingAction |
| POST | `/api/language/interpret` | `{text}` → normalisation, times, dosage, drug names, red-flag analysis (nothing stored) |

## Assistant tools

Defined once in Zod (`lib/ai/tools.ts`) and converted to JSON Schema for the model.

| Tool | Type | Behavior |
| --- | --- | --- |
| `get_today_schedule` | read | Today's doses with `doseId`, time (WIB), status |
| `get_adherence_summary` | read | `days: 7 \| 30` → %, counts, streak, recent missed |
| `get_patient_profile` | read | Profile + `missingFields`; shows a "profil belum lengkap" card when fields are empty |
| `interpret_schedule` | read | Runs the Indonesian language layer on the user's wording (`setengah 9`, `abis magrib`, `3 dd 1 p.c.`) and returns times, dosage and clarification questions |
| `create_reminder` | **mutation (proposal)** | Validates with the same schema as the REST API, runs the rule-based allergy check, re-parses the optional `sourceText` and warns on a time mismatch, stores a PendingAction, renders a confirmation card |
| `import_prescription` | **mutation (proposal)** | Takes a whole pasted prescription or medicine list, reads every item deterministically (`lib/language/prescription.ts`), and proposes **all** daily reminders in one confirmation card. "Bila perlu" drugs are listed but not scheduled. Confirming creates them all in one transaction (all or nothing) |
| `log_dose` | **mutation (proposal)** | `taken` / `snoozed` (15/30) / `skipped` (reason). Pre-checks the dose rules, stores a PendingAction, renders a confirmation card |

Tool results sent back to the model contain only what it needs (no name, email or other users' data).

## Indonesian language layer

People type the way Indonesians actually write: `udh minum`, `jam 8 mlm`,
`setengah 9` (= **08:30**), `abis magrib`, `3 dd 1 tab p.c.`, `amoxicillin`
vs `amoksisilin`, `gak sesak napas`. `lib/language/` handles these with
deterministic rules grounded in Indonesian grammar and pharmacy
conventions. No user data is collected. Full write-up:
[docs/linguistic-design.md](docs/linguistic-design.md).

| Module | What it does | Example |
|---|---|---|
| Normalisation | Informal spelling, negator variants, elongation, number words | `sy gk sesek nafas` → `saya tidak sesak napas` |
| Time expressions | Period rules, `setengah`/`kurang`/`lewat`, prayer and meal anchors, ambiguity questions | `setengah 7 malam` → 18:30; `jam 7` → asks "07:00 atau 19:00?" |
| Prescription shorthand | Latin and Indonesian signa, plus a glossary | `3 dd 1 tab p.c.` → 3× sehari, 1 tablet, sesudah makan → 07:00/12:00/19:00 |
| Drug names | Loanword spelling rules, `-ic acid` → `asam -at`, typo tolerance | `diclofenac sodium` → natrium diklofenak |
| Whole prescriptions | Splits `R/` items, attaches each `S …` signa line to its drug, reads Roman-numeral amounts (`No. XV` = 15), course length (`selama 5 hari`), skips the sheet header (doctor, date, patient) | `R/ Amoxicillin 500 mg No. XV / S 3 dd 1 tab p.c. selama 5 hari` → 07:00, 12:00, 19:00 for 5 days, stock 15 |
| Negation | Negation scope with clause boundaries for the emergency check | `tidak sesak tapi dada sakit` → alarm; `gak sesak napas` → no alarm |

Where it is used: the demo and LLM chatbot (new read-only tool
`interpret_schedule`; `create_reminder.sourceText` is re-parsed on the server
and the confirmation card warns if the model's times disagree), the
emergency and allergy checks, the **"Isi otomatis dari aturan pakai"** box on
the medication form, and the **Analisis bahasa** page (`/bahasa`), which shows
every step.

**Evaluation.** There are 151 hand-written challenge cases, one per
phenomenon (`npm run eval:language` → [docs/language-evaluation.md](docs/language-evaluation.md)):
the baseline (v1) passes 26% and the language layer 95%, with 0 regressions
and 8 known limitations kept visible. The cases were written by the same
author as the rules, so this measures coverage of documented phenomena,
**not** real-world accuracy.

## Prescription → daily reminders

Paste a doctor's prescription (or a pharmacy label list, one medicine per
line) into the assistant. Example:

```text
R/ Amoxicillin 500 mg No. XV
S 3 dd 1 tab p.c. selama 5 hari
R/ Paracetamol 500 mg No. X
S 3 dd 1 tab p.r.n.
R/ Cetirizine 10 mg No. V
S 1 dd 1 tab h.s.
```

One card proposes Amoxicillin at 07:00/12:00/19:00 WIB **every day** until
the 5th day (stock 15) and Cetirizine at 21:00 every day (stock 5), and lists
Paracetamol as not scheduled because it is *bila perlu*. Nothing is saved
until **Konfirmasi**; then all reminders are created together. Allergy
warnings still apply per drug. The reading is rule-based, so the AI model
never invents the times; it only passes the text to the tool. Works in demo
mode too.

**From a photo.** The 📷 button in the chat reads a photo or screenshot of a
prescription or pharmacy label with an image-capable model (e.g.
`openai/gpt-6-luna`), then:

1. asks for consent once (the photo goes to the AI provider; IngatObat never stores it, and re-encoding the photo in the browser removes its GPS/EXIF data),
2. shows the transcription for the user to **check and edit**; anything unreadable is written `[?]`, and sending is blocked until every `[?]` is fixed and the user ticks "Saya sudah mencocokkan…",
3. sends the checked text through the same prescription reader and Konfirmasi card as typed text.

The model only transcribes (no tools, temperature 0, told to ignore text in
the photo that looks like instructions and to skip patient details). Needs
`OPENROUTER_API_KEY`; in demo mode the button explains how to type the
prescription instead. Handwritten prescriptions are often misread, which is
why the review step cannot be skipped.

## WIB scheduler simulator and alarm

- **`/simulator`** replays a day of reminders on a fast clock (1×, 60×, 600×)
  with the same rules as the real scheduler (`lib/simulator.ts` reuses
  `lib/dose-rules.ts`): rings at the scheduled WIB minute, snooze 15/30 minutes
  (max 2), missed after 60 minutes. Uses your medicines or a sample set. Nothing
  is saved and no notification is sent.
- **In-app alarm** on Hari Ini ("Alarm saat aplikasi terbuka"): when a dose is
  due while the app is open, a sound (Web Audio, no files) and vibration play
  and a full-screen card offers "Sudah diminum" / "Tunda 15 menit". Push
  notifications still cover the case where the app is closed.

## System prompt and context window

The in-app page **`/asisten/cara-kerja`** loads the real system prompt, the
tool list and the context budget from the server code, and runs nine example
inputs live through the deterministic layers (input → the problem it tests →
output). `npm run docs:prompts` writes the same content to
[docs/PROMPTS.md](docs/PROMPTS.md).

Context window: depends on the model. `openai/gpt-6-luna` has about
1,050,000 tokens and `openai/gpt-4o-mini` 128,000. Each turn sends at most about 14,000: system prompt (~1,300), tool
definitions (~1,300), the WIB date/time and the last 20 messages. History is
kept short on purpose: schedules are always re-read from the database through
tools, never from chat memory.

## Key design decisions

- **Hybrid, not chat-only.** The database is the system of record. The chat cannot write anything by itself; the UI and the worker work without it.
- **WIB only.** `lib/time.ts` converts with a fixed +7h offset (Indonesia has no DST), so results never depend on the server's time zone.
- **Dose rows, generated on demand.** Today's `DoseEvent`s are created when the Today view or worker runs; the unique constraint makes this idempotent. Creating or editing a medication sets `scheduleEffectiveFrom`, so no doses appear in the past, and existing history is never rewritten.
- **Idempotent dose logging.** Each state change is a conditional update on the expected current status, in the same transaction as the stock change. A double tap (or tap + chat confirm) logs once and deducts stock once. The medication row is locked (`SELECT … FOR UPDATE`) for the whole transaction, so even simultaneous actions on different doses of one medication, arriving at different server instances, can never overdraw the stock.
- **Rules:** missed 60 min after the later of `scheduledAt`/`snoozedUntil`; max 2 snoozes; undo "taken" within 5 minutes (restores the exact quantity deducted); low stock when stock < quantityPerDose × dosesPerDay × 3.
- **Adherence** = taken / (taken + skipped + missed); pending and future doses are excluded. **Streak** = consecutive WIB days (ending today or yesterday) with every dose taken.
- **Serverless-ready.** Nothing depends on one long-running process: rate limits live in the database, the scheduler is an idempotent HTTP endpoint (`/api/cron/tick`, protected by `CRON_SECRET`), and dose rows are created with `ON CONFLICT DO NOTHING`.
- **Notifications** are claimed atomically (`notifiedAt`) before sending, so overlapping scheduler runs never double-send; a snoozed dose is re-notified at its snooze time. Expired subscriptions (404/410) are deleted. Android/desktop notifications include "Sudah diminum" and "Tunda 15 menit" action buttons.
- **LLM client:** 30s timeout (also between stream chunks), 2 retries with exponential backoff + jitter on 408/409/425/429/5xx/network errors, then fallback to the next model; non-retryable errors (e.g. 400, model can't use tools) skip straight to the fallback. Retries only happen before any output is streamed.

## Security & clinical-safety checklist

**Security**

- [x] LLM API key only on the server; the browser never talks to OpenRouter
- [x] Passwords hashed with bcrypt (cost 12); session tokens random 256-bit, stored hashed, httpOnly + SameSite=Lax (+ Secure in production) cookies
- [x] Every API route requires a session and scopes every query by `userId` (cross-user access returns 404)
- [x] Zod validation on every body, profile update and tool argument; unknown tool arguments rejected (`.strict()`)
- [x] Assistant confirmations execute **server-stored** args only; the client sends just the PendingAction id. Ownership, 10-minute expiry and execute-once are enforced atomically
- [x] JSON-only mutation endpoints (blocks simple cross-site form posts) on top of SameSite cookies
- [x] Rate limits, stored in the database (shared by all server instances): chat 20/min and 200/day per user, login 10 per 15 min per email and 30 per IP, registration 10/hour per IP, demo sign-in 20/hour per IP
- [x] Scheduler endpoint requires `CRON_SECRET` (constant-time comparison) and refuses to run if it is unset
- [x] Shared demo account is rebuilt daily and never touches other users; the login page warns not to enter personal data there
- [x] Same error for unknown email and wrong password (no account enumeration)
- [x] Chat rendering builds React elements (no `dangerouslySetInnerHTML`); CSV export neutralizes formula injection
- [x] Security headers: Content-Security-Policy (same origin only, no frames), HSTS, nosniff, frame deny, referrer and permissions policy, COOP
- [x] Cross-site API requests refused by `Origin` / `Sec-Fetch-Site` check (CSRF defense in depth)
- [x] Push subscription URLs limited to the real browser push services (prevents server-side request forgery); max 10 devices per account
- [x] Login takes the same time for unknown emails and wrong passwords
- [x] Prescription photos: explicit consent, JPEG/PNG/WebP checked by their bytes (max 3 MB), never stored or logged, EXIF removed in the browser, 5 per 10 minutes and 30 per day per account, model has no tools
- [ ] For real patients: nonce-based CSP, database backups and encryption-at-rest review, account deletion/export, audit log retention policy, and a data processing review under UU PDP

**Clinical safety**

- [x] Persistent "bukan dokter" disclaimer on the assistant screen
- [x] Red flags (sesak napas, nyeri dada, pingsan, kejang, overdosis, reaksi alergi berat, self-harm…) detected **deterministically before any LLM call**, with a fixed reply pointing to 119 / IGD (119 ext. 8 for mental health) and a "Telepon 119" button
- [x] Allergy/intolerance matching is rule-based; the LLM can explain warnings but does not decide them. Warnings require an explicit "tetap simpan / tetap konfirmasi"
- [x] The system prompt forbids diagnosis, dose changes, and "double the missed dose" advice, and requires grounding answers in tool data
- [x] Missing-data warnings when a question depends on empty profile fields
- [x] The assistant can never claim a change is saved before the user confirms it
- [x] The UI explains browser/OS notification limits and recommends a phone alarm for critical medicines
- [ ] The allergy alias map is a **demo**. Production needs a curated drug knowledge base reviewed by pharmacists, including drug-drug interactions

**Privacy (Indonesia, UU PDP No. 27/2022)**

Health data is *data pribadi yang bersifat spesifik* (specific personal data) under Law No. 27 of 2022 on Personal Data Protection, which requires a clear legal basis (typically explicit consent), purpose limitation, security safeguards, and honoring data-subject rights (access, correction, deletion). This MVP applies **data minimization** toward the LLM: only the current WIB time and the tool results needed for a request are sent, never the user's name or email. A production version would need explicit consent before sending health data to a third-party AI provider, a data processing agreement with that provider, a privacy notice, a data retention policy, and account deletion/export.

## Testing

```bash
npm test
```

308 tests (Vitest), including integration tests against a real PostgreSQL database:

- WIB conversion, including the UTC midnight boundary and month/year rollover
- Schedule generation (date range, `scheduleEffectiveFrom`, archived medications)
- Missed-dose detection (with and without snooze), snooze limit, undo window
- Idempotent logging: repeated and **concurrent** "take" requests deduct stock once; simultaneous takes of different doses never overdraw stock (fails every time without the row lock)
- Database rate limiter under concurrency; scheduler secret check; daily demo rebuild that leaves other users untouched
- AI chat deadline: stops retries/fallback and aborts a reply that is already streaming
- Edits only affect future, untouched doses; notifications are claimed once per due time
- Tool argument validation (invalid times, unknown keys, conditional fields, unknown tools)
- PendingAction: nothing written before confirm, execute-once under concurrent confirms, other users and expired actions rejected
- Allergy rule check and red-flag detection
- OpenRouter client: streaming parse, retry with backoff, fallback, timeout
- Language layer unit tests, plus every non-limitation case of the 151-case linguistic challenge set as a regression test
- `create_reminder` source-text cross-check (an LLM reading `setengah 9` as 09:30 gets a warning)
- Prescription reader (R/ and signa splitting, Roman numerals, course length, bila perlu, header lines) and the `import_prescription` flow: one card, nothing saved before confirm, allergy re-check, **all-or-nothing** when the database fails mid-way
- Scheduler simulator: rings on the WIB minute, snooze limit, missed after 60 minutes
- Security: push endpoint allowlist, cross-site request check
- Prescription photos: file-type checks by bytes, consent required, request sent to the vision model with no tools, `[?]` handling, fallback model, nothing stored, rate limit

```bash
npm run eval:language   # baseline vs language layer → docs/language-evaluation.md
```

## Out of scope / future work

On-device reading of photos without an AI key, caregiver read-only share links, actual SMS/WhatsApp sending (a stub interface exists in `lib/notify/whatsapp.ts`), a drug interaction database, multi-time-zone support (WITA/WIT), "every N hours" schedules, and native mobile apps.
