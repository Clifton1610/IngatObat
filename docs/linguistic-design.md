# Linguistic design: the Indonesian language layer

IngatObat's users write the way Indonesians actually type: informal spelling
(`udh minum`, `jam 8 mlm`), time expressions that work differently from
English (`setengah 9` is 08:30, not 09:30), prayer and meal times as clock
references (`abis magrib`), Latin prescription shorthand copied from a label
(`3 dd 1 tab p.c.`), and drug names in either English or Indonesian
spelling (`amoxicillin` / `amoksisilin`).

The language layer (`lib/language/`) is a set of deterministic, rule-based
analysers grounded in descriptive grammar and pharmacy conventions. It needs
no user data and no machine-learning model, and every decision it makes can
be explained to the user.

| Module | Phenomenon | Used by |
|---|---|---|
| `normalize.ts` + `lexicon.ts` | Informal register: abbreviations, negator variants, expressive elongation, number words, regional spellings | All of the below |
| `time-expressions.ts` | Indonesian clock-time grammar, day periods, prayer/meal anchors, ambiguity | Chatbot, `interpret_schedule` tool, form helper |
| `dosage.ts` | Prescription signa (Latin + Indonesian) | Chatbot, form helper |
| `drug-names.ts` | Loanword spelling adaptation, salt/acid morphology, typo tolerance, lay category terms | Allergy check, chatbot |
| `negation.ts` | Negation scope, clause boundaries, hypotheticals, intensity | Emergency (red-flag) detector |

## Why rules here, and where the LLM fits

The schedule and the safety checks must be **auditable and reproducible**:
the same sentence should always give the same reminder time, and a false
"not an emergency" must never come from a probabilistic guess. So the layer
is deterministic, and the LLM (when enabled) uses it as a tool:

1. The system prompt tells the model to call `interpret_schedule` instead of
   guessing what an expression means.
2. `create_reminder` takes the user's original words as `sourceText`. The
   server re-parses them and puts a **"Periksa jam"** warning on the
   confirmation card if the model's proposed times disagree (for example a
   model that reads `setengah 9` as the English "half nine", 09:30).
3. The red-flag check runs before any LLM call, so the model never decides
   whether something is an emergency.

## 1. Informal register (normalisation)

Indonesian chat writing has a large, stable set of informal forms. The
normaliser maps them to standard forms **before** any other analysis and
records every change, so the UI can show "udh → sudah".

- **Abbreviation by vowel deletion:** `udh` → sudah, `blm` → belum, `sdh`,
  `skrg`, `mlm`, `pgi`, `jm`, `mnt`, `yg`, `dgn`, `krn`, `tp`.
- **Negator variants:** `gak`, `ga`, `gk`, `nggak`, `ngga`, `enggak`,
  `ndak`, `tdk`, `tak` → `tidak`. This matters for negation scope (§5).
- **Colloquial and regional lexis:** `abis` → habis, `ntar` → nanti,
  `mules` → mulas, `semaput` (Javanese) → pingsan, `nafas` → napas,
  `sesek` → sesak, `nyesek` (kept, matched as a chest-tightness word).
- **Prayer-name spelling variants:** `magrib/mahrib` → maghrib,
  `dzuhur/duhur/lohor` → zuhur, `ashar` → asar, `isyak` → isya.
- **Expressive elongation:** `sesaaak` → sesak (three or more repeated
  letters are collapsed; legitimate double letters such as *saat* are kept).
- **Number words → digits:** `tujuh` → 7, `dua belas` → 12,
  `dua puluh satu` → 21. `setengah` and `sekali` are deliberately **not**
  converted: `setengah` has a special meaning in clock times (§2), and
  `sekali` means both "once" and "very".
- **Idioms:** `kebanyakan minum obat` ("took too much medicine") →
  `kelebihan dosis` (overdose).

## 2. Time expressions

All times are WIB (UTC+7). The parser returns resolved times (with an
explanation and an `approximate` flag) **and** ambiguities it will not guess.

**12-hour clock + day period.** Indonesian speakers usually say a 12-hour
time with a period word, and the periods overlap in ways English AM/PM
doesn't:

| Period | Hours it combines with | Result |
|---|---|---|
| pagi | 1–11 | as is (`jam 7 pagi` = 07:00) |
| siang | 10–12 → as is; 1–4 → +12 | `jam 11 siang` = 11:00, `jam 1 siang` = 13:00 |
| sore / petang | 1–7 → +12 | `jam 4 sore` = 16:00 |
| malam | 6–11 → +12; 12 → 00; 1–4 → as is | `jam 8 malam` = 20:00, `jam 2 malam` = 02:00 |
| subuh / dini hari | as is | `jam 4 subuh` = 04:00 |

**`setengah N` counts towards the next hour.** Like Dutch *half negen*,
`setengah 9` is 08:30. English speakers (and LLMs trained mostly on
English) tend to read it as 09:30. This is the main case for the
server-side cross-check.

