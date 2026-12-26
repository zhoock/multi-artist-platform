import { type RefObject } from 'react';

import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { usePremiumSubscription } from '@features/premiumSubscription';
import { LocalModal } from '@shared/ui/localModal';

import type { CloseArchiveAccessModalOptions } from './archiveAccessModalContext';
import { SubscriptionPlanPicker } from './SubscriptionPlanPicker';
import { useSubscriptionPlanModalPresentation } from './useSubscriptionPlanModalPresentation';

import './archiveAccessModal.style.scss';

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  onClose: (options?: CloseArchiveAccessModalOptions) => void;
};

export function ArchiveAccessModalView({ dialogRef, onClose }: Props) {
  const { lang } = useLang() as { lang: 'ru' | 'en' };
  const { refetch } = usePremiumSubscription();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));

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

  return (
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
          <SubscriptionPlanPicker variant="modal" onCheckoutClose={onClose} />
        </div>
      </div>
    </LocalModal>
  );
}
