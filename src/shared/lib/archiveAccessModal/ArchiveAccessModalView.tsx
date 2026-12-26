import { useState, useCallback, type RefObject } from 'react';

import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { usePremiumSubscription } from '@features/premiumSubscription';
import { ARCHIVE_CHANGED_EVENT } from '@features/artistArchive';
import { getMyArchive } from '@shared/api/archive';
import { EMPTY_BILLING_SNAPSHOT } from '@shared/api/billing';
import { getToken, isEmailVerified } from '@shared/lib/auth';
import { useEmailVerificationCopy } from '@shared/lib/emailVerification';
import {
  SUBSCRIPTION_PLAN_SLUGS,
  resolveActiveScheduledPlanChange,
  resolveBillingCurrentPlanSlug,
  resolvePlanChangeAction,
  resolveSubscriptionCheckoutIntent,
  shouldConfirmSubscriptionPlanChange,
  type SubscriptionPlanSlug,
} from '@shared/lib/payment/subscriptionPlans';
import { useSubscriptionBilling } from '@shared/lib/subscription/useSubscriptionBilling';
import {
  pickSubscriptionClientErrorCopy,
  resolveSubscriptionClientError,
} from '@shared/lib/subscription/resolveSubscriptionClientError';
import { useAuthSessionUser } from '@shared/lib/hooks/useAuthSessionUser';
import { LocalModal } from '@shared/ui/localModal';
import { AlertModal } from '@shared/ui/alertModal';
import { ScheduleDowngradeConfirmModal } from '@pages/UserDashboard/components/archive/billingModals';

import { SubscriptionPlanCard } from './SubscriptionPlanCard';
import { SubscriptionPlanModalInfoFooter } from './SubscriptionPlanModalInfoFooter';
import { SubscriptionPlanChangeConfirmModal } from './SubscriptionPlanChangeConfirmModal';
import { SubscriptionPlanScheduledBanner } from './SubscriptionPlanScheduledBanner';
import { ScheduledPlanChangeDetailsModal } from './ScheduledPlanChangeDetailsModal';
import type { CloseArchiveAccessModalOptions } from './archiveAccessModalContext';
import { useSubscriptionCheckout } from './useSubscriptionCheckout';
import { useSubscriptionPlanModalPresentation } from './useSubscriptionPlanModalPresentation';

import './archiveAccessModal.style.scss';

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  onClose: (options?: CloseArchiveAccessModalOptions) => void;
};

type PendingPlanFlow = 'downgrade' | 'legacy';

