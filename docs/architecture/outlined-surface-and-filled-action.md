# Outlined Surface and Filled Action

Two base visual patterns for public UI. Choose by **purpose**, not by whether the element has text, an icon, or a click handler.

Mixins: `outlined-surface` and `filled-action` in `src/scss/abstracts/_mixins.scss`.

## Outlined Surface

Quiet background, thin low-contrast border, rounded corners.

Use for standalone information blocks and records that should sit apart from surrounding content: concert cards, mix records, stem rows, panels.

A surface may be clickable when the click **selects a record** (open album, pick a mix). That does not make it a Filled Action.

Canonical composition today: `.dashboard-card` (`@include outlined-surface`).

## Filled Action

Stronger fill, no border, rounded corners.

Use for interactive controls: buttons, action links, navigation tiles. Examples: artist social buttons, Contact manager Telegram / Email.

Canonical tokens: `--button-fill-surface` / `--link-button-background-color`.

## Do not mix

| Element                                        | Pattern                              |
| ---------------------------------------------- | ------------------------------------ |
| Concert / mix / dashboard record               | Outlined Surface                     |
| Social link, Contact manager Telegram or Email | Filled Action                        |
| Dashboard Save / Cancel                        | `DashboardButton` — not these mixins |
| Play and other accent CTAs                     | `--button-accent-fill-surface`       |
| Ghost / icon / scene-glass chrome              | existing special variants            |

Do not wrap a Filled Action in an Outlined Surface just to get a frame.

## Out of scope for automatic migration

Existing screens keep their current recipes until a targeted change. New public surfaces and actions should use these mixins instead of copying the same background, border, and hover rules.
