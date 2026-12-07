# Typography Audit — Final Specification (v3)

**Project:** Multi Artist Platform · **Status:** ready for approval (documentation only)  
**Map artifacts:** [`typography-audit-harmonization-map.md`](./typography-audit-harmonization-map.md) · [`typography-audit-harmonization-map.json`](./typography-audit-harmonization-map.json)  
**Prior versions:** v2 (dashboard alias proposal withdrawn); v3 closes disputes and extends the map.

---

## 1. VISUAL vs TOKEN-ONLY — threshold

### Rule

- Compute **current px** and **target px** at `html { font-size: 18px }` (rem × 18, fixed px literals, `--dashboard-*` resolved to 14 / 18 where applicable).
- **Δpx = target − current** (recorded to 0.001px in JSON; table shows 3 decimals).
- If `|Δpx| < 0.05` → classify as **TOKEN-ONLY** (semantic token / variable swap, or role rename at identical size).
- If `|Δpx| ≥ 0.05` → **VISUAL** (harmonization changes computed font size).
- **KEEP** — already matches target role/size; **EXCEPTION** — heading-glyph pattern; **INFRA_HOLD** / **EXCLUDED** — not migrated.

### What 0.05px is (and is not)

**0.05px is an audit bookkeeping threshold**, not a claim that the UI cannot change:

- Browsers lay out text in whole or subpixel units; hinting, weight, and family still change perceived size when Δ=0.
- **TOKEN-ONLY rows must still list exact current and target px** (e.g. 18.000 → 18.000). Reviewers should treat them as **non-resizing** migrations, not “invisible by definition.”
- Conversely, tiny VISUAL deltas (e.g. +0.151px for 14→14.151) are real harmonization steps, not token hygiene.

### All public TOKEN-ONLY rows (11) — exact sizes

| File:L                                           | Current | Target | Current value → target token                       |
| ------------------------------------------------ | ------: | -----: | -------------------------------------------------- |
| `AlbumCheckoutModal.style.scss:131`              |      18 |     18 | `1rem` → `--type-heading` (price line; weight 600) |
| `albumComments.scss:217`                         |      18 |     18 | `var(--ms-0)` → `--type-heading`                   |
| `collectionFullModal.scss:44`                    |      18 |     18 | `--dashboard-heading-font-size` → `--type-heading` |
| `listenerWelcomeModal.scss:30`                   |      18 |     18 | `var(--ms-0)` → `--type-heading`                   |
| `premiumSuccessModal.scss:39`                    |      18 |     18 | `var(--ms-0)` → `--type-heading`                   |
| `archiveAccessModal.scss:152`                    |      18 |     18 | `--dashboard-heading-font-size` → `--type-heading` |
| `archiveAccessModal.scss:511`                    |      18 |     18 | same                                               |
| `SubscriptionPlanChangeConfirmModal.scss:41`     |      18 |     18 | same                                               |
| `alertModal/style.scss:36`                       |      18 |     18 | same                                               |
| `confirmationModal/style.scss:44`                |      18 |     18 | same                                               |
| `VerifyEmailModal.style.scss:66` (**Auth pack**) |      18 |     18 | `--dashboard-heading-font-size` → `--type-heading` |

_Note: v2 incorrectly labeled Verify Email title as “display-md 29px”; computed size today is **18px** (`--dashboard-heading-font-size` on `:root`)._

---

## 2. Dashboard variables — policy (unchanged, reinforced)

### Forbidden

- Editing `--dashboard-font-size`, `--dashboard-heading-font-size`, or other dashboard definitions in `_typography.scss`.
- Global aliases that remap dashboard tokens for the whole app.
- Changing `_mixins.scss`, `_themes/_dark.scss`, `_modal.scss` for public harmonization.

### Required

- Replace dashboard variables **only in public consumer SCSS** (see registry below) with `--type-compact`, `--type-heading`, etc.

### Public dashboard typography consumers — **12 files** (exact paths)

