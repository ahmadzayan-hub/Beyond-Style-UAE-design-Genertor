# Production Readiness

## Shopify design studio integration — 2026-12-02 (draft only)

This slice adds a reusable Shopify theme component and a customer-only `/embed`
route on top of the standalone workshop branch. It is not a registered Shopify
app, Theme App Extension, OAuth installation, cart integration or checkout flow.
The implementation and operator instructions are in
[integrations/shopify](../integrations/shopify/README.md).

### Installed draft resources

- The live theme remains `169950478561` (Beyond Style QA 29 Nov), role `MAIN`.
- Backup `170107109601` (Backup before Design Studio 2 Dec 2026) was created
  before edits; its files were not edited.
- Preview `170107306209` (Beyond Style Design Studio Preview) contains the new
  section, asset, page template and merged locale/index changes. It remains
  `UNPUBLISHED`, with the generator disabled in both page and home settings.
- Page `169130197217`, handle `design-studio`, uses the new template and remains
  `isPublished=false`. Existing menus, products, prices, stock, payments and
  subscriptions were not changed. No test purchase was created.

The embed accepts only the exact approved storefront origins. Private routes
retain their anti-framing policy. No customer/design payload or credential is
sent in parent/child messages, and the real design form cannot mount before a
successful backend readiness response and a working session-storage probe.
The existing Arabic toggle updates component copy without resetting an active
design iframe. Disabled mode makes no generator request and creates no iframe.
Physical calibration and technical review still govern manufacturing release.

### Verification and its limits

- Next.js production build passed. Frontend security/unit tests: **7/7**.
- Chromium contract checks: **8/8**, using a local production Next build,
  synthetic HTTP readiness responses and a synthetic storefront parent. They
  cover readiness/failure/retry, session-storage denial, isolated framing,
  suppressed private navigation/auto-claim/resume, and no horizontal overflow
  at 360, 390 and 1280 px. This is not a live backend or Shopify E2E test.
- Parent contract tests: **13/13**, using the actual theme JavaScript with a
  minimal DOM/timer harness; origin/source/channel/version rejection, bounded
  height, timeout, lifecycle/reload and language preservation are covered.
- Shopify Liquid validation passed for all seven installed files and again
  for the four bilingual changes. Network access to current upstream schema
  resources failed, so the validator used its bundled fallback resources.
  Shopify Admin accepted the files without user errors; final checksum readback
  matched the saved seven-file set.
- Actual Shopify mobile preview was visually inspected. The actual storefront
  Arabic button changed the component heading, introduction, unavailable state
  and contact text; its root had `lang=ar`, `dir=rtl` and zero iframes. The theme
  and page stayed unpublished. No working design generation is claimed.

Evidence: [shopify-integration-2026-12-02.json](evidence/shopify-integration-2026-12-02.json).
The earlier backend/workshop suites below were not rerun for this frontend/theme
slice, and their counts must not be added to the current verification counts.

### Concrete activation blockers

The public frontend still serves the older production commit `bf94dd9`; the new
`/embed` code has not been deployed to that public origin. Both `/health` and
`/ready` at the configured Replit backend return HTTP 404 with “This app isn't
live yet”. The first verified Replit connection locates the existing application
but reports `found:false` for its publishing status. A second connection lookup
did not yield a verified result and no publishing action was attempted.

The dedicated Supabase project `beyond-style-design-generator`
(`vhltcsexpwxxinedwblv`) exists but is `INACTIVE`. An attempted restore of that
existing project returned `INVALID_ARGUMENT` without a detailed reason; a later
read confirmed it was still inactive. This is not evidence of a billing cause.
No schema, data or subscription change resulted, and the unrelated active
`beyond-style` project was not repurposed.

Activation requires restoring the dedicated database, providing the backend's
secure connection and private durable-storage configuration, deploying/migrating
the backend and obtaining real HTTP 200 `/ready` with `status:"ready"`, then
deploying the public embed frontend and validating an isolated end-to-end design
flow. Only then should the section, page and menu be enabled on a fresh copy of
the latest live theme. The Shopify draft is intentionally not published while
these service dependencies remain unavailable.

## Standalone material-bound workshop release — 2026-12-02 (not deployed)

This section supersedes older statements below that treat customer approval,
a catalogue `workshop_ready` flag, geometric QA, or an order state as sufficient
for commercial manufacture. Historical test results below apply to their named
commits, not automatically to this branch.

### Delivered scope

- An Arabic/English `/workshop` operations console: approved-version intake,
  material specification, dimensioned agreement proof and exact text, visible
  release blockers, technical review, state transitions, QC/rework and required
  delivery fields. A reference is exposed on the approved customer screen so
  staff can open the corresponding workshop order.
- Distinct design specifications for silver 925 + 18K plating (target 3 µm) and
  stainless 316L + PVD (coating thickness unspecified). Neither was assigned
  invented workshop limits or a fabricated calibration. Missing exact profiles
  permit labelled reference-based design proofs but block commercial release.
- Actual candidate and version validation rules are persisted; nested evidence
  hashes survive a PostgreSQL JSONB round trip. New generation and edits resolve
  the exact current material/product profile when it exists. Edits create a new
  unapproved version; original material context and rules remain unchanged.
- Customer approval binds the frozen material/rules context in its hash and
  audit event. Migration `f4a5b6c7d8e9` makes the material context and rule version
  immutable in PostgreSQL. Legacy candidates lacking actual rules provenance
  require a new request; legacy approvals lacking material binding cannot release.
- One release gate checks approval, text/geometry integrity, font rights,
  validation provenance, material/product/thickness, current profile identity,
  physical-calibration evidence and a technical review tied to that same scope.
  It runs before production exports, cache replay, workshop release transitions
  and every pack download. Failed export fidelity is rejected before returning
  a production file or creating its record. PNG remains an approved preview.
- Calibration results reject coupons from another material/product/profile or
  changed feature dimensions. Measured profiles alone cannot authorize export.
- Workshop and approval row locks follow one order, preventing a stale QC→READY
  request from overwriting REWORK and preventing a stale ORM approval from
  surviving a committed revocation. Failed moves do not leak delivery fields.
- Production packs contain the actual SVG, DXF and base64-encoded PDF, plus
  material context, review evidence, hashes, tolerances and history. Repeated
  downloads return complete, fidelity-checked files rather than empty cached
  content. DXF creation metadata can change byte hashes between fresh exports.

