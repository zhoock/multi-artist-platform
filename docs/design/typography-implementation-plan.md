# Typography Harmonization — Implementation Plan (v2)

**Basis:** Typography Audit Final Specification **v3** (approved)  
**Map (read-only):** [`typography-audit-harmonization-map.json`](./typography-audit-harmonization-map.json) · [`typography-audit-harmonization-map.md`](./typography-audit-harmonization-map.md) · [`typography-audit-final-spec.md`](./typography-audit-final-spec.md)

**Scope:** public UI section A — **127** rows (**66** VISUAL · **11** TOKEN-ONLY · **47** KEEP · **3** EXCEPTION).  
**This document:** planning only — **no migration, no git commits** in the harmonization workstream until batches are explicitly executed.

---

## 0. v2 reconciliation — statistic fix

### Problem in plan v1

VISUAL sums in the stages table were **4 + 13 + 16 + 8 + 4 + 6 + 9 + 4 = 64**, but v3 specifies **66 VISUAL**.

### Root cause (not “rounding”)

| Issue                                                         | Effect on sum        |
| ------------------------------------------------------------- | -------------------- |
| **Batch 8** counted **9** VISUAL, but the JSON map has **11** | **−2** (main gap)    |
| **Batch 3** counted **13** VISUAL, actual **12**              | **+1** (phantom row) |
| **Batch 4** counted **16** VISUAL, actual **17**              | **−1** (undercount)  |

Net: −2 +1 −1 = **−2** → 64 vs 66.

### Two missing VISUAL lines (batch 8)

These rows are in `typography-audit-harmonization-map.json` but were **omitted from the v1 VISUAL tally** for batch 8 (file list mentioned `image-carousel`, but only **9** VISUAL were summed; **`emptyState:131`** is a **v3-added** row and was never counted):

| File                                  | L       | Selector                                                  | Now→Target        | Why missed                                                |
| ------------------------------------- | ------- | --------------------------------------------------------- | ----------------- | --------------------------------------------------------- |
| `shared/ui/emptyState/style.scss`     | **131** | `.empty-state__text` (search-no-results-content modifier) | 16.875→15.75 UI   | Added in spec v3; absent from v1 batch-8 VISUAL count     |
| `shared/ui/image-carousel/style.scss` | **135** | `.image-carousel__counter`                                | 14→14.151 Compact | In file list prose but excluded from the **9** VISUAL sum |

### Phantom +1 in batch 3

v1 **“13 rows”** mixed **12 VISUAL** map lines with **`archiveAccessModal:194` (KEEP UI)** or double-counted a scheduled-banner selector group. **Batch 3 = 12 VISUAL only**; `:194` belongs to **Batch 10 QA** (KEEP).

### Batch 4 correction

v1 said **16** VISUAL; JSON has **17**, including **`AlbumCheckoutModal:158`** (19.125→18 Heading), added/closed in v3.

### Verified totals (match v3)

| Kind            |   Count | Batches                                                         |
| --------------- | ------: | --------------------------------------------------------------- |
| TOKEN-ONLY      |  **11** | 10 in batch **1**, 1 in batch **9**                             |
| VISUAL          |  **66** | **4+12+17+8+4+6+11+4**                                          |
| KEEP            |  **47** | batch **10** QA                                                 |
| EXCEPTION       |   **3** | batch **10** QA; spot-check when opening files in **4** / **8** |
| **Σ public UI** | **127** | unique rows, no duplicates                                      |

---

## 1. Overall strategy

(Unchanged from v1 — see v3 spec for tokens, dashboard isolation, diff discipline.)

**Pre-flight:** tokens on `:root`, `npm run build`, optional baseline screenshots.

### Role → token (public SCSS migrations)

When a harmonization row names role **Micro** and target **11.125px**, set `font-size: var(--type-chip)`.

| Semantic role | Public token  | Computed     |
| ------------- | ------------- | ------------ |
| **Micro**     | `--type-chip` | **11.125px** |

There is **no** `--type-micro`; **`--type-chip` is not renamed**. This matches Batch **4** (`copyrightReportModal:121`) and applies to remaining **Micro** VISUAL rows (e.g. Batch **5** comments, Batch **6** Stems date) without changing batch scope or v3 px targets.

---

## 2. Stages table (corrected)

