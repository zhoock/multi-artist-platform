import { Music2, RefreshCw } from 'lucide-react';
import { useMemo } from 'react';

import type { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import {
  DEFAULT_SUBSCRIPTION_PLAN,
  getPlanDefinition,
} from '@shared/lib/payment/subscriptionPlans';

type Props = {
  lang: 'ru' | 'en';
  ui: ReturnType<typeof selectUiDictionaryFirst>;
};

function replaceTemplate(template: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce(
    (result, [key, value]) => result.replaceAll(`{${key}}`, String(value)),
    template
  );
}

export function SubscriptionPlanModalInfoFooter({ lang, ui }: Props) {
  const durationDays = getPlanDefinition(DEFAULT_SUBSCRIPTION_PLAN).durationDays;
  const t = ui?.titles as Record<string, string | undefined> | undefined;

  const copy = useMemo(() => {
    const unlock =
      t?.subscriptionPlanModalInfoUnlock?.trim() ??
      (lang === 'en'
        ? 'Unlock tracks, articles, stems and downloads from artists in your collection.'
        : 'Открывайте треки, статьи, стемы и скачивание альбомов артистов из вашей коллекции.');

    const renewalTemplate =
      t?.subscriptionPlanModalInfoRenewal?.trim() ??
      (lang === 'en'
        ? 'Subscriptions renew automatically every {durationDays} days. Manage or cancel anytime in Dashboard → Subscription.'
        : 'Подписка автоматически продлевается каждые {durationDays} дней. Управляйте подпиской или отменяйте её в любое время в Кабинете → Подписка.');

    return {
      unlock,
      renewal: replaceTemplate(renewalTemplate, { durationDays }),
    };
  }, [durationDays, lang, t]);

  return (
    <footer className="subscription-plan-modal__info-footer">
      <div className="subscription-plan-modal__info-footer-col">
        <Music2
          className="subscription-plan-modal__info-footer-icon"
          size={16}
          strokeWidth={1.75}
          aria-hidden
        />
        <p className="subscription-plan-modal__info-footer-text">{copy.unlock}</p>
      </div>
      <div className="subscription-plan-modal__info-footer-divider" role="separator" aria-hidden />
      <div className="subscription-plan-modal__info-footer-col">
        <RefreshCw
          className="subscription-plan-modal__info-footer-icon"
          size={16}
          strokeWidth={1.75}
          aria-hidden
        />
        <p className="subscription-plan-modal__info-footer-text">{copy.renewal}</p>
      </div>
    </footer>
  );
}