### Access and rollout

`ADMIN_API_TOKEN` performs operations. A different server-side
`TECHNICAL_REVIEWER_API_TOKEN` reads orders/proofs and records technical review;
it cannot create orders, move states or download production packs. The existing
design-review credential is not silently granted this authority. Credential
separation is not person-level identity or MFA. Tokens are held in page memory,
not browser storage. The new review credential defaults to unset/closed.

No production deployment, subscription change, Shopify price change or production data
migration was executed. No live workshop profile was promoted. Commercial
production remains blocked on actual material/process calibration and review.
Operator guide: [STANDALONE_WORKSHOP.md](STANDALONE_WORKSHOP.md).

### Verification for this branch

- Backend dependencies installed with the repository's exact pins in an isolated
  Python environment. Tests use disposable PostgreSQL 16.2 with synthetic local
  credentials; migrations include the new scope-lock trigger. No existing
  database or `.env` secrets are used.
- Initial regression batches: calibration kit/admin **34 passed**; workshop,
  approval/export and release **25 passed**; updated release/concurrency and
  scope-immutability batch **10 passed**. These overlap and must not be added.
- Final combined regression batch: **160 passed, 0 failed, 0 errors, 0 skipped**
  in 470.45 seconds. It covered release/provenance/concurrency, workshop states,
  calibration, approval/cache, agreement proofs, manufacturing gates, API golden
  path, lineage/AI-raster separation, vector exporters, validator and Arabic
  shaping. This is a targeted suite, not the entire repository suite.
- Final recheck after adding PDF to the pack: **11 passed** in 22.83 seconds,
  including decoded PDF bytes/hash, an Alembic downgrade/upgrade cycle and the
  vector-edit suite. One case overlaps the main batch: **170 unique backend
  cases passed across the two final batches**, not 171 distinct tests.
- Final frontend production build: **PASS** with `/workshop` included. Headless
  Chromium 149 browser contract verification: **16/16 checks**, 49 intercepted
  synthetic API calls, no page errors, no horizontal overflow at 360/390 px;
  Arabic/English, proof gating, role rejection, state/delivery controls,
  storage-free credentials and byte-preserving SVG/DXF/PDF downloads checked.
  Five synthetic screenshots were inspected. This is UI contract verification,
  not an HTTP full-stack E2E or a real manufacturing trial.
- OpenAPI snapshot: **98 paths**, regeneration check passed. Secret scan and
  `git diff --check` passed. Evidence summaries are
  [backend](evidence/standalone-workshop-backend-2026-12-02.json) and
  [UI](evidence/standalone-workshop-ui-2026-12-02.json).
- Production calibration, live deployment, paid AI providers and the complete
  historical P0 acceptance programme have not been validated by these tests.

### Remote CI blocker