| #      | Name                                             | SCSS files touched                        | TOKEN-ONLY | VISUAL | EXCEPTION verify                  | Depends on                        |
| ------ | ------------------------------------------------ | ----------------------------------------- | ---------- | ------ | --------------------------------- | --------------------------------- |
| **1**  | Public TOKEN-ONLY                                | 9 consumer SCSS + 1 token file (10 paths) | **10**     | 0      | —                                 | Pre-flight                        |
| **2**  | Alert & confirmation                             | 2                                         | 0          | **4**  | —                                 | **1**                             |
| **3**  | Archive & subscription modals                    | 2                                         | 0          | **12** | —                                 | **1**                             |
| **4**  | Checkout, copyright, payment, collection message | 5                                         | 0          | **17** | premium `:94` when opening file   | **1**                             |
| **5**  | Album & comments                                 | 2                                         | 0          | **8**  | —                                 | **1** (same `albumComments` file) |
| **6**  | Stems / My Mixes                                 | 1                                         | 0          | **4**  | —                                 | —                                 |
| **7**  | Mini player & notifications                      | 3                                         | 0          | **6**  | —                                 | —                                 |
| **8**  | emptyState, banners, Help/Offer, carousel        | 6 edit + 2 verify-only                    | 0          | **11** | home `:123`, universe `:188`      | —                                 |
| **9**  | Auth pack (separate PR)                          | 3                                         | **1**      | **4**  | —                                 | **1** (pattern)                   |
| **10** | Final QA                                         | —                                         | —          | —      | all **47 KEEP** + **3 EXCEPTION** | **1–9**                           |

**Check:** 10+1 = **11** TOKEN-ONLY; 4+12+17+8+4+6+11+4 = **66** VISUAL; 47+3+77 = **127**.

---

## 3. Cross-batch boundaries & dependencies

### Shared SCSS — multi-batch files (order matters)

| File                               | Batch 1      | Later batch              | Rule           |
| ---------------------------------- | ------------ | ------------------------ | -------------- |
| `albumComments.scss`               | TOKEN `:217` | VISUAL batch **5**       | **1 before 5** |
| `AlbumCheckoutModal.style.scss`    | TOKEN `:131` | VISUAL batch **4**       | **1 before 4** |
| `archiveAccessModal*.scss`         | TOKEN titles | VISUAL batch **3**       | **1 before 3** |
| `alertModal` / `confirmationModal` | TOKEN titles | VISUAL batch **2**       | **1 before 2** |
| `collectionFullModal.scss`         | TOKEN title  | VISUAL message **4**     | **1 before 4** |
| `premiumSuccessModal.scss`         | TOKEN title  | EXCEPTION check **4**    | **1 before 4** |
| `VerifyEmailModal.style.scss`      | —            | TOKEN+VISUAL batch **9** | isolated PR    |

**No batch 2–8 file requires editing Dashboard globals or infrastructure.**

### Dashboard variables (12 public consumers)

Batch **1** removes `--dashboard-heading-font-size` from **8** files (titles only).  
Remaining `--dashboard-font-size` VISUAL replacements happen in batches **2–9** per map.  
**`emptyState`** has no batch-1 row; batch **8** replaces vars on `:125`, `:162`.

### Modals

Do not edit VISUAL body rules in batch **2** before TOKEN titles in batch **1** for the same file (avoids merge/review confusion, not a compile dependency).

### Auth pack

Batch **9** must not be merged into the same PR as batches **2–8** if release isolation is required. Functionally depends only on public tokens existing (pre-flight).

### Stems & mini player

**Batch 6** and **7** have **no SCSS overlap** with other batches. **`&__date`** must use **Micro**, not Compact/UI.

### Implementation nuance (audit selector vs source)

- **`archiveAccessModal.style.scss:201`:** map groups banner icons/text; **change only `&__scheduled-banner-body`** (`font-size` at line 201). **`&__scheduled-banner-title` at :194 is KEEP UI — do not edit.**
- **`AlbumCheckoutModal:131`:** apply TOKEN only to declarations that are **18→18** (price/title), not to lines owned by batch **4** VISUAL.

---

## 4. Batch details (summary)

Paths under `src/`. Full line list: **Appendix A**.

### Batch 1 — TOKEN-ONLY (10 rows, 9 consumer SCSS files + 1 token file, 10 paths)