**`kurang` / `lewat` / `lebih`.** `jam 8 kurang seperempat` = 07:45,
`jam 9 kurang 10` = 08:50, `jam 7 lewat 15` = 07:15,
`jam 6 lebih seperempat` = 06:15.

**Coordination ellipsis.** In `jam 8 pagi dan malam` the hour is shared by
both period words → 08:00 and 20:00.

**Notation consistency.** If a message uses an unambiguous 24-hour number
(`jam 7 dan 19`), a bare `7` in the same message is read as 07:00 instead of
being flagged as ambiguous.

**Anchors (approximate, flagged as such).** Daily life is organised around
prayer and meal times, so people use them as clock references:

| Anchor | Base (WIB, Jakarta) | habis/sesudah/setelah | sebelum |
|---|---|---|---|
| subuh | 04:30 | +15 min | −15 min |
| zuhur | 12:00 | +15 | −15 |
| asar | 15:15 | +15 | −15 |
| maghrib | 18:00 | +15 | −15 |
| isya | 19:15 | +15 | −15 |
| sarapan / makan pagi | 07:00 | +30 | −30 |
| makan siang | 12:00 | +30 | −30 |
| makan malam | 19:00 | +30 | −30 |
| sebelum tidur | 21:00 | | |
| bangun tidur | 05:30 | | |

Prayer times shift through the year and by city. These values are
conventions for a demo; the card says "perkiraan" (approximate) and the user
confirms or edits the time.

**Ambiguity, not guessing.** A 12-hour time with no period (`jam 7`), `jam 12`,
and `malam` on its own (anywhere from 18:00 to midnight) produce a
clarification question with options (for example "07:00 atau 19:00?")
instead of a silent default.

**Non-times.** Greetings (`selamat pagi`), durations (`selama 5 hari`) and
strengths (`500 mg`) are excluded.

## 3. Prescription shorthand (signa)

Indonesian prescriptions and pharmacy labels mix Latin abbreviations with
Indonesian:

| Written | Origin | Meaning |
|---|---|---|
| `S.` / `Sig.` | signa | aturan pakai (instructions) |
| `3 dd 1` | ter de die | 3 kali sehari, 1 tiap kali |
| `a.c.` / `p.c.` / `d.c.` | ante / post / durante coenam | sebelum / sesudah / saat makan |
| `h.s.` | hora somni | sebelum tidur |
| `mane` / `o.m.`, `nocte` / `o.n.` | (omni) mane / nocte | pagi / malam |
| `p.r.n.` / `s.o.s.` | pro re nata / si opus sit | bila perlu |
| `u.e.` | usus externus | pemakaian luar |
| `tab`, `caps`, `pulv`, `gtt` | tabuletta, capsula, pulvis, guttae | tablet, kapsul, bungkus, tetes |
| `cth` / `C` | cochlear theae / cochlear | sendok teh (5 ml) / sendok makan (15 ml) |
| `3x1`, `sehari 3 kali` | Indonesian | 3 kali sehari, 1 tiap kali |