The first pull-request CI run for commit
`ed460f635f82095dc122e1e2f1fe144f8943bab0`,
[run 46753457115](https://github.com/ahmadzayan-hub/Beyond-Style-UAE-design-Genertor/actions/runs/46753457115),
failed before executing any backend, frontend or secret-scan steps; E2E was
skipped. The GitHub run summary explicitly reports for all three jobs:
"The job was not started because your account is locked due to a billing issue."
This was verified on 2026-12-02 (Asia/Dubai). It is an account/runner-start blocker,
not evidence of a failing application test. The local verification above remains
the available test evidence; remote CI must be rerun after the account owner
resolves the billing lock. No billing or spending settings were changed.

The existing Vercel integration reported a successful branch preview for that
commit. A preview build does not establish a deployed backend, migrated database,
working full-stack workshop, or production manufacturing readiness. PR #8 remains
a draft and has not been merged or deployed to production.

## Customer CORS repair — 2026-10-24 (not deployed)

- Independent review of PR2 head `317009a6c8abbd2d7f243ab39e6c75df995d8ef2`
  reproduced a real cross-origin failure: the frontend sends `X-Customer-Token`
  for account, saved-design, claim and resume requests, but the backend omitted
  it from its CORS header allowlist. Starlette returned 400 for both GET and
  POST preflights. Add only that existing authentication header; origins,
  credential policy and server-side token verification remain unchanged.
- The read-only production probe now requests the real session/customer/content
  headers and requires a successful preflight, POST permission and all requested
  headers. Previously an error response carrying allow-origin was a false pass.
- Fourteen isolated tests pass: three real-Starlette CORS contract tests (including
  denied foreign origin/unlisted header), six smoke safety tests and five SMTP
  TLS tests. The customer GET/POST regression failed before the fix. No sockets,
  OTPs, customer messages, provider calls or live business data were used.
  Commands from `backend`: `python -m unittest discover -s tests -p
  test_customer_cors_contract.py -v`, likewise `test_production_smoke_safety.py`
  and `test_smtp_transport.py`. These are not full-stack or browser acceptance.
- Fresh hosting metadata: Vercel frontend production remains
  `d36d20a00ac1c3b1ca6f29a2e9b56563f134cb4e`, not this PR. Replit reports
  deployment `c6cda896-bae1-4ce3-98f2-c9246dc4876a` **suspended** for the canonical
  backend. Its deployed source SHA/root is not established by publish-status
  metadata. Do not infer healthy backend or functional login from frontend READY.
- No merge, deployment, hosting/settings/credential changes or migration was
  performed. Resume/release approval, exact backend source verification,
  existing contact-pepper migration, backup and provider acceptance remain gates.

## SMTP transport repair — 2026-10-23

- The SMTP adapter now verifies the relay certificate and hostname using
  `ssl.create_default_context()` before credentials or the OTP are sent.
  Recipient refusal is reported as FAILED, not SENT.
- Five isolated transport regressions passed on Python 3.12.14:
  `cd backend && python -m unittest discover -s tests -p test_smtp_transport.py -v`.
  Fake transports only: trusted-context settings, certificate/hostname failures,
  sanitized errors and recipient refusal. No sockets or provider calls.
- The existing SMTP test fake accepts and verifies the SSL context.
- Full PostgreSQL/API/browser suites and live approved SMTP delivery have not
  been executed for this repair. Backend deployment/readiness, provider approval,
  existing contact-pepper migration and production release remain separate gates.

Updated: 2026-09-05 · Latest slice: **Arabic Calligraphy Source Registry + Text Integrity Engine +
Vector Composition Engine + Jewelry Manufacturing Gate** (ADR-0006, six increments on top of the
jewellery-realism slice, ADR-0005). The report below is the honest readiness picture for the
owner specification; earlier slice tables follow unchanged.

## Backend hosting slice — 2026-11-06 (Vercel Function replacing Replit)

| Item | Evidence | Status |
|---|---|---|
| Replit backend answers 404 on /health, /ready, /api/ai/status, CORS | Production Monitor run 42225428764 (3/7 probes) | Root cause on Replit not reachable from sessions |
| Backend runs as a Vercel Python Function (`backend/vercel.json`, `.python-version` 3.12, `app/platform.py`) | `tests/test_vercel_platform.py` 9/9; local VERCEL=1 run: `/health` ok with build_sha, `/ready` not_ready only on storage | Code ready, **not deployed** |
| Bundle size | production deps 303 MB + app 14 MB, under Vercel's 500 MB Python limit | Measured locally |
| Durable state on a read-only host | local storage fails readiness on Vercel; font registration and calibration pin refuse with 409 READ_ONLY_DEPLOYMENT | Tested |
| Request body cap | uploads capped at 4 MB on Vercel (platform limit 4.5 MB) | Tested |
| Migrations without a release phase | `.github/workflows/migrate-database.yml` (fails loudly if the secret is missing) | Not run: needs PRODUCTION_DATABASE_URL |
| Seven-name generation latency, inline | 46 to 49 s locally under contention; real Vercel timing not measured | maxDuration 300 s; smoke step allows 180 s |
| Cutover | `docs/DEPLOYMENT-VERCEL-BACKEND.md` | Needs owner approval (Supabase + Vercel resources, env vars) |

## UI and docs slice — 2026-10-24 (Style Browser on the design system, README)

Scope: frontend presentation and docs only. No backend, Arabic engine, manufacturing or approval logic changed.

| Change | Evidence (executed) | Caveat |
|---|---|---|
| `/styles` rebuilt on `components/ui` (AppHeader nav, labelled Field/Input/Select, Chip filters with `aria-pressed`, design tokens instead of `stone-*`/`brand-*`) | `npx tsc --noEmit` clean; `npm run build` green (11 routes); Playwright at 1440 and 390 px against local backend + PostgreSQL 16: 24 styles, 3 real font previews rendered, no horizontal overflow | `npm run lint` is not configured in this repo (Next prompts interactively); unchanged |
| Honest catalogue states: loading skeleton, error alert naming `GET /api/fonts/styles` with Retry, "no match" empty state with Clear filters, live "Showing N of M" count | Playwright with `/api/fonts/styles` forced to 503: error alert shown, Retry recovers to 24/24; search with no match shows the empty state; Clear filters restores 24/24 | before this change a failed fetch rendered an empty grid (looked like "no styles") |
| Per-card preview loading and failure message; previews cleared when the preview text or material changes (stale SVGs no longer shown for different inputs) | manual Playwright run | preview text is sent to the backend exactly as typed; no client-side text change |
| Material select shows localised labels (`STRINGS.materials`) instead of raw ids; category tags localised in Arabic | screenshot `docs/assets/screenshots/styles-*.png` | proof titles from the backend are still English in Arabic mode (unchanged) |
| Header wordmark: `dir="ltr"` on the link so it reads "BEYOND STYLE" inside the RTL page (it rendered as "STYLE BEYOND" before) | Playwright: computed direction `ltr` | — |
| README rewrite, banner `docs/assets/banner.svg`, real screenshots `docs/assets/screenshots/` (home, confirm, 10 proofs, styles; desktop + mobile) | screenshots captured from the local production build; proofs are real engine output for ميثه | screenshots are local, not from the Vercel deployment |

Test ids: every id used by `e2e/*.py` is preserved; new ids are `style-material`, `style-count`, `style-clear-filters`, `style-loading`, `style-error`, `style-retry`, `style-empty`. Targeted backend tests (`test_text_integrity.py`, `test_source_registry.py`, `test_font_capability.py`): 44 passed on PostgreSQL 16. The full backend suite and the Python browser E2E were not re-run in this slice (no backend change).

## Readiness report — 2026-09-05 (spec "BEYOND STYLE ARABIC JEWELRY DESIGNER")

Rule applied: a percentage is claimed only from executed evidence (tests, browser E2E, CI). 100 %
is never claimed for an area whose acceptance E2E has not passed.

| Area (spec section) | Readiness | Evidence (executed) | Not done / caveat |
|---|---|---|---|
| Text integrity (ميثه never becomes ميثة; hidden chars; NFC only) | **95 %** | `test_text_integrity.py` 7/7; acceptance E2E: TEXT INTEGRITY PASS, confirm/approve displays byte-exact; `certify()` on version + exports | sacred-text special mode not built (blocks are generic, not a scripture register) |
| Calligraphy source registry (never a fake locked style) | **85 %** | 37 rights-cleared OFL families vendored; `test_source_registry.py`, `test_font_onboarding.py` 5/5, `test_font_upload.py` 3/3; style catalogue with honest statuses; upload API + `/admin/fonts` UI; `/styles` browser (favourites/recent persisted) | Thuluth/Diwani are INFLUENCED_ONLY until a licensed source is uploaded (by design, not imitated); glyph-variant library per calligraphic style is partial (OT sets + dot/swash variants only) |
| Shaping (HarfBuzz, contextual forms, marks) | **95 %** | existing Arabic regression suite; identity proof per cluster; multi-name proof through per-name offsets | Nastaliq true source absent (influenced) |
| Vector Composition Engine (6–12 variants from the same glyph vectors) | **85 %** | `test_composition_engine.py` 4/4 (engineering case 23/24 valid, 10 diverse); E2E: 10 different compositions for the seven names (family tree / arch / circular / horizontal flow / oval / interwoven) | ornament/component library is small (bridges, rings, frames, swashes); no calligraphic ligature re-composition |
| Materials + weight from actual area | **90 %** | 11 materials; `weight_report` tests; E2E shows weight from area×thickness×density | 18K 60×40 mm ≈10 g reached only for oval/arch layouts at 1.0 mm (documented in ADR-0006/test) |
| Manufacturability QA ("JEWELRY QA: PASS/FAIL", real attachments) | **90 %** | `test_manufacturing_gate.py` (QA plain language, attachment facts); E2E: JEWELRY QA PASS | workshop rule values remain INDUSTRY_TYPICAL_UNCALIBRATED (calibration kit exists) |
| Vector editor (transforms, booleans, fail-safe, versioned) | **75 %** | `test_vector_edit.py` 8/8 (engine + DB/API); E2E: Pro-mode translate → version 2 → locked | node/anchor editing and pen tool NOT built (listed as unavailable in the UI, never fake); scale is uniform only |
| Real repair (bridges / rings / gaps / thicken) | **85 %** | validator-fix → vector op → dry-run → offered only when errors drop; bridge, ring and narrow-gap tests in `test_vector_edit.py` | gap widening is refused (honestly) when the hole sits inside the letters |
| Workshop profiles pinned from real cuts | **40 %** | kit + admin apply path tested (`test_calibration_admin.py`), provenance + refusal while unresolved | **no real coupon results yet** — all profiles INDUSTRY_TYPICAL_UNCALIBRATED; needs one cut+engraved plate per product×material from the workshop |
| OpenAPI published + canonical layout | **90 %** | `scripts/export_openapi.py --check` in CI; `docs/api/openapi.json` | production `/openapi.json` unreachable from here (deployment down) |
| Customer identity + secure retrieval | **75 %** | `test_customer_identity.py` 3/3, `e2e/customer_identity_e2e.py`; login by contact + code, claim, list, resume with token rotation | no SMS/e-mail provider wired (codes not delivered outside dev echo); no account deletion/export UI |
| Calligraphy sources (Thuluth/Diwani/Ruqaa/Kufi/Nastaliq) | **85 %** | `test_source_registry.py`, `test_font_capability.py`, sweep 1.00 for the new fonts, evidence sheets | Diwani has no rights-cleared source (upload held out); Thuluth heavy strokes rely on the realism normaliser |
| Approval states + immutable lock | **90 %** | existing lock suite; E2E: approval hash of v2, later edits invalidate; **secure customer link**: single-use, 72 h, bound to the geometry hash, retype-to-confirm, recorded as SECURE_LINK (`test_approval_link.py` 2/2, `e2e/approval_link_e2e.py`) | no OTP/identity check on the link holder; internal approvals remain possible and are labelled INTERNAL_UI |
| Exports SVG / DXF / PDF / PNG + manifest | **95 %** | `test_pdf_export_is_true_scale_vector_and_reimports`, `test_png_preview_raster_export_passes_raster_fidelity`; E2E: three vector exports, `X-Export-Fidelity: PASS` | PNG is a preview raster (508 dpi, scale/hash chunks, coverage-area fidelity ≤1.5 %) recorded as kind=preview — it never counts toward WORKSHOP READY |
| Export fidelity gate (re-import → compare → WORKSHOP READY) | **95 %** | fidelity stored per export; readiness ladder from facts; E2E: WORKSHOP READY | the PDF re-import found by the E2E (multi-op lines) fixed in `44001e0` |
| Style browser / 10-step wizard / Pro mode / premium UX | **70 %** | `/styles`, Golden Path steps, Pro panel, actual-size preview mode, mobile action bar; build green; E2E screenshots 360/390/768/1280 | wizard is 7 steps (start → confirm → generate → proofs → selected → approve → approved), not the spec's 10; no on-body preview modes |
| Mobile-first (360 px) | **85 %** | E2E: no horizontal overflow at 360/390/768/1280 on start + styles; mobile flow passes at 390 | full flow at 360 not run as a separate viewport (only layout checks) |
| Reference import (IP reminder, "same style, change text") | **80 %** | existing reference flow E2E; copyright notice | unchanged this slice |
| AI as art director only | **100 % of what exists** | deterministic engines own text/geometry; AI tools blocked from writes | external providers unverified here (no credentials) |
| Performance | **75 %** | seven-name generation 14.6 s on 4 cores (52 s inline) after `8c4bf41` (proxy placement search, erosion reuse, fork pool over recipes; byte-identical candidates); single names 2–8 s | 2-core hosts (CI, small Replit) still see ~30 s; no progress stream to the customer yet |
| Security | **80 %** | secret scan in CI, private font storage never served by URL, admin token on upload, session-scoped ownership | private font licence text stored but no encryption-at-rest claim |
| Tests / CI | **see below** | full local suite result recorded below; CI runs 33971823356 / 33972231291 / 33972484731 / 33972620082 | — |
| **Mandatory acceptance E2E (seven names)** | **PASSED 2026-09-05** | `e2e/acceptance_seven_names_e2e.py`, evidence `docs/evidence/acceptance-seven-*` | run on localhost, not on the production deployment (Production Monitor red — deployment unreachable) |

### Issues by severity
- **Critical (blocks production use)**: none open in code. The production deployment itself is unreachable (Production Monitor workflow red on every push) — an operations task, not a code defect.
- **High**: (1) seven-name generation 15–30 s depending on cores, with no progress stream to the customer; (2) the secure approval link has no OTP/identity check on the holder (anyone with the link can approve); (3) workshop rule values uncalibrated for Beyond Style's actual processes.
- **Medium**: (1) Thuluth/Diwani/Nastaliq need licensed sources (upload path ready); (2) no node/pen editing; (3) wizard is 7 steps and preview modes are flat/actual-size only; (4) gap widening repair only where the cut stays outside the letters.
- **Low**: (1) PNG preview raster has no on-body/scene composition; (2) proof cards are SVG previews, photoreal remains optional/external; (3) `experimental.proxyTimeout` only matters for the local/CI rewrite.

### Local full-suite evidence
`cd backend && python3 -m pytest -q` on HEAD `8c4bf41` (PostgreSQL 16, 4 cores): **511 passed, 0 failed, exit 0** in ~35 min (log `full_s5.log`, 2026-09-05 15:05–15:41 UTC). Re-run on `9fd2379` (approval link + PNG export): 515 collected, 513 passed; the 2 failures were the tests that encoded "png is never an export" — updated in `3c513de` to the real contract (AI images never exported; PNG = lock-gated raster of the master vector, kind=preview) and passing, i.e. effective **515/515** on the committed tree. **2026-09-10, HEAD `1367218`** (fonts, script priority, shared limiter/storage, customer identity, OpenAPI gate, calibration API): **526 passed, 0 failed, exit 0** (`full_s8.log`). An earlier run on the pre-fix tree timed out at 50 min because the seven-name generation was 75 s per call under CPU contention; that is what the perf work in `8c4bf41` addressed. CI: runs 53–56 failed only on the three tests fixed in `8c4bf41` (phrase routing ×2, vector-edit text protection); run 57 (`8c4bf41`) passed the backend suite but failed the evidence step (seven-name family count, fixed in `5686ce3`); **runs 59 (33976307374), 60 (33976362966), 61 (33977253484, secure approval link) and 62 (33977527995, proof fix) are green on all four jobs** — backend suite, evidence report, frontend build, browser E2E incl. `approval_link_e2e.py`. Run 63 (`9fd2379`, PNG export) failed on the two tests that encoded "png is never an export"; they now assert the real contract (AI images are never exports; the PNG is a lock-gated raster of the master vector, kind=preview) — **runs 64 (33980721633, `3c513de`) and 65 (33980737422, `48c6e9d`) are green on all four jobs**, which made run 65 the reference CI run for the 2026-09-05 state. **2026-09-10: runs 67–70 (34426458839, 34427319432, 34428047159, 34428059280 on HEAD `1367218`) are green on all four jobs; run 70 is the reference run for this report.** **Owner-sample / specification slices (2026-09-10 pm): local captured full suite on `df3eb8c` — 544 passed, 0 failed, pytest exit 0; CI run 73 (`7b73f13`) and 74 (`b64cd74`) green on all four jobs; runs 75–76 failed only on `test_golden_case_pattern_is_flagged_where_relevant` (cufflinks now have a golden case), fixed in `df3eb8c`; run 78 (34476650825, `df3eb8c`) green on all four jobs — reference run for these slices.**

## Slice 5 evidence (decorative engine / rules / multi-line / CI)

| Feature | Status | Test | Evidence | Gap |
|---|---|---|---|---|
| Glyph Variant Library | WORKING | `test_variant_registry_loads_and_validates`, `test_dot_styles_change_geometry_not_identity`, `test_swash_adds_ornament_only` | data-driven registry (OT feature sets, 4 dot styles, 3 swashes); geometry changes, identity proof intact | OT sets rarely alter common name letters in these fonts (probed honestly); per-glyph tail editing needs deeper glyph machinery |
| Kashida elongation | WORKING | `test_kashida_preserves_identity_and_elongates` | +30% width on joining names; tatweel is shaping-input only, cluster indices remapped to source; نورة correctly unchanged | — |
| Aesthetic bridges | WORKING | `test_vertical_bridge_prefers_dot_over_chord`, `test_radial_bridge_in_medallion_no_chord`, `test_bridges_deterministic` | vertical-slab dot joins, radial medallion spokes, round caps + closing fillet; deterministic | bridge width taper is uniform (no artistic taper yet) |
| Workshop profiles | WORKING | `test_profiles_versioned_and_complete`, `test_earring_profile_blocks_pendant_sized_design`, `test_slenderness_gate` | wp-1.0.0: 6 product×material profiles; earring envelope blocks oversized designs; slenderness gate | values are INDUSTRY_TYPICAL_UNCALIBRATED — Beyond Style workshop calibration required before production claim |
| Multi-line long text | WORKING | `test_long_text_yields_10_valid_stacked_options` (7-name chain + phrase) | balanced lossless line breaking, per-line shaping+identity merge, stacked bodies, deterministic width-fit; 10 valid options each | circular/arc text path not yet; last-line readability at 4 lines is tight |
| Copilot variant controls | WORKING | `copilot_e2e.py` + EDITABLE fields | dot/swash/kashida/lines/variant-set editable → new immutable versions | — |
| CI pipeline | ADDED | `.github/workflows/ci.yml` | postgres service, migration cycle, full pytest, evidence artifact upload, frontend build | not yet observed green on GitHub (push required); browser E2E not in CI |
| Acceptance evidence (5 cases) | WORKING | `e2e/generate_evidence_reports.py` (exit-code gated) | all 5 PASS: 10 options, ≥4 composition families (7-name: 5), ≥2 stylistic families, IoU < 0.86, all manufacturing+identity pass; PNG sheets in docs/evidence | — |

## Slice 4 evidence (quality gate / proofs / copilot)

| Feature | Status | Test | Evidence | Gap |
|---|---|---|---|---|
| High-fidelity relief proofs | WORKING | `test_relief_proofs_show_text_layer` | plate compositions render base + differentiated text layer; production SVG/DXF unchanged single silhouette (`test_production_svg_unchanged_single_silhouette`) | proof styling is 2-tone flat, no material shading yet |
| Proof ↔ canonical fidelity | WORKING | `test_openwork_proof_matches_canonical_geometry`, `test_counters_and_holes_visible_in_proofs` | proof path bbox == geometry mm bounds ±0.02; subpath count == exterior+holes; evenodd | — |
| Perceptual dedup | WORKING | `test_no_near_duplicates_in_top10` (5 names) | occupancy-grid IoU gate 0.86; measured max pairwise IoU 0.78–0.85 per name (diversity-report.json) | grid comparison only; no learned perceptual model (by design) |
| Structural diversity | WORKING | `test_structural_diversity_spread` | per name: ≥4 compositions, ≥2 fonts, ≥5 DNA families in top 10 | vertical/circular text layouts limited to frame/plate forms |
| Curated 32-archetype library | WORKING | `test_curated_library_dna_complete` | 32 recipes ×(family, purpose, products, text-length fit, mfg constraints, rights=BEYOND_STYLE_ORIGINAL_PARAMETRIC); distinct purpose each | 32/150; pgvector retrieval not yet needed at this scale |
| Long-text adaptation | WORKING | `test_every_golden_name_yields_valid_top10[ما شاء الله]` | deterministic stroke+size boost for >8 letters keeps phrase manufacturable | single-line only; multi-line phrase composition later |
| Quality evaluation layer | WORKING | `test_top10_all_pass_manufacturing_and_identity` | 7-dimension report per candidate; heuristic dims labelled HEURISTIC / NOT ML-VALIDATED; persisted on candidates | visual dims remain geometric proxies |
| Golden visual regression | WORKING | `test_golden_visual_regression` | 5-name fixture (own parametric outputs): top-10 ids + combined geometry sha256; regenerator `e2e/generate_golden.py` | fixture grows with future golden dataset |
| Designer Copilot (minimal) | WORKING | `e2e/copilot_e2e.py` | sliders (stroke/spacing/width/height/size) + composition/loops selects; Apply → NEW version; undo/redo navigates immutable versions; edited v2 approved+locked; invalid edits flagged & blocked from approval | per-glyph move/tail/swash editing not yet (needs glyph-variant machinery) |

## Slice 3 evidence (intake / security / customer UI)

| Feature | Status | Test | Evidence | Gap |
|---|---|---|---|---|
| Private reference intake | WORKING | `test_valid_image_intake_persists_privately` | PRIVATE status, owner-token-only content access, no public URL, honest PENDING_SCAN | no real malware scanner wired (adapter ready) |
| Upload security | WORKING | `test_invalid_mime_rejected`, `test_oversized_upload_rejected`, `test_exif_metadata_stripped` | fake-JPEG/SVG/PDF rejected by magic bytes; size cap 413/422; EXIF Make tag stripped from stored file | SVG uploads deliberately not accepted yet |
| OCR/vision never source truth | WORKING | `test_ocr_text_never_becomes_source_text` | brief confirmed_text stays null until explicit /confirm; generation 409 before confirmation; analysis.detected_text always null | — |
| Deterministic classification | WORKING | `test_reference_classification` | Arabic+English cues → 7 request types incl. نفس الشكل بس غير الكتابة → SAME_STRUCTURE_NEW_TEXT | rule-based only; AI adapter feature-flagged off |
| IP/copy risk flagging | WORKING | `test_branded_reference_flagged_copy_risk` | brand cues → POTENTIAL_COPY_RISK + inspired-alternative notice (no exact-copy promise) | similarity checker vs design library not built |
| Reference → generation hints | WORKING | `test_reference_influences_generation_hints` | vertical reference → plate/frame compositions boosted; transparent score bonus in breakdown | proportions/attachment-point extraction is minimal |
| Anonymous session isolation | WORKING | `test_session_isolation`, `test_version_endpoints_are_session_scoped` | wrong/absent token → 404 on requests AND versions; no existence leak | tokens are per-browser-session; account claim later |
| Rate limiting | WORKING | `test_upload_rate_limit`, `test_generation_rate_limit` | sliding window → 429 | in-process only; Redis for multi-instance later |
| Privacy delete | WORKING | `test_privacy_delete_purges_files` | files removed from storage + rows soft-deleted DELETED | — |
| Repair UX foundation | WORKING | `test_repair_creates_new_version_never_mutates` | repair = NEW version; parent untouched; before/after SVG endpoints | single deterministic fix (thicken); more repair types later |
| Mobile E2E (real stack) | WORKING | `e2e/golden_path_e2e.py` text-flow | ميثة → confirm → 10 proofs → select → approve → locked v1 + hash (390×844 viewport) | download click itself asserted via API-level export tests |
| Reference E2E (real stack) | WORKING | `e2e/golden_path_e2e.py` reference-flow | upload + "نفس الشكل بس غير الكتابة إلى نورة" → confirm نورة → proofs → approve/lock | — |
| Desktop E2E + English | WORKING | `e2e/golden_path_e2e.py` desktop-text-flow | Amal full flow at 1280×800 | — |
| True RTL / bilingual | WORKING | E2E dir assertions + screenshots | documentElement.dir rtl (ar) / ltr (en) toggle | — |
| No fake features | WORKING | UI review | MAKE IT FOR ME rendered disabled "coming soon"; no checkout | — |

## Slice 2 evidence (persistence / approval / lock / export)

| Feature | Status | Test | Evidence | Gap |
|---|---|---|---|---|
| Alembic migrations | WORKING | `test_migration_cycle` | upgrade head → downgrade base → upgrade head on PostgreSQL 16 | single revision so far |
| Request/candidate persistence | WORKING | `test_request_and_candidates_persist` | ≥30 candidates stored w/ score breakdown, ranking config version, diversity ranks | — |
| Idempotent regeneration | WORKING | `test_candidate_regeneration_is_idempotent` | deterministic candidate keys + unique constraint → no duplicates | — |
| Sequential immutable versions | WORKING | `test_version_numbers_sequential_and_unique` | row-locked allocation; duplicate version_number rejected by DB | — |
| DB-level immutability | WORKING | `test_historical_versions_cannot_be_overwritten`, `test_versions_cannot_be_deleted`, `test_approved_version_is_immutable` | raw-SQL UPDATE/DELETE of version content, status rollback, and approval-hash change all refused by PostgreSQL triggers | — |
| Source text immutable across edits | WORKING | `test_source_text_unchanged_across_geometry_edits`, `test_edit_cannot_touch_source_text_fields` | geometry hash changes, text + sha256 byte-identical; text field not editable | — |
| Customer approval binding | WORKING | `test_approve_exact_version_succeeds_and_locks`, `test_approval_with_wrong_text_or_hash_fails` | NFC-exact text + dual hash verification server-side; approval_hash sha256(version_id\|text_sha\|geom_sha\|ts) | approval identity is a free-text reference (no auth yet) |
| Race-safe lock, no duplicate approvals | WORKING | `test_duplicate_approval_rejected`, `test_racing_approvals_only_one_wins` | 4 concurrent threads → exactly 1 success (conditional UPDATE + unique constraint) | — |
| Edit-after-lock → new UNAPPROVED version | WORKING | `test_edit_after_lock_creates_new_unapproved_version` | historical lock intact; new version blocked from export | — |
| Text change forces approval invalidation | WORKING | `test_text_change_invalidates_approvals` | approval → INVALIDATED + APPROVAL_INVALIDATED event | — |
| Export authorization | WORKING | `test_unapproved_version_export_blocked`, `test_locked_version_exports_svg_dxf_with_records`, `test_export_hash_verification_guard` | 423 unless APPROVED_LOCKED + active approval + hash re-verify at export; tampered geometry refused | — |
| Export records + idempotency | WORKING | `test_export_idempotency_key` | content sha256, mm dims, rules version recorded; duplicate key → replay, cross-format reuse → conflict | — |
| Audit events | WORKING | `test_audit_events_record_lifecycle`, API E2E step 13 | full lifecycle REQUEST_CREATED…PRODUCTION_EXPORT_CREATED; UPDATE/DELETE refused by trigger | — |
| Spec ranking weights | WORKING | `test_request_and_candidates_persist`, E2E step 5 | 30/25/20/10/10/5 persisted per candidate; heuristic dims labelled HEURISTIC / NOT ML-VALIDATED | visual/wearability/originality/customer-fit remain geometric heuristics |
| Font provenance in DB | WORKING | `test_font_references_sync` | font_id + binary sha256 + license recorded, idempotent | — |

## Prior slice evidence (deterministic core)

| Feature | Status | Test | Evidence | Gap |
|---|---|---|---|---|
| Unicode/NFC + BiDi + HarfBuzz shaping | WORKING | `tests/test_arabic_engine.py` | RTL direction, contextual positional forms, mixed AR/EN runs all asserted | Harakat-specific fixtures not yet in golden set |
| Exact source text preservation | WORKING | `test_arabic_engine.py`, `test_api_golden_path.py` | Identity map covers every codepoint; wrong confirm text → 422; Hamza/Taa Marbuta/Alif Maqsura traced unchanged | — |
| Missing-glyph blocking | WORKING | `test_missing_glyph_fails_verification` | .notdef ⇒ identity unverified ⇒ export blocked | — |
| Font registry + rights gate | WORKING | `test_font_rights_block`, `test_font_registry_endpoint` | 3 OFL fonts seeded w/ licenses vendored; non-commercial statuses block export | Only 3 fonts; no upload/sandbox pipeline |
| Glyph outlines → mm vector geometry | WORKING | `test_generation.py`, smoke evidence | Composite glyphs decomposed; deterministic flattening; real mm sizes | Variable-font named instances unused (defaults only) |
| Parametric candidates ≥30 | WORKING | `test_generation_counts_and_top10` | 40 internal candidates from 10 seed recipes × axes | 10 recipes vs eventual 150+ archetypes; no pgvector retrieval |
| Diverse top 10 | WORKING | `test_top10_geometric_diversity` | min pairwise normalized distance > 0.05; ≥2 fonts, ≥3 compositions in top 10; all 10 golden names fill 10 valid options | — (spec weights live since slice 2) |
| Manufacturing validation | WORKING | `tests/test_validator.py` (13 cases) | Thin stroke, weak bridge, small gap, floating island, disconnect, open path, unsafe loop, oversize all detected on synthetic geometry; invalid candidates blocked with reasons + proposed fixes | Rules are TEST_DEFAULTS, not real Beyond Style workshop profile; no stone/balance/center-of-gravity checks |
| Deterministic generation | WORKING | `test_generation_is_deterministic`, `test_shaping_is_deterministic` | identical ids + WKT across runs | — |
| SVG export (mm, vector-only) | WORKING | `tests/test_exports.py` | mm units, evenodd path, JSON metadata w/ source hash, no raster; dimensions match features | — |
| DXF export (machine-tested) | WORKING | `test_dxf_machine_validity_mm_units` | ezdxf read-back: $INSUNITS=4, closed LWPOLYLINEs, extents match mm dims, custom-var traceability; blocked (423) for failed validation/unconfirmed text | PDF proof export not built |
| API golden path | WORKING | `tests/test_api_golden_path.py` | create→confirm→generate→select→approve→export E2E on PostgreSQL incl. refusal paths | no auth, no rate limits |
| Docker reproducibility | PARTIAL | — | Pinned requirements.txt + Dockerfile (manylinux wheels bundle HarfBuzz/GEOS) | Image not built/run in CI yet |
| Approval + immutable version lock | WORKING | see Slice 2 table | — | — |
| Designer edit versioning (persistence) | WORKING | see Slice 2 table; `docs/STATUS.md` UI redesign evidence (2026-10-17), `scripts/copilot_e2e.py` | Composition-level Copilot UI shipped; per-glyph/node/pen editing remains NOT_IMPLEMENTED | UI evidence is local/CI history, not a new production verification |
| Reference/WhatsApp intake | WORKING | see Slice 3 table | — | WhatsApp channel integration itself is P1 (uploads are the intake path) |
| Frontend (mobile+desktop) | WORKING | see Slice 3 table | browser E2E on mobile + desktop viewports | visual polish; plate-relief proofs render as silhouette (text not visually distinct) |


## Golden Production Memory (Production Learning slice)
| Capability | Status | Evidence | Honest limitation |
|---|---|---|---|
| Real manufactured + customer-approved cases as top-tier memory | WORKING | `tests/test_golden_production_memory.py` (12 tests); 2 real cases seeded idempotently | Only 2 cases; both pre-platform, so neither links to a `DesignVersion` |
| Retrieval by product family / keywords | WORKING | retrieval tests rank the correct real case first for Arabic-letter-earring and layered-name-necklace requests | Deterministic `dna-onehot-1` encoder + bounded keyword bonus, not a learned ranker; pgvector still absent |
| Learning-priority weighting | WORKING | `test_manufactured_approved_memory_outranks_lower_evidence_tiers` | Weights are fixed constants, not fitted from outcomes |
| No geometry cloning | WORKING | `test_retrieval_never_returns_original_geometry`; `golden_case_generation_hints` asserts against every geometry/lineage key | — |
| Source-text truth gate | WORKING | `test_confirmed_names_are_stored_exactly_and_never_inferred`, `test_ocr_can_never_supply_source_text` | Case 1 stays at the pending tier until an order record supplies its Arabic letters |
| Privacy: WhatsApp conversations not persisted | WORKING | `test_personal_conversation_evidence_is_never_stored_or_exported` | Screenshots are hash-registered only; retaining them needs explicit consent |
| Stage comparison (concept vs proof/outline vs product) | PARTIAL | stored per-dimension assessments + aggregate; labelled non-computed | Human visual review, NOT measured from vector geometry — impossible until a case has a `DesignVersion` |
| Real selection lifecycle (who chose what, when) | WORKING | `design_process` + `variant_selection` per case; 3 lifecycle tests | Case 2's selected writing style is inferred from the finished piece, flagged as such |
| Admin view | WORKING | real-uvicorn 403/200 smoke; `/admin/golden-cases` route in the Next.js build | Evidence binaries not uploaded, so the view lists descriptors, not images |

### Owner sample ingestion (2026-09-10 — 112 images in seven batches)
| Capability | Status | Evidence | Honest limitation |
|---|---|---|---|
| 36 owner cases (BS-GPC-0003…0040) as structured construction lessons | WORKING | `test_golden_production_memory.py` (17 tests, 38 cases seed idempotently); `docs/reference/owner-samples/README.md` index | No text read off photos: every owner case is `customer_source_text=None`, pending tier; lessons are human-curated, not measured |
| New evidence tiers `MANUFACTURED_OWNER_SAMPLE` (0.9) / `MARKETING_RENDER_UNMANUFACTURED` (0.3) | WORKING | `test_owner_sample_tiers_rank_between_customer_approved_and_ai`; `EVIDENCE_PRIORITY` extended | Weights are fixed constants |
| Privacy: children / faces / on-body / customer name+date photos hash-only | WORKING | `test_third_party_and_personal_evidence_is_hash_only` (60 `EXCLUDED_*` items, none exported) | Owner-owned binaries still `PENDING_OBJECT_STORE_UPLOAD` (only downscaled docs copies exist); the retail-display survey (stock name necklaces, engraved bars, cord bracelets photographed in a shop) is UNKNOWN_RIGHTS — lessons only |
| Rights: third-party / unknown-origin market photos never influence generation or export | WORKING | `test_third_party_references_never_reach_training_export`, `test_third_party_market_references_never_influence_generation` | Advisory retrieval for the designer only |
| Generation influence for bracelet / ring / cufflink / keychain / brooch / hanger | WORKING | `golden_case_influence` product-family map, token-boundary matching (`RING` ≠ `EARRING`), ordered by evidence priority; `test_owner_samples_inform_their_own_product_families_only` | Lessons are surfaced to the copilot/curation layer; recipes for keychain/brooch/hanger geometry are not built |
| Jewellery specification knowledge → copilot expert brief | WORKING (online research SKIPPED_NETWORK_BLOCKED) | `app/data/jewellery_specifications.json` (11 evidence-labelled sections), `services/specifications.py`, `retrieve_design_memory(product=…)` → `expert_brief`, `GET /api/products/specifications`; `tests/test_specifications.py` (6); `docs/evidence/specification_sources.json` (0 reachable / 11 blocked) | Trade values are unverified online (egress blocked); verifier + human confirmation needed before quoting a value as a standard; UAE hallmark rule flagged for confirmation |
| Product catalogue (75 items, AED starting prices) + size guide API | WORKING | `GET /api/products/catalogue[/{code}]`, `GET /api/products/size-guide[/bracelet]`; `tests/test_products_api.py` (5 tests); OpenAPI 94 paths | Prices are OWNER_CATALOGUE_STATED, transcribed from catalogue screenshots (24/33 rings, 6/11 brooches, 45/57 necklaces seen) — never computed; chain weights are owner-stated, not weighed here |

## UI redesign evidence (2026-10-17)
- Design system + redesigned Golden Path (React/Next 15, Tailwind tokens, Cairo/Amiri self-hosted, CSP `font-src 'self'` unchanged). `npx tsc --noEmit` 0 errors · `npm run build` 11 routes green.
- Browser E2E on the rebuilt UI (local PostgreSQL 16, backend :8000, frontend :3000): golden_path (text / reference / desktop flows), copilot (edited v2 locked), approval_link (SECURE_LINK), customer_identity, acceptance_seven_names (7-name text byte-for-byte, weight 5.85 g, readiness "جاهز للورشة") — 5/5 PASSED; evidence PNGs/JSON in `docs/evidence/` refreshed and `docs/evidence/ui-redesign-2026-10-17/`.
- Staff dashboard `/admin` on real endpoints only (38 seeded golden cases rendered from `/api/admin/golden-cases`); slow review endpoints on demand.
- PWA manifest + icons (installable on Android/iOS/Windows); store builds not claimed.
- Figma: tokens + components + Start screen in file `gwB1wrv6mY5TP1PFPqKwPv`; brand images generated there with provenance.
- CI run 90 (`176a8c2`) green on all four jobs; Vercel production READY for the same commit.
- Project skills: `.claude/skills/ui-ux-promax`, `.claude/skills/dashboards` (no catalogue skill by those names exists).

## Known honest limitations
- Deterministic dot/text bridges take the shortest path and can look crude (e.g. a diagonal chord inside a medallion ring) — aesthetic bridge routing is a future refinement; geometry is manufacturable.
- Copilot edits are composition-level parameters; per-glyph move/tail/swash requires the glyph-variant library (later slice).
- Workshop rule values are development defaults, clearly labelled `TEST_DEFAULTS`.
- Ranking uses spec weights, but 4 of 6 dimensions are geometric heuristics labelled HEURISTIC / NOT ML-VALIDATED.
- ~30–45% of internal candidates fail validation by design (thin script joins at small sizes) — blocked, not repaired; deterministic bridging/counter-fill happen at construction time and are tested.
- Approval identity is a free-text reference; authentication/session binding is a later slice.

## Blockers
P0 is frozen/stable at the repository's recorded evidence baseline (see
`docs/STATUS.md`, "P0 STATUS: FROZEN/STABLE"). The former Copilot UI
NOT_STARTED note above was stale. This reconciliation does not certify the
current deployment: production workflow acceptance still needs an available
backend and an explicitly approved write smoke. Workshop calibration needs
owner measurements; external model acceptance needs configured providers.



