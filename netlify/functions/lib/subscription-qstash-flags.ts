/**
 * Feature flags for QStash subscription renewal scheduling (phase 1 shadow).
 */

function isTruthyEnv(raw: string | undefined): boolean {
  const normalized = raw?.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function isSubscriptionQStashEnabled(): boolean {
  return isTruthyEnv(process.env.SUBSCRIPTION_QSTASH_ENABLED);
}

/** Publish deferred ticks to QStash (requires SUBSCRIPTION_QSTASH_ENABLED). */
export function isSubscriptionQStashScheduleEnabled(): boolean {
  return (
    isSubscriptionQStashEnabled() && isTruthyEnv(process.env.SUBSCRIPTION_QSTASH_SCHEDULE_ENABLED)
  );
}

/**
 * When false (default in phase 1), subscription-renewal-tick validates only — no charge or period-end mutations.
 * Set SUBSCRIPTION_QSTASH_TICK_LIVE=true only on controlled staging after cron overlap is understood.
 */
export function isSubscriptionQStashTickLive(): boolean {
  return isSubscriptionQStashEnabled() && isTruthyEnv(process.env.SUBSCRIPTION_QSTASH_TICK_LIVE);
}

/**
 * When true, deferred QStash ticks own renewal mutations (charge + period_end).
 * Minute cron keeps running reconciliation only — no parallel charge source.
 */
export function isSubscriptionRenewalDelegatedToQStash(): boolean {
  return isSubscriptionQStashTickLive();
}