function formatEffectiveDate(iso: string | null, lang: 'en' | 'ru'): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function ArchiveAccessModalView({ dialogRef, onClose }: Props) {
  const { lang } = useLang() as { lang: 'ru' | 'en' };
  const viewer = useAuthSessionUser();
  const emailCopy = useEmailVerificationCopy();
  const {
    planSlug: resolvedPlanSlug,
    billing,
    slotsLimit,
    refetch,
    isPremium,
  } = usePremiumSubscription();
  const currentPlanSlug = resolvedPlanSlug;
  const billingCurrentPlanSlug = resolveBillingCurrentPlanSlug({
    billing,
    resolvedPlanSlug: currentPlanSlug,
    slotsLimit,
  });
  const hasActivePremium = billing.hasPremiumAccess || isPremium;
  const [loadingPlan, setLoadingPlan] = useState<SubscriptionPlanSlug | null>(null);
  const [pendingPlanChange, setPendingPlanChange] = useState<SubscriptionPlanSlug | null>(null);
  const [pendingFlow, setPendingFlow] = useState<PendingPlanFlow | null>(null);
  const [alertModal, setAlertModal] = useState<{ message: string } | null>(null);
  const [scheduledDetailsOpen, setScheduledDetailsOpen] = useState(false);
  const { startCheckout } = useSubscriptionCheckout({ onClose });
  const {
    scheduleDowngrade,
    cancelScheduledDowngrade,
    loading: scheduleLoading,
  } = useSubscriptionBilling();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const emailBlocked = Boolean(viewer && !isEmailVerified(viewer));
  const collectionCopy = ui?.dashboard?.collection;
  const subscriptionErrorCopy = pickSubscriptionClientErrorCopy(collectionCopy);

  useSubscriptionPlanModalPresentation(dialogRef, () => {
    void refetch();
  });

  const title =
    ui?.titles?.subscriptionPlanPickerTitle ??
    (lang === 'en' ? 'Choose your plan' : 'Выберите тариф');
  const subtitle =
    ui?.titles?.subscriptionPlanPickerSubtitle ??
    (lang === 'en'
      ? 'Choose how many artists to collect.'
      : 'Выберите, сколько артистов добавить в коллекцию.');
  const closeLabel = ui?.buttons?.articleLockedDialogClose ?? (lang === 'en' ? 'Close' : 'Закрыть');

  const scheduledPlanChange = resolveActiveScheduledPlanChange({
    scheduledPlan: billing.scheduledPlan,
    effectiveFrom: billing.expiresAt ?? billing.nextChargeAt,
    hasPremiumAccess: billing.hasPremiumAccess,
    currentPlanSlug,
  });
  const scheduledEffectiveDateLabel = scheduledPlanChange
    ? formatEffectiveDate(scheduledPlanChange.effectiveFrom, lang)
    : null;
  const scheduledBannerTitleTemplate =
    ui?.titles?.subscriptionPlanScheduledBannerTitle ??
    (lang === 'en' ? 'Transition to {plan} scheduled' : 'Переход на {plan} запланирован');
  const scheduledBannerBodyTemplate =
    ui?.titles?.subscriptionPlanScheduledBannerBody ??
    (lang === 'en'
      ? 'It will take effect on {date} at the next renewal.'
      : 'Он вступит в силу {date} при следующем продлении.');
  const scheduledBannerDetailsLabel =
    ui?.titles?.subscriptionPlanScheduledBannerDetails ?? (lang === 'en' ? 'Details' : 'Подробнее');
  const alertModalTitle = ui?.dashboard?.error ?? (lang === 'en' ? 'Error' : 'Ошибка');
  const alertModalButtonText = ui?.buttons?.ok ?? (lang === 'en' ? 'OK' : 'OK');
  const showErrorAlert = useCallback((message: string) => {
    setAlertModal({ message });
  }, []);

  const proceedToCheckout = useCallback(
    async (planSlug: SubscriptionPlanSlug, intent?: 'upgrade') => {
      setLoadingPlan(planSlug);
      setAlertModal(null);

      let checkoutBilling = billing;
      if (getToken()) {
        try {
          const archive = await getMyArchive();
          checkoutBilling = archive.billing ?? EMPTY_BILLING_SNAPSHOT;
          void refetch({ silent: true });
        } catch (err) {
          console.error('[ArchiveAccessModalView] pre-checkout billing refresh failed', err);
        }
      }

      const checkoutCurrentPlanSlug = resolveBillingCurrentPlanSlug({
        billing: checkoutBilling,
        resolvedPlanSlug: currentPlanSlug,
        slotsLimit,
      });

      const checkoutIntent =
        intent ??
        resolveSubscriptionCheckoutIntent({
          currentPlanSlug: checkoutCurrentPlanSlug,
          targetPlanSlug: planSlug,
          billing: checkoutBilling,
          hasPremiumAccessOverride: hasActivePremium,
          slotsLimit,
        });

      const result = await startCheckout(
        planSlug,
        checkoutIntent ? { intent: checkoutIntent } : undefined
      );

      if (!result.ok) {
        showErrorAlert(resolveSubscriptionClientError(result, subscriptionErrorCopy));
        setLoadingPlan(null);
        return;
      }

      if (result.redirected === 'auth') {
        setLoadingPlan(null);
      }
    },
    [
      billing,
      currentPlanSlug,
      hasActivePremium,
      refetch,
      showErrorAlert,
      slotsLimit,
      startCheckout,
      subscriptionErrorCopy,
    ]
  );

  const handleCancelScheduledChange = useCallback(async () => {
    if (!scheduledPlanChange || loadingPlan || scheduleLoading) return;

    setAlertModal(null);
    setLoadingPlan(scheduledPlanChange.targetPlanSlug);

    try {
      const result = await cancelScheduledDowngrade();

      if (!result.ok) {
        showErrorAlert(
          resolveSubscriptionClientError(result, subscriptionErrorCopy) ??
            collectionCopy?.billingPlanChangeError ??
            (lang === 'en'
              ? 'Could not cancel scheduled change'
              : 'Не удалось отменить запланированную смену')
        );
        return;
      }

      window.dispatchEvent(new CustomEvent(ARCHIVE_CHANGED_EVENT));
      await refetch();
    } finally {
      setLoadingPlan(null);
    }
  }, [
    cancelScheduledDowngrade,
    collectionCopy?.billingPlanChangeError,
    lang,
    loadingPlan,
    refetch,
    scheduleLoading,
    scheduledPlanChange,
    showErrorAlert,
    subscriptionErrorCopy,
  ]);

  const handleSelectPlan = useCallback(
    (planSlug: SubscriptionPlanSlug) => {
      setAlertModal(null);

      if (scheduledPlanChange && planSlug === scheduledPlanChange.targetPlanSlug) {
        void handleCancelScheduledChange();
        return;
      }

      if (!shouldConfirmSubscriptionPlanChange(billingCurrentPlanSlug, planSlug)) {
        void proceedToCheckout(planSlug);
        return;
      }

      const action = resolvePlanChangeAction({
        currentPlanSlug: billingCurrentPlanSlug,
        targetPlanSlug: planSlug,
        billingStatus: billing.status,
        hasPremiumAccess: billing.hasPremiumAccess || hasActivePremium,
      });

      if (action === 'blocked_downgrade') {
        showErrorAlert(
          collectionCopy?.billingDowngradeBlockedError ??
            (lang === 'en'
              ? 'Restore your support first — downgrades are only available with an active subscription.'
              : 'Сначала восстановите поддержку — понижение тарифа доступно только при активной подписке.')
        );
        return;
      }

      setPendingFlow(action === 'downgrade' ? 'downgrade' : 'legacy');

      setPendingPlanChange(planSlug);
    },
    [
      hasActivePremium,
      billing.hasPremiumAccess,
      billing.status,
      billingCurrentPlanSlug,
      collectionCopy?.billingDowngradeBlockedError,
      handleCancelScheduledChange,
      proceedToCheckout,
      scheduledPlanChange,
      showErrorAlert,
    ]
  );

  const handleCancelPlanChange = useCallback(() => {
    if (loadingPlan || scheduleLoading) return;
    setPendingPlanChange(null);
    setPendingFlow(null);
  }, [loadingPlan, scheduleLoading]);

  const handleConfirmPlanChange = useCallback(async () => {
    if (!pendingPlanChange || !billingCurrentPlanSlug || loadingPlan || scheduleLoading) return;

    const planSlug = pendingPlanChange;
    const flow = pendingFlow;

    if (flow === 'downgrade') {
      setAlertModal(null);
      const result = await scheduleDowngrade(planSlug);

      if (!result.ok) {
        if (result.code === 'FEATURE_DISABLED') {
          setPendingFlow('legacy');
          return;
        }
        showErrorAlert(
          resolveSubscriptionClientError(result, subscriptionErrorCopy) ??
            collectionCopy?.billingPlanChangeError ??
            (lang === 'en' ? 'Could not change plan' : 'Не удалось изменить тариф')
        );
        return;
      }

      window.dispatchEvent(new CustomEvent(ARCHIVE_CHANGED_EVENT));
      await refetch();
      setPendingPlanChange(null);
      setPendingFlow(null);
      return;
    }

    const upgradeAction = resolvePlanChangeAction({
      currentPlanSlug: billingCurrentPlanSlug,
      targetPlanSlug: planSlug,
      billingStatus: billing.status,
      hasPremiumAccess: billing.hasPremiumAccess || hasActivePremium,
    });

    setPendingPlanChange(null);
    setPendingFlow(null);
    void proceedToCheckout(planSlug, upgradeAction === 'upgrade' ? 'upgrade' : undefined);
  }, [
    billing.status,
    billing.hasPremiumAccess,
    billingCurrentPlanSlug,
    collectionCopy?.billingPlanChangeError,
    hasActivePremium,
    lang,
    loadingPlan,
    pendingFlow,
    pendingPlanChange,
    proceedToCheckout,
    refetch,
    scheduleDowngrade,
    scheduleLoading,
    showErrorAlert,
    subscriptionErrorCopy,
  ]);

  const effectiveDateLabel = formatEffectiveDate(billing.expiresAt, lang);
  const confirmLoading = Boolean(
    pendingPlanChange && (loadingPlan === pendingPlanChange || scheduleLoading)
  );

  return (
    <>
      <LocalModal
        dialogRef={dialogRef}
        className="subscription-plan-modal"
        aria-labelledby="subscription-plan-modal-title"
        onClose={onClose}
      >
        <div className="subscription-plan-modal__card">
          <header className="subscription-plan-modal__header">
            <div className="subscription-plan-modal__heading">
              <h2 id="subscription-plan-modal-title" className="subscription-plan-modal__title">
                {title}
              </h2>
              <p className="subscription-plan-modal__subtitle">{subtitle}</p>
            </div>
            <button
              type="button"
              className="subscription-plan-modal__close"
              aria-label={closeLabel}
              onClick={() => onClose()}
            >
              <ModalCloseIcon />
            </button>
          </header>

          <div className="subscription-plan-modal__body">
            {scheduledPlanChange && scheduledEffectiveDateLabel ? (
              <SubscriptionPlanScheduledBanner
                targetPlanSlug={scheduledPlanChange.targetPlanSlug}
                effectiveDateLabel={scheduledEffectiveDateLabel}
                titleTemplate={scheduledBannerTitleTemplate}
                bodyTemplate={scheduledBannerBodyTemplate}
                detailsLabel={scheduledBannerDetailsLabel}
                onDetails={() => setScheduledDetailsOpen(true)}
              />
            ) : null}

            <div className="subscription-plan-modal__plans" role="list">
              {SUBSCRIPTION_PLAN_SLUGS.map((planSlug) => (
                <SubscriptionPlanCard
                  key={planSlug}
                  planSlug={planSlug}
                  currentPlanSlug={currentPlanSlug}
                  scheduledTargetPlanSlug={scheduledPlanChange?.targetPlanSlug ?? null}
                  isPremium={hasActivePremium}
                  lang={lang}
                  loadingPlan={
                    loadingPlan ??
                    (scheduleLoading && scheduledPlanChange
                      ? scheduledPlanChange.targetPlanSlug
                      : null)
                  }
                  onSelect={(slug) => void handleSelectPlan(slug)}
                />
              ))}
            </div>

            <SubscriptionPlanModalInfoFooter lang={lang} ui={ui} />

            {emailBlocked ? (
              <p className="subscription-plan-modal__error" role="status">
                {emailCopy.restrictedPremium ??
                  (lang === 'en'
                    ? 'Verify your email to start support'
                    : 'Подтвердите email, чтобы начать поддержку')}
              </p>
            ) : null}
          </div>
        </div>
      </LocalModal>

      {pendingPlanChange && billingCurrentPlanSlug && pendingFlow === 'downgrade' ? (
        <ScheduleDowngradeConfirmModal
          isOpen
          currentPlanSlug={billingCurrentPlanSlug}
          targetPlanSlug={pendingPlanChange}
          effectiveDateLabel={effectiveDateLabel}
          loading={confirmLoading}
          onCancel={handleCancelPlanChange}
          onConfirm={() => void handleConfirmPlanChange()}
        />
      ) : null}

      {pendingPlanChange && billingCurrentPlanSlug && pendingFlow === 'legacy' ? (
        <SubscriptionPlanChangeConfirmModal
          isOpen
          currentPlanSlug={billingCurrentPlanSlug}
          targetPlanSlug={pendingPlanChange}
          loading={confirmLoading}
          onCancel={handleCancelPlanChange}
          onConfirm={() => void handleConfirmPlanChange()}
        />
      ) : null}

      {scheduledPlanChange && currentPlanSlug && scheduledDetailsOpen ? (
        <ScheduledPlanChangeDetailsModal
          isOpen
          currentPlanSlug={currentPlanSlug}
          targetPlanSlug={scheduledPlanChange.targetPlanSlug}
          effectiveDateLabel={scheduledEffectiveDateLabel}
          onClose={() => setScheduledDetailsOpen(false)}
        />
      ) : null}

      {alertModal ? (
        <AlertModal
          isOpen
          variant="error"
          title={alertModalTitle}
          message={alertModal.message}
          buttonText={alertModalButtonText}
          closeLabel={closeLabel}
          onClose={() => setAlertModal(null)}
        />
      ) : null}
    </>
  );
}