## Production smoke safety gate — 2026-10-23

The existing push/scheduled Production Monitor invoked a real generation POST during run39976241649 at commit31717c1. The request returned404 from the suspended backend; no successful generation was observed. This was production HTTP activity, not an isolated test. The monitor remains enabled, but `scripts/production-smoke.py` now defaults to GET/OPTIONS only and labels skipped mutating checks explicitly. A green read-only probe is not workflow acceptance.

Manual write testing requires named owner approval for the exact backend and synthetic write/provider scope (including any cost), then the manual Deployment Smoke Test input `allow_writes=true` plus `approved_backend_url` matching the target. CLI equivalents are `SMOKE_ALLOW_WRITES=1` and `SMOKE_APPROVED_BACKEND_URL` equal to `BACKEND_URL`. Those flags are an execution gate, not permission by themselves. No write opt-in was used in this repair. Do not run against customer accounts or incur provider charges without separate approval.

Four no-network standard-library safety regressions passed: default read-only methods, direct transport write denial, mismatched target rejection before requests, and matching-target path using a synthetic404 stub. Command: `python -m unittest discover -s backend/tests -p test_production_smoke_safety.py -v`. The test file is also included in the existing backend pytest collection. SMTP regressions remain five passed; full hosted/backend CI acceptance is reported separately.