The reader outputs structured fields, a plain Indonesian sentence ("3 kali
sehari, 1 tablet, sesudah makan") and a glossary of every abbreviation it
recognised. It suggests reminder times by convention (meal-based if a meal
relation is given, otherwise evenly spaced; `a.c.` moves times 30 minutes
earlier). `p.r.n.` medicines are **not** scheduled.

## 4. Drug names across spelling systems

Indonesian adapts international non-proprietary names (INN) using regular
loanword spelling rules, so one drug has two common spellings. The layer
reduces both to a shared **phonetic key**:

| Rule | Example |
|---|---|
| x → ks | amoxicillin → amoksisilin |
| c before e/i/y → s, otherwise → k | cetirizine → setirizin, captopril → kaptopril |
| ph → f, th → t, ch → k, qu → kw, y → i | chlorpheniramine → klorfeniramin, hydrochlorothiazide → hidroklorotiazid |
| double consonant → single | allopurinol → alopurinol |
| final silent -e dropped | amlodipine → amlodipin |
| *-ic acid* → *asam -at* (morphology + word order) | mefenamic acid → asam mefenamat |
| *X sodium/potassium* → *natrium/kalium X* | diclofenac sodium → natrium diklofenak |

Small typos are tolerated with edit distance on the key (1 edit for 6+
letters, 2 for 9+); short words never fuzzy-match (`mama`, `makan`).
Everyday category phrases (`obat darah tinggi`, `obat gula`, `obat maag`)
are recognised as categories, and the assistant asks for the specific name.
Brand names are intentionally excluded (no real company names in this
project).

This feeds the **allergy check**: an allergy entered as "amoxicillin" now
matches a medicine saved as "Amoksisilin", and a typo like "Amoxcillin"
still triggers the penicillin warning.

## 5. Negation, scope and intensity in the emergency check

The previous version showed the emergency card for "saya **tidak** sesak
napas". The negation module decides, for each emergency phrase found,
whether a negator governs it:

- **Negators:** tidak (after normalising gak/nggak/…), bukan, belum, tanpa,
  tiada, jangan.
- **Scope:** look left from the phrase over up to four words, skipping
  fillers such as *saya, merasa, terasa, terlalu, pernah, sudah, lagi*.
  Scope ends at a clause boundary: punctuation or a contrastive or
  sequential conjunction (*tapi, tetapi, namun, melainkan, padahal, cuma,
  lalu*). So "tidak sesak napas **tapi** dada sakit" still triggers on the
  chest pain.
- **Negation inside the symptom:** in "gk bisa napas" the negation is part
  of the emergency phrase (*tidak bisa napas*), so it triggers.
- **Hypotheticals** (*kalau, jika, apakah*) are detected and shown, but
  **still trigger**. A false alarm costs less than a missed emergency.
- **Self-harm** phrases show support resources even when negated.
- **Intensity** (*banget, sekali, parah, sangat* vs *agak, sedikit*) is
  reported on the analysis page. It does not change the decision.

Coordination such as "tidak batuk dan sesak napas" is ambiguous (does
*tidak* cover both?), so it takes the safe reading: alarm.

## 6. Evaluation: challenge set, not a corpus

`evaluation/challenge-set.ts` contains 151 hand-written cases, each
targeting one phenomenon from this document, with a note explaining it.
This follows behavioural testing ("CheckList", Ribeiro et al., 2020):
minimal, targeted inputs per capability instead of a sampled corpus.
`npm run eval:language` scores the language layer against a copy of the v1
code (`evaluation/baseline.ts`) and writes `docs/language-evaluation.md`.

| Category | Cases | Baseline (v1) | Language layer |
|---|---:|---:|---:|
| Time expressions | 57 | 28% | 95% |
| Prescription shorthand | 25 | 0% | 96% |
| Negation & scope | 32 | 44% | 97% |
| Informal spelling | 14 | 14% | 93% |
| Drug names | 23 | 30% | 91% |
| **Total** | **151** | **26%** | **95%** |

**How to read this honestly:**

- The cases were written **alongside the rules by the same author**, so
  this is in-sample coverage of documented phenomena, not a held-out
  accuracy estimate. Real messages would score lower, and the
  distribution of phenomena in real use is unknown.
- v1 had no prescription reader or normaliser, so those 0%/14% rows show
  added coverage, not an improvement on a comparable task.
- The 8 failing cases are deliberately kept as **known limitations**
  (listed below). Every other case is a Vitest regression test
  (`tests/challenge-set.test.ts`).

### Known limitations

- Period word before the clock time: `nanti sore jam 5`.
- Interval phrasing: `tiap 8 jam`.
- Arabic loan with apostrophe: `ba'da isya`.
- Conditional implying as-needed use: `kalau demam minum 1 tablet`.
- Negation **after** the symptom in elliptical answers: `sesak napas? tidak kok`.
- Reduplication written with a digit: `tiba2` (stays as is).
- Brand names (`panadol`) and pharmacy abbreviations (`PCT`) are not covered.

### What a stronger evaluation would need

A held-out test set written by someone who did not write the rules (for
example a pharmacist and Indonesian speakers paraphrasing real label
instructions), with inter-annotator agreement on the expected answers.
That was out of scope here because it requires collecting data from people.

## Whole prescriptions (`lib/language/prescription.ts`)

A doctor's prescription is its own written genre in Indonesia, with fixed
parts the reader relies on:

| Part | Example | How it is read |
|---|---|---|
| Superscription `R/` (*recipe*, "take") | `R/ Amoxicillin 500 mg No. XV` | Starts a new item, even mid-line |
| Inscription: drug + strength | `Amoxicillin 500 mg` | Drug-name matcher (loanword spelling rules); strength `mg/mcg/g/iu/%` |
| Subscription: amount, *numero* in Roman numerals | `No. XV` = 15 | Roman-numeral reader; becomes the starting stock, but only for countable units (`No. I` of a syrup is one bottle, not 1 ml) |
| Signa `S` (*signa*, "label it") | `S 3 dd 1 tab p.c.` | The signa reader; the signa line wins over the R/ line, so a bottle size such as `syr 60 ml` is never read as the dose |
| Course length | `selama 5 hari`, `seminggu` | End date; `2 hari sekali` ("every other day") is not a duration |
| Sheet header / footer | `dr. …`, `SIP …`, `Pro: Ibu Sari` | Recognized and skipped |

Plain lists ("Amlodipin 5 mg 1x1 pagi" per line, or items separated by `;`)
go through the same steps. Items marked *p.r.n.* / *bila perlu* are reported
but never scheduled. Tests: `tests/prescription.test.ts`.