`AlbumCheckoutModal:131`, `albumComments:217`, `collectionFullModal:44`, `listenerWelcomeModal:30`, `premiumSuccessModal:39`, `SubscriptionPlanChangeConfirmModal:41`, `archiveAccessModal:152` & `:511`, `alertModal:36`, `confirmationModal:44`.

**Done:** no `--dashboard-heading-font-size` on these lines; computed 18px unchanged.

### Batch 2 — VISUAL (4)

`alertModal:52`, `:87`; `confirmationModal:57`, `:107`.

### Batch 3 — VISUAL (12)

`SubscriptionPlanChangeConfirmModal:67`, `:103`, `:111`; `archiveAccessModal:162`, `:201` (body only), `:211`, `:242`, `:263`, `:393`, `:524`, `:550`, `:566`.

### Batch 4 — VISUAL (17) + EXCEPTION check

Checkout `:31`, `:111`, `:158`, `:165`, `:185`, `:224`, `:258`; `collectionFullModal:53`; copyright `:121`, `:128`, `:136`, `:150`, `:253`, `:275`, `:310`, `:343`; `PaymentSuccess:12`. Open `premiumSuccessModal` — **do not change** `:94` (EXCEPTION).

### Batch 5 — VISUAL (8)

`AlbumDetails:48`; `albumComments:135`, `:373`, `:430`, `:476`, `:693`, `:758`, `:828`.

### Batch 6 — VISUAL (4)

`MyMixesModal:68`, `:168`, `:201`, `:211` (Micro date).

### Batch 7 — VISUAL (6)

`PlayerShell:78`, `:282`, `:311`; `userNotificationList:126`, `:170`; `headerNotifications:142`.

### Batch 8 — VISUAL (11)

`Help:146`; `Offer:48`; `emailVerification:51`, `:181`, `:204`, `:219`; `UiDictionaryFailureBanner:27`; `emptyState:125`, **`:131`**, `:162`; **`image-carousel:135`**. Verify-only: `homeSceneChrome:123`, `universeSearch:188` (EXCEPTION).

### Batch 9 — Auth (1 TOKEN + 4 VISUAL)

`VerifyEmail:66`; `VerifyEmail:78`, `:87`; `AuthPage:53`; `RoleSelectionScreen:187`.

### Batch 10 — QA

All **47 KEEP** + **3 EXCEPTION** rows in Appendix A (batch column 10). No SCSS unless regression.

---

## 5. Quality control (each batch)

| Check           | Action                                                                              |
| --------------- | ----------------------------------------------------------------------------------- |
| Build           | `npm run build`                                                                     |
| Stylelint       | `npx stylelint "src/...changed....scss"`                                            |
| Variables       | DevTools computed size = map target                                                 |
| Dashboard guard | `git diff --name-only` excludes UserDashboard, PaymentSettings, dashboard UI, infra |
| Diff scope      | Only `font-size` / token identifiers on mapped lines                                |
| VISUAL          | Before/after screenshots, desktop + **375px**                                       |
| EXCEPTION       | Confirm no `font-size` diff on EXCEPTION lines                                      |

---

## 6. Rollback strategy (future execution — not performed now)

**Goal:** revert **one batch** without undoing earlier batches.

### Isolation practices (recommended before any commit exists)

1. **Branch per batch:** `typography/harmonization/batch-NN` from `main` (or integration branch), merge in order 1→10.
2. **One commit per batch** containing only that batch’s files; message e.g. `typography(harmonization): batch 3 archive modals VISUAL`.
3. **No unrelated formatting** in the same commit (keeps `git revert` clean).
4. **Do not use stash** for batch storage or rollback.

### Revert one batch after merge

```bash
# identify the merge commit or single commit for batch N only
git log --oneline -- path/to/files/in/batch
git revert <commit-sha>   # creates inverse commit; later batches untouched if commits are linear
```

### Revert without reverting prior batches

- `git revert` only touches lines changed in that commit; if batch 5 and batch 1 both edited `albumComments.scss`, reverting batch **5** restores only batch-5 hunks, **not** batch-1 TOKEN lines (still in history).
- If a revert conflict appears, resolve by keeping earlier-batch token migrations and removing only the reverted batch’s VISUAL hunks.

### Emergency file-level rollback (single batch)

```bash
git checkout <parent-of-batch-commit> -- src/path/a.scss src/path/b.scss
```

