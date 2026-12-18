import clsx from 'clsx';

import {
  formatPlanArtistLimitLine,
  formatPlanPricePeriod,
  getPlanDisplayName,
  getPlanPriceCurrencyDisplay,
  getPlanPriceDisplayAmount,
  getPlanCardBadgeLabel,
  resolvePlanCardAction,
  type SubscriptionPlanSlug,
} from '@shared/lib/payment/subscriptionPlans';
import { DashboardButton, DashboardCard } from '@shared/ui/dashboard';

type Props = {
  planSlug: SubscriptionPlanSlug;
  currentPlanSlug: SubscriptionPlanSlug | null;
  scheduledTargetPlanSlug?: SubscriptionPlanSlug | null;
  isPremium: boolean;
  lang: 'en' | 'ru';
  loadingPlan: SubscriptionPlanSlug | null;
  onSelect: (planSlug: SubscriptionPlanSlug) => void;
};

export function SubscriptionPlanCard({
  planSlug,
  currentPlanSlug,
  scheduledTargetPlanSlug = null,
  isPremium,
  lang,
  loadingPlan,
  onSelect,
}: Props) {
  const planName = getPlanDisplayName(planSlug);
  const artistLimitLine = formatPlanArtistLimitLine(planSlug, lang);
  const priceAmount = getPlanPriceDisplayAmount(planSlug);
  const priceCurrency = getPlanPriceCurrencyDisplay();
  const pricePeriod = formatPlanPricePeriod(planSlug, lang);
  const isCurrent = currentPlanSlug === planSlug;
  const { label, badge, disabled, variant } = resolvePlanCardAction({
    planSlug,
    currentPlanSlug,
    scheduledTargetPlanSlug,
    isPremium,
    lang,
  });
  const badgeLabel = getPlanCardBadgeLabel(badge, lang);
  const isLoading = loadingPlan === planSlug;
  const isButtonDisabled = Boolean(loadingPlan) || disabled;
  const redirectingLabel = lang === 'en' ? 'Redirecting…' : 'Переход к оплате…';

  return (
    <DashboardCard
      as="article"
      selected={isCurrent}
      className={clsx(
        'subscription-plan-modal__plan-card',
        badgeLabel && 'subscription-plan-modal__plan-card--has-badge'
      )}
      aria-labelledby={`subscription-plan-${planSlug}-title`}
    >
      {badgeLabel ? (
        <span className="subscription-plan-modal__plan-badge" role="status">
          {badgeLabel}
        </span>
      ) : null}

      <h3 id={`subscription-plan-${planSlug}-title`} className="subscription-plan-modal__plan-name">
        {planName}
      </h3>

      <p className="subscription-plan-modal__plan-limit-line">{artistLimitLine}</p>

      <p
        className="subscription-plan-modal__plan-price"
        aria-label={`${priceAmount} ${priceCurrency} ${pricePeriod}`}
      >
        <span className="subscription-plan-modal__plan-price-num">{priceAmount}</span>
        <span className="subscription-plan-modal__plan-price-currency">{priceCurrency}</span>
        <span className="subscription-plan-modal__plan-price-period">{pricePeriod}</span>
      </p>

      <div className="subscription-plan-modal__plan-action">
        <DashboardButton
          type="button"
          variant={variant}
          fullWidth
          disabled={isButtonDisabled}
          loading={isLoading}
          onClick={() => {
            if (isButtonDisabled) return;
            onSelect(planSlug);
          }}
        >
          {isLoading ? redirectingLabel : label}
        </DashboardButton>
      </div>
    </DashboardCard>
  );
}