| #   | Path                                                                              |
| --- | --------------------------------------------------------------------------------- |
| 1   | `src/entities/service/ui/AlbumCheckoutModal.style.scss`                           |
| 2   | `src/features/albumComments/ui/albumComments.scss`                                |
| 3   | `src/features/artistArchive/ui/collectionFullModal.scss`                          |
| 4   | `src/features/auth/ui/VerifyEmailModal.style.scss`                                |
| 5   | `src/features/copyrightReport/ui/copyrightReportModal.scss`                       |
| 6   | `src/pages/PaymentSuccess/PaymentSuccess.style.scss`                              |
| 7   | `src/pages/StemsPlayground/components/MyMixesModal.style.scss`                    |
| 8   | `src/shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |
| 9   | `src/shared/lib/archiveAccessModal/SubscriptionPlanChangeConfirmModal.style.scss` |
| 10  | `src/shared/ui/alertModal/style.scss`                                             |
| 11  | `src/shared/ui/confirmationModal/style.scss`                                      |
| 12  | `src/shared/ui/emptyState/style.scss`                                             |

_v2 prose listed “11” by merging the two archive modal paths into one bullet; the correct count after expanding paths is **12**._

### Infrastructure (4 files) — hold

| Path                                  |
| ------------------------------------- |
| `src/scss/abstracts/_typography.scss` |
| `src/scss/abstracts/_mixins.scss`     |
| `src/scss/components/_modal.scss`     |
| `src/scss/themes/_dark.scss`          |

### Excluded dashboard consumers (22 files) — no migration

`PaymentSettings`; all `pages/UserDashboard/**` SCSS listed in JSON `dashboard_consumers` with `"scope": "excluded"`; `EmailVerificationOnboarding.scss`; `shared/ui/dashboard/*`.

**Confirmation:** UserDashboard, MixerAdmin, PaymentSettings, and dashboard UI primitives remain on dashboard typography.

---

## 3. Semantic roles (final)

| Role            | Size       | Use                                          |
| --------------- | ---------- | -------------------------------------------- |
| **Display**     | φ adaptive | Articles, marketing, large Help titles       |
| **Heading**     | 18px       | Modal titles, section titles, checkout price |
| **Body**        | 18px       | Prose, forms, **primary buttons**            |
| **UI**          | 15.75px    | Chrome, secondary controls, thread meta      |
| **Compact**     | 14.151px   | Modal body, menus                            |
| **Meta**        | 13.5px     | Tertiary/legal/counters                      |
| **Micro**       | 11.125px   | Stems technical, badges, kickers             |
| **Touch input** | 16px       | Functional (iOS zoom), not a reading grade   |

### Micro → public token (harmonization execution)

There is **no** public token `--type-micro`. For map rows with role **Micro** and target **11.125px**, use the existing semantic token **`--type-chip`** (`font-size: var(--type-chip)`).

- **Computed size:** **11.125px** at `html { font-size: 18px }` — `--type-chip` resolves to `var(--ms-01)` on `:root` (`src/scss/abstracts/_public-tokens.scss`).
- **Do not** add `--type-micro`, **do not** rename `--type-chip`, and **do not** change the 11.125px target from v3.
- **Reference implementation:** `copyrightReportModal.scss:121` (`&__content-kicker`), Batch 4.

**Local patterns (not new global sizes):** heading-glyph (18px in circles) — **EXCEPTION** ×3.

---

## 4. Closed disputes (v3)

### Checkout — `&__owned-title`, `&__auth-gate-title` (19.125px → 18px)

- **Hero title:** 18px via `dashboard-modal-title` mixin (dashboard-heading).
- **Hero price:** 18px (`1rem`), weight 600 — **Heading** token, weight separates from title.
- **Gate/owned titles:** `1.0625rem` override (= **19.125px**) is a dashboard-only bump.
- **Decision:** **18px Heading** — remove `1.0625rem` override; align with alert/archive/confirmation public modals. **VISUAL Δ −1.125px.** No separate 19px token.

### Comments — additional sizes (added to map)

| File:L                   | Selector                                       | Now                 | Target | Role    | Δ      |
| ------------------------ | ---------------------------------------------- | ------------------- | ------ | ------- | ------ |
| `albumComments.scss:373` | `.album-comments__item-meta`                   | 16.56px (`0.92rem`) | 15.75  | UI      | −0.81  |
| `albumComments.scss:758` | `.album-comments__composer-reply-banner-label` | 14.76px             | 14.151 | Compact | −0.609 |
| `albumComments.scss:828` | `.album-comments__composer-count`              | 14.76px             | 13.5   | Meta    | −1.26  |
| `albumComments.scss:135` | `.album-comments__avatar--sm`                  | 12.6px              | 11.125 | Micro   | −1.475 |
| `albumComments.scss:430` | `.album-comments__artist-badge`                | 12.96px             | 11.125 | Micro   | −1.835 |

Composer input keeps **Body** via `font: inherit`; menu item row unchanged (14→Compact).

### emptyState — `.empty-state__action` (line 162)

- Declaration: `var(--dashboard-font-size, 0.9375rem)`.
- **Effective on public pages today:** **14px** (`--dashboard-font-size` on `:root`).
- Fallback `0.9375rem` = **16.875px** only if the variable were absent (documented, not current prod).
- Neighbors: titles use clamp / `ms-1`; actions are pill buttons.
- **Decision:** **`--type-ui` (15.75px)** — leave dashboard 14px leak; **VISUAL +1.75px** from effective 14. Also map line 131 search supporting copy 16.875→15.75 UI.

### Premium CTA (`&__cta`, line 166)

- Full-width **primary** control, weight 700, modal success flow.
- **Decision:** **KEEP Body 18px** (`var(--ms-0)` / `--type-body`). Not UI — same hierarchical tier as Auth “Sign in” submit. **Δ 0.**

### error-boundary — `.error-boundary__button`

- Primary recovery action on failure surface, 18px, prominent border.
- **Decision:** **KEEP Body 18px**. Not UI chrome. **Δ 0.**

### Copyright modal — content preview block

| File:L | Selector              | Now                    | Target | Role    | Decision                                      |
| ------ | --------------------- | ---------------------- | ------ | ------- | --------------------------------------------- |
| `:121` | `&__content-kicker`   | 12.375px (`0.6875rem`) | 11.125 | Micro   | **VISUAL** (fix: was conflated with subtitle) |
| `:128` | `&__content-title`    | 18.9px (`1.05rem`)     | 18     | Heading | **VISUAL −0.9**                               |
| `:136` | `&__content-subtitle` | 16.2px (`0.9rem`)      | 15.75  | UI      | **VISUAL −0.45**                              |
| `:150` | `&__content-link`     | 14.625px               | 14.151 | Compact | unchanged                                     |

---

## 5. Map completeness & statistics (v3)

### Row counts (Markdown ≡ JSON)

| Section               |    Rows |
| --------------------- | ------: |
| **A. Public UI**      |     127 |
| **B. Infrastructure** |      14 |
| **C. Excluded**       |      13 |
| **Total**             | **154** |

_v2 had 143 rows; v3 added **11** public rows (comments, checkout gate, copyright kicker/title, emptyState, Stems date, archive banner body split)._

### Public UI statistics only (section A)

| Kind           |   Count |
| -------------- | ------: |
| **VISUAL**     |  **66** |
| **TOKEN-ONLY** |  **11** |
| **KEEP**       |  **47** |
| **EXCEPTION**  |   **3** |
| **Total**      | **127** |

**Main public (excl. Auth pack):** 62 VISUAL · 10 TOKEN-ONLY · 41 KEEP · 3 EXCEPTION (116 rows)  
**Auth pack:** 4 VISUAL · 1 TOKEN-ONLY · 6 KEEP (11 rows)

Infrastructure and excluded rows are **outside** these counts.

### v3 changelog (see JSON `v3_changelog`)

- **Added:** 11 rows (`status: added_v3`)
- **Closed:** 5 dispute patches (`status: closed_v3`) + corrections to copyright / archive selectors

### Consistency check

- `typography-audit-harmonization-map.json` → `rows.length` = **154**
- Markdown data rows = **154** (sections A+B+C)
- Section totals: 127 + 14 + 13 = 154

---

## 6. Implementation order (after approval)

1. Public dashboard-var consumers → `--type-compact` / `--type-heading` (TOKEN-ONLY rows first, low risk).
2. VISUAL harmonization batches (modals → player/comments → emptyState/Stems).
3. Auth pack PR (includes Verify Email title TOKEN-ONLY).
4. No dashboard or infrastructure edits.

---

## 7. Approval recommendation

| Criterion                            | v3                            |
| ------------------------------------ | ----------------------------- |
| Dashboard isolated                   | Yes                           |
| Disputes closed                      | Yes (see §4)                  |
| Map complete for agreed public scope | Yes (154 rows; extended band) |
| MD/JSON aligned                      | Yes                           |
| Open product questions               | None blocking                 |

**Recommendation:** **Approve specification v3** and proceed to implementation planning. Remaining work is execution and QA screenshots, not new typographic decisions.

---

## Appendix — preserved principles

φ scale; minimal UI; Heading ≠ Body at 18px; Stems Micro labels; Auth separate PR; line-height/tracking unchanged unless a future defect audit says otherwise; **Dashboard out of scope**.