Use only for the batch’s file list (§2 table). Re-run build + batch screenshots.

### Verify rollback

- Build + stylelint on restored files.
- DevTools on that batch’s routes.
- Confirm later batches’ routes still pass smoke (no accidental checkout of whole branch).

---

## 7. Acceptance & final checklist (batch 10)

- [ ] **127/127** rows accounted for (Appendix A)
- [ ] **11** TOKEN-ONLY + **66** VISUAL implemented
- [ ] **47** KEEP unchanged
- [ ] **3** EXCEPTION unchanged
- [ ] 12 public dashboard consumer files migrated per v3
- [ ] Dashboard smoke unchanged
- [ ] Audit JSON/MD/spec **unchanged**
- [ ] stash@{0} / M3 unused

---

## 8. Start recommendation

**Begin with Batch 1 (10 TOKEN-ONLY rows).** Lowest visual risk, validates `--type-heading` on live modals, mandatory prerequisite for files touched again in batches 2–5 and 9.

---

## Appendix A — Full public UI coverage (127 rows)

Sourced from `typography-audit-harmonization-map.json` (2025-12-07). Batch **10** = KEEP / EXCEPTION (QA only, no implementation).

| Batch | Kind       | File                                                                          |    L | Selector                                                            | Now→Target    |
| ----: | ---------- | ----------------------------------------------------------------------------- | ---: | ------------------------------------------------------------------- | ------------- |
|     1 | TOKEN-ONLY | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |  131 | `&__hero-artist &__hero-title &__hero-price`                        | 18→18         |
|     1 | TOKEN-ONLY | `features/albumComments/ui/albumComments.scss`                                |  217 | `> * &__title`                                                      | 18→18         |
|     1 | TOKEN-ONLY | `features/artistArchive/ui/collectionFullModal.scss`                          |   44 | `.add-artist-to-archive-modal__close &__icon-wrap &__icon &__title` | 18→18         |
|     1 | TOKEN-ONLY | `features/listenerWelcome/ui/listenerWelcomeModal.scss`                       |   30 | `&__panel &__close &__title`                                        | 18→18         |
|     1 | TOKEN-ONLY | `features/premiumSubscription/ui/premiumSuccessModal.scss`                    |   39 | `&__close &__icon-wrap &__icon &__title`                            | 18→18         |
|     1 | TOKEN-ONLY | `shared/lib/archiveAccessModal/SubscriptionPlanChangeConfirmModal.style.scss` |   41 | `&__header &__title`                                                | 18→18         |
|     1 | TOKEN-ONLY | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  152 | `&__title`                                                          | 18→18         |
|     1 | TOKEN-ONLY | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  511 | `&__title`                                                          | 18→18         |
|     1 | TOKEN-ONLY | `shared/ui/alertModal/style.scss`                                             |   36 | `&__card &__header &__title`                                        | 18→18         |
|     1 | TOKEN-ONLY | `shared/ui/confirmationModal/style.scss`                                      |   44 | `&__header &__title-row &__icon &__title`                           | 18→18         |
|     2 | VISUAL     | `shared/ui/alertModal/style.scss`                                             |   52 | `&__title &__close &__message`                                      | 14→14.151     |
|     2 | VISUAL     | `shared/ui/alertModal/style.scss`                                             |   87 | `&__button--secondary &__button &:focus-visible &.dashboard-button` | 14→14.151     |
|     2 | VISUAL     | `shared/ui/confirmationModal/style.scss`                                      |   57 | `&__icon &__title &__close &__message`                              | 14→14.151     |
|     2 | VISUAL     | `shared/ui/confirmationModal/style.scss`                                      |  107 | `&__button &:focus-visible &__button--confirm.confirmation-modal__` | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/SubscriptionPlanChangeConfirmModal.style.scss` |   67 | `&__close &__body &__messages &__message`                           | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/SubscriptionPlanChangeConfirmModal.style.scss` |  103 | `&__plan-column &__plan-label &__plan-name`                         | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/SubscriptionPlanChangeConfirmModal.style.scss` |  111 | `&__plan-label &__plan-name &__plan-meta`                           | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  162 | `&__subtitle`                                                       | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  201 | `&__scheduled-banner-icon &__scheduled-banner-text &__scheduled-ba` | 14.625→14.151 |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  211 | `&__scheduled-banner-details`                                       | 14.625→14.151 |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  242 | `&:hover &:focus-visible &__benefits &__benefits-lead`              | 14.625→14.151 |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  263 | `&__benefits-lead &__benefits-list &__benefits-item`                | 14.625→14.151 |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  393 | `&__plan-price-period &__plan-divider &__plan-cta &__error`         | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  524 | `&__icon &__title &__close &__description`                          | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  550 | `&__features &__feature &__feature-icon &__feature-label`           | 14→14.151     |
|     3 | VISUAL     | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  566 | `&__feature-icon &__feature-label &__divider &__cta &__error`       | 14→14.151     |
|     4 | VISUAL     | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |   31 | `.album-checkout-modal &__container`                                | 14→14.151     |
|     4 | VISUAL     | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |  111 | `&__hero-meta &__close &__hero-artist`                              | 14→14.151     |
|     4 | VISUAL     | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |  158 | `&__owned-title, &__auth-gate-title`                                | 19.125→18     |
|     4 | VISUAL     | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |  165 | `&__owned-description, &__auth-gate-description`                    | 14→14.151     |
|     4 | VISUAL     | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |  185 | `&__auth-gate-description &__auth-gate-benefits &__auth-gate-benef` | 14→14.151     |
|     4 | VISUAL     | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |  224 | `&__actions &__field &__email-value`                                | 14→14.151     |
|     4 | VISUAL     | `entities/service/ui/AlbumCheckoutModal.style.scss`                           |  258 | `&__agreement &__checkbox &__agreement-text`                        | 14→14.151     |
|     4 | VISUAL     | `features/artistArchive/ui/collectionFullModal.scss`                          |   53 | `&__icon-wrap &__icon &__title &__message`                          | 14→14.151     |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  121 | `&__content-kicker`                                                 | 12.375→11.125 |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  128 | `&__content-title`                                                  | 18.9→18       |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  136 | `&__content-subtitle`                                               | 16.2→15.75    |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  150 | `&__content-link`                                                   | 14.625→14.151 |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  253 | `&__radio-group &__radio-wrapper &__radio &__radio-label`           | 14→14.151     |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  275 | `&__radio-label &__agreement &__checkbox &__agreement-text`         | 14→14.151     |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  310 | `&:hover &--active &__dropzone-icon &__dropzone-text`               | 14→14.151     |
|     4 | VISUAL     | `features/copyrightReport/ui/copyrightReportModal.scss`                       |  343 | `&__file-input &__file-list &__file-item &__file-name`              | 14→14.151     |
|     4 | VISUAL     | `pages/PaymentSuccess/PaymentSuccess.style.scss`                              |   12 | `.payment-success`                                                  | 14→14.151     |
|     5 | VISUAL     | `entities/album/ui/AlbumDetails/style.scss`                                   |   48 | `&__released-time &__copyright &__copyright-link`                   | 14.625→13.5   |
|     5 | VISUAL     | `features/albumComments/ui/albumComments.scss`                                |  135 | `.album-comments__avatar--sm`                                       | 12.6→11.125   |
|     5 | VISUAL     | `features/albumComments/ui/albumComments.scss`                                |  373 | `.album-comments__item-meta`                                        | 16.56→15.75   |
|     5 | VISUAL     | `features/albumComments/ui/albumComments.scss`                                |  430 | `.album-comments__artist-badge`                                     | 12.96→11.125  |
|     5 | VISUAL     | `features/albumComments/ui/albumComments.scss`                                |  476 | `.album-comments__deleted-text`                                     | 15.3→15.75    |
|     5 | VISUAL     | `features/albumComments/ui/albumComments.scss`                                |  693 | `.album-comments__menu-item`                                        | 14→14.151     |
|     5 | VISUAL     | `features/albumComments/ui/albumComments.scss`                                |  758 | `.album-comments__composer-reply-banner-label`                      | 14.76→14.151  |
|     5 | VISUAL     | `features/albumComments/ui/albumComments.scss`                                |  828 | `.album-comments__composer-count`                                   | 14.76→13.5    |
|     6 | VISUAL     | `pages/StemsPlayground/components/MyMixesModal.style.scss`                    |   68 | `&__title &__close &__body &__loading &__empty`                     | 14→14.151     |
|     6 | VISUAL     | `pages/StemsPlayground/components/MyMixesModal.style.scss`                    |  168 | `&__confirm-icon &__confirm-copy &__confirm-title`                  | 14→14.151     |
|     6 | VISUAL     | `pages/StemsPlayground/components/MyMixesModal.style.scss`                    |  201 | `&__confirm-actions &__info &__name`                                | 14→14.151     |
|     6 | VISUAL     | `pages/StemsPlayground/components/MyMixesModal.style.scss`                    |  211 | `&__date`                                                           | 11.375→11.125 |
|     7 | VISUAL     | `features/player/ui/PlayerShell/style.scss`                                   |   78 | `&-placeholder &__controls &__title`                                | 15.3→15.75    |
|     7 | VISUAL     | `features/player/ui/PlayerShell/style.scss`                                   |  282 | `&:hover &:active &:active &--expand`                               | 15.3→15.75    |
|     7 | VISUAL     | `features/player/ui/PlayerShell/style.scss`                                   |  311 | `&__cover &__expand &__title`                                       | 14.4→14.151   |
|     7 | VISUAL     | `features/userNotifications/ui/userNotificationList.scss`                     |  126 | `.user-notification-list__row-body`                                 | 14.625→14.151 |
|     7 | VISUAL     | `features/userNotifications/ui/userNotificationList.scss`                     |  170 | `.user-notification-list__view-all`                                 | 14.625→14.151 |
|     7 | VISUAL     | `widgets/header/ui/headerNotifications.scss`                                  |  142 | `.header__notifications-row-body`                                   | 14.625→14.151 |
|     8 | VISUAL     | `pages/Help/ui/style.scss`                                                    |  146 | `&__category-card-icon &__category-card-body &__category-card-titl` | 14.625→14.151 |
|     8 | VISUAL     | `pages/Offer/ui/style.scss`                                                   |   48 | `p &__meta`                                                         | 14→14.151     |
|     8 | VISUAL     | `shared/lib/emailVerification/style.scss`                                     |   51 | `svg &__copy &__title`                                              | 14.625→14.151 |
|     8 | VISUAL     | `shared/lib/emailVerification/style.scss`                                     |  181 | `&__icon &__copy &__title &__subtitle`                              | 14.625→14.151 |
|     8 | VISUAL     | `shared/lib/emailVerification/style.scss`                                     |  204 | `&__subtitle &__error &__success &__actions &__actions-sep &__rese` | 14.625→14.151 |
|     8 | VISUAL     | `shared/lib/emailVerification/style.scss`                                     |  219 | `&__actions-sep &__resend &:hover:not(:disabled) &__change-email`   | 14.625→14.151 |
|     8 | VISUAL     | `shared/model/uiDictionary/UiDictionaryFailureBanner.scss`                    |   27 | `&__inner &__icon &__message`                                       | 14.625→14.151 |
|     8 | VISUAL     | `shared/ui/emptyState/style.scss`                                             |  125 | `.empty-state--search-no-results &`                                 | 14.625→14.151 |
|     8 | VISUAL     | `shared/ui/emptyState/style.scss`                                             |  131 | `.empty-state__text (.empty-state--search-no-results-content &)`    | 16.875→15.75  |
|     8 | VISUAL     | `shared/ui/emptyState/style.scss`                                             |  162 | `.empty-state__action`                                              | 14→15.75      |
|     8 | VISUAL     | `shared/ui/image-carousel/style.scss`                                         |  135 | `.image-carousel__counter`                                          | 14→14.151     |
|     9 | VISUAL     | `features/auth/ui/AuthPage.scss`                                              |   53 | `.auth-page__session-notice`                                        | 14→14.151     |
|     9 | VISUAL     | `features/auth/ui/RoleSelectionScreen.scss`                                   |  187 | `&__cta-icon &__card--listener &__cta &__card &__cta &__footer`     | 14.625→14.151 |
|     9 | TOKEN-ONLY | `features/auth/ui/VerifyEmailModal.style.scss`                                |   66 | `&__title`                                                          | 18→18         |
|     9 | VISUAL     | `features/auth/ui/VerifyEmailModal.style.scss`                                |   78 | `&--error &__title &__close &__message`                             | 14→14.151     |
|     9 | VISUAL     | `features/auth/ui/VerifyEmailModal.style.scss`                                |   87 | `&__close &__message &__email`                                      | 14→14.151     |
|    10 | KEEP       | `entities/article/ui/style.scss`                                              |   42 | `img &__media-caption`                                              | 18→18         |
|    10 | KEEP       | `features/albumComments/ui/albumComments.scss`                                |  441 | `.album-comments__time`                                             | 15.75→15.75   |
|    10 | KEEP       | `features/albumComments/ui/albumComments.scss`                                |  485 | `.album-comments__deleted-text`                                     | 15.75→15.75   |
|    10 | KEEP       | `features/albumComments/ui/albumComments.scss`                                |  546 | `&:hover:not(:disabled) &--active &--own:not(&--active) &-icon &-c` | 15.75→15.75   |
|    10 | KEEP       | `features/albumComments/ui/albumComments.scss`                                |  556 | `.album-comments__reply`                                            | 15.75→15.75   |
|    10 | KEEP       | `features/albumComments/ui/albumComments.scss`                                |  592 | `.album-comments__text-action`                                      | 15.75→15.75   |
|    10 | KEEP       | `features/auth/ui/AuthForm.scss`                                              |   19 | `.auth-form &__title &__error`                                      | 15.75→15.75   |
|    10 | KEEP       | `features/auth/ui/AuthForm.scss`                                              |   74 | `&:focus-visible &:disabled &__field-error &__label`                | 18→18         |
|    10 | KEEP       | `features/auth/ui/AuthForm.scss`                                              |   81 | `&:disabled &__field-error &__label &__input`                       | 18→18         |
|    10 | KEEP       | `features/auth/ui/AuthForm.scss`                                              |  126 | `&:disabled &::placeholder &__submit &__switch`                     | 15.75→15.75   |
|    10 | KEEP       | `features/auth/ui/RoleSelectionScreen.scss`                                   |   29 | `&__intro &__title &__subtitle`                                     | 18→18         |
|    10 | KEEP       | `features/auth/ui/RoleSelectionScreen.scss`                                   |  195 | `&__card--listener &__cta &__card &__cta &__footer &__switch`       | 15.75→15.75   |
|    10 | KEEP       | `features/player/ui/AudioPlayer/style.scss`                                   | 1119 | `.player__synced-lyrics-line--authorship`                           | 18→18         |
|    10 | EXCEPTION  | `features/premiumSubscription/ui/premiumSuccessModal.scss`                    |   94 | `img &__artist-cover-fallback`                                      | 18→18         |
|    10 | KEEP       | `features/premiumSubscription/ui/premiumSuccessModal.scss`                    |  140 | `&__artist-genre &__artist-add &:disabled &__artist-added`          | 18→18         |
|    10 | KEEP       | `features/premiumSubscription/ui/premiumSuccessModal.scss`                    |  166 | `&__cta`                                                            | 18→18         |
|    10 | KEEP       | `features/universeSearch/ui/UniverseFloatingSearch.scss`                      |   78 | `&--active &__icon &__input`                                        | 15.75→15.75   |
|    10 | KEEP       | `features/universeSearch/ui/UniverseFloatingSearch.scss`                      |   93 | `&__icon &__input &::placeholder &__collapsed-label`                | 15.75→15.75   |
|    10 | EXCEPTION  | `features/universeSearch/ui/UniverseFloatingSearch.scss`                      |  188 | `.empty-state__description &__avatar &__avatar-fallback`            | 18→18         |
|    10 | KEEP       | `features/universeSearch/ui/UniverseFloatingSearch.scss`                      |  205 | `&__avatar-fallback &__meta &__name`                                | 15.75→15.75   |
|    10 | KEEP       | `features/userNotifications/ui/userNotificationList.scss`                     |   17 | `.user-notification-list__empty`                                    | 15.75→15.75   |
|    10 | KEEP       | `features/userNotifications/ui/userNotificationList.scss`                     |  114 | `.user-notification-list__row-title`                                | 15.75→15.75   |
|    10 | KEEP       | `features/userNotifications/ui/userNotificationList.scss`                     |  205 | `.user-notifications-inbox__more`                                   | 15.75→15.75   |
|    10 | KEEP       | `pages/Help/ui/HelpCenterSearch.scss`                                         |   29 | `&--home &__field &__icon &__input`                                 | 18→18         |
|    10 | KEEP       | `pages/Help/ui/style.scss`                                                    |   35 | `&:has(.help-center-search--home) &__main &__title &__lead`         | 18→18         |
|    10 | KEEP       | `pages/Help/ui/style.scss`                                                    |   66 | `&__breadcrumbs &__breadcrumbs-list &__breadcrumbs-item &__breadcr` | 15.75→15.75   |
|    10 | KEEP       | `pages/Help/ui/style.scss`                                                    |   76 | `&__breadcrumbs-item &__breadcrumbs-link &:hover &__breadcrumbs-cu` | 15.75→15.75   |
|    10 | KEEP       | `pages/Help/ui/style.scss`                                                    |  138 | `&:hover &__category-card-icon &__category-card-body &__category-c` | 18→18         |
|    10 | KEEP       | `pages/Help/ui/style.scss`                                                    |  213 | `&__article-row-title &__article-row-description &__article-row-ch` | 15.75→15.75   |
|    10 | KEEP       | `pages/Help/ui/style.scss`                                                    |  303 | `&__toc-list &__toc-item--level-2 &__toc-link`                      | 15.75→15.75   |
|    10 | KEEP       | `pages/Help/ui/style.scss`                                                    |  337 | `&:hover &--active &::before &__body`                               | 18→18         |
|    10 | KEEP       | `pages/Home/ui/AboutSection.module.scss`                                      |   12 | `.about &__text`                                                    | 18→18         |
|    10 | KEEP       | `pages/Home/ui/ArtistOnboarding.scss`                                         |  349 | `svg &__title`                                                      | 18→18         |
|    10 | KEEP       | `pages/Home/ui/ArtistOnboarding.scss`                                         |  358 | `svg &__title &__description`                                       | 15.75→15.75   |
|    10 | KEEP       | `pages/Home/ui/ScrollToExploreHint.scss`                                      |   62 | `&__icon &__mouse &__wheel &__label`                                | 15.75→15.75   |
|    10 | KEEP       | `pages/Home/ui/homeSceneChrome.scss`                                          |   70 | `.home-scene__sign-in`                                              | 15.75→15.75   |
|    10 | EXCEPTION  | `pages/Home/ui/homeSceneChrome.scss`                                          |  123 | `.home-scene .header__profile-avatar &--empty`                      | 18→18         |
|    10 | KEEP       | `pages/Offer/ui/style.scss`                                                   |   31 | `&__container &__header &__title &__subtitle`                       | 16→16         |
|    10 | KEEP       | `pages/Offer/ui/style.scss`                                                   |   93 | `strong &__intro`                                                   | 16→16         |
|    10 | KEEP       | `pages/UserNotifications/userNotificationsPage.scss`                          |   15 | `.user-notifications-page &__wrapper &__title`                      | 18→18         |
|    10 | KEEP       | `shared/lib/archiveAccessModal/archiveAccessModal.style.scss`                 |  194 | `&__scheduled-banner &__scheduled-banner-icon &__scheduled-banner-` | 15.75→15.75   |
|    10 | KEEP       | `shared/lib/toast/style.scss`                                                 |   79 | `&__icon-svg &__body &__title`                                      | 18→18         |
|    10 | KEEP       | `shared/ui/error-boundary/style.scss`                                         |   51 | `.error-boundary__pre`                                              | 15.75→15.75   |
|    10 | KEEP       | `shared/ui/error-boundary/style.scss`                                         |   78 | `.error-boundary__button`                                           | 18→18         |
|    10 | KEEP       | `shared/ui/image-carousel/style.scss`                                         |   49 | `.image-carousel__caption`                                          | 18→18         |
|    10 | KEEP       | `shared/ui/publicFullscreenText/publicFullscreenTextModal.scss`               |   52 | `.public-fullscreen-text__body`                                     | 18→18         |
|    10 | KEEP       | `shared/ui/serviceScreen/ServiceContent.scss`                                 |   65 | `&__extra &__button &__secondary`                                   | 16→16         |
|    10 | KEEP       | `widgets/albumTracks/ui/style.scss`                                           |   72 | `.album-page-description &__text`                                   | 18→18         |
|    10 | KEEP       | `widgets/header/ui/headerNotifications.scss`                                  |   73 | `.header__notifications-empty`                                      | 15.75→15.75   |
|    10 | KEEP       | `widgets/header/ui/headerNotifications.scss`                                  |  128 | `.header__notifications-row-title`                                  | 15.75→15.75   |
