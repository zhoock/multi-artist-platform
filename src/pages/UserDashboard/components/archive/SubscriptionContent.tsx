import clsx from 'clsx';

import { AlertModal } from '@shared/ui/alertModal';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { DashboardBackButton } from '@shared/ui/dashboard';
import { shouldShowSubscriptionCheckoutPlans } from '@features/premiumSubscription';
import { SubscriptionPlanPicker } from '@shared/lib/archiveAccessModal/SubscriptionPlanPicker';

import {
  DisableAutoRenewConfirmModal,
  EnableAutoRenewConfirmModal,
  RebindPaymentMethodModal,
  UnlinkPaymentMethodConfirmModal,
} from './billingModals';
import { CollectionBillingSummary } from './CollectionBillingSummary';
import { useSubscriptionTabController } from './useSubscriptionTabController';

import './billingModals/billingModals.scss';
import './CollectionBillingSummary.scss';
import './SubscriptionContent.scss';

type Props = {
  active: boolean;
  onContentReady?: () => void;
  onContentBusy?: () => void;
  onMountPinChange?: (pinned: boolean) => void;
};

export function SubscriptionContent({
  active,
  onContentReady,
  onContentBusy,
  onMountPinChange,
}: Props) {
  const controller = useSubscriptionTabController({
    active,
    onContentReady,
    onContentBusy,
    onMountPinChange,
  });

  const {
    lang,
    billing,
    billingScreen,
    billingOverlays,
    billingCopy,
    billingChargeLabel,
    planSlug,
    slotsUsed,
    autoRenewModal,
    setAutoRenewModal,
    unlinkModalOpen,
    setUnlinkModalOpen,
    unlinkModalError,
    setUnlinkModalError,
    renewLoading,
    autoRenewPatchLoading,
    autoRenewModalLoading,
    autoRenewActionsEnabled,
    alertModalMessage,
    setAlertModalMessage,
    alertModalTitle,
    alertModalCloseLabel,
    shouldBlockShell,
    handleBillingBannerAction,
    handleRenewCurrentPlan,
    handleConfirmAutoRenewPatch,
    handleConfirmAutoRenewRebind,
    handleOpenChangePaymentMethod,
    handleOpenUnlinkPaymentMethod,
    handleConfirmUnlinkPaymentMethod,
    handleDisableAutoRenew,
    handleChangePlan,
    handleUpgradePlan,
    handleCancelScheduledDowngrade,
    checkoutPlansOpen,
    handleCloseCheckoutPlans,
  } = controller;

  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const subscriptionBackLabel =
    ui?.dashboard?.collection?.billingBackToSubscription ??
    (lang === 'en' ? 'Back to subscription' : 'Назад к подписке');

  const errorAlertModal = alertModalMessage ? (
    <AlertModal
      isOpen
      title={alertModalTitle}
      message={alertModalMessage}
      variant="error"
      closeLabel={alertModalCloseLabel}
      onClose={() => setAlertModalMessage(null)}
    />
  ) : null;

  if (shouldBlockShell) {
    return errorAlertModal;
  }

  const showEmbeddedCheckoutPlans =
    shouldShowSubscriptionCheckoutPlans(billingScreen) || checkoutPlansOpen;

  if (showEmbeddedCheckoutPlans) {
    const plansTabClass =
      billingScreen === 'EXPIRED' ? 'subscription__tab--expired' : 'subscription__tab--plans';
    const showCheckoutPlansBack =
      checkoutPlansOpen && !shouldShowSubscriptionCheckoutPlans(billingScreen);

    return (
      <>
        <section className={clsx('subscription__tab', plansTabClass)}>
          <div className="user-dashboard__section">
            <div className="user-dashboard__albums-list">
              {showCheckoutPlansBack ? (
                <header className="collection__gift-header">
                  <DashboardBackButton onClick={handleCloseCheckoutPlans}>
                    {subscriptionBackLabel}
                  </DashboardBackButton>
                </header>
              ) : null}
              <SubscriptionPlanPicker variant="embedded" />
            </div>
          </div>
        </section>
        {errorAlertModal}
      </>
    );
  }

  return (
    <>
      <DisableAutoRenewConfirmModal
        isOpen={autoRenewModal === 'disable'}
        nextChargeAt={billing.nextChargeAt}
        expiresAt={billing.expiresAt}
        loading={autoRenewModalLoading}
        onCancel={() => setAutoRenewModal(null)}
        onConfirm={() => void handleConfirmAutoRenewPatch()}
      />

      <EnableAutoRenewConfirmModal
        isOpen={autoRenewModal === 'enable'}
        planSlug={planSlug}
        chargeDateLabel={billingChargeLabel}
        nextChargeAt={billing.nextChargeAt}
        paymentMethodTitle={billing.paymentMethodTitle}
        loading={autoRenewModalLoading}
        onCancel={() => setAutoRenewModal(null)}
        onConfirm={() => void handleConfirmAutoRenewPatch()}
        onChangePaymentMethod={() => setAutoRenewModal('enable-rebind')}
      />

      <RebindPaymentMethodModal
        isOpen={autoRenewModal === 'enable-rebind' || autoRenewModal === 'rebind'}
        loading={autoRenewModalLoading}
        onCancel={() => setAutoRenewModal(null)}
        onConfirm={() => void handleConfirmAutoRenewRebind()}
      />

      <UnlinkPaymentMethodConfirmModal
        isOpen={unlinkModalOpen}
        paymentMethodTitle={billing.paymentMethodTitle}
        expiresAt={billing.expiresAt}
        showAutoRenewDisableNote={billingScreen === 'ACTIVE' && billing.autoRenewEnabled}
        loading={autoRenewModalLoading}
        errorMessage={unlinkModalError}
        onCancel={() => {
          setUnlinkModalOpen(false);
          setUnlinkModalError(null);
        }}
        onConfirm={() => void handleConfirmUnlinkPaymentMethod()}
      />

      <section
        className={clsx('subscription__tab', `subscription__tab--${billingScreen.toLowerCase()}`)}
      >
        <div className="user-dashboard__section">
          <div className="user-dashboard__albums-list">
            <CollectionBillingSummary
              screen={billingScreen}
              billing={billing}
              overlays={billingOverlays}
              slotsUsed={slotsUsed}
              lang={lang}
              copy={billingCopy}
              showUsageCard={false}
              changePlanLoading={renewLoading}
              bannerActionLoading={renewLoading || autoRenewPatchLoading}
              cancelScheduledDowngradeLoading={autoRenewPatchLoading}
              autoRenewActionsEnabled={autoRenewActionsEnabled}
              onChangePlan={handleChangePlan}
              onBannerAction={() => void handleBillingBannerAction()}
              onRenewCurrentPlan={() => void handleRenewCurrentPlan()}
              onUpgradePlan={handleUpgradePlan}
              onCancelScheduledDowngrade={() => void handleCancelScheduledDowngrade()}
              onDisableAutoRenew={
                autoRenewActionsEnabled && billingScreen === 'ACTIVE' && billing.autoRenewEnabled
                  ? handleDisableAutoRenew
                  : undefined
              }
              onChangePaymentMethod={
                autoRenewActionsEnabled && billing.hasSavedPaymentMethod
                  ? handleOpenChangePaymentMethod
                  : undefined
              }
              onUnlinkPaymentMethod={
                autoRenewActionsEnabled && billing.hasSavedPaymentMethod
                  ? handleOpenUnlinkPaymentMethod
                  : undefined
              }
            />
          </div>
        </div>
      </section>
      {errorAlertModal}
    </>
  );
}
