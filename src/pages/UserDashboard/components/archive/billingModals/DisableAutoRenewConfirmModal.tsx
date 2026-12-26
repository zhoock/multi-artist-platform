import { useMemo, type ReactNode } from 'react';
import { Calendar } from 'lucide-react';

import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';

import {
  BillingModalInfoCard,
  BillingModalInfoText,
  BillingModalIntro,
  BillingModalShell,
} from './BillingModalShell';

export type DisableAutoRenewConfirmModalProps = {
  isOpen: boolean;
  nextChargeAt?: string | null;
  expiresAt?: string | null;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

function formatPeriodEndDate(iso: string, lang: 'ru' | 'en'): string | null {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;

    return date.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

function renderUntilDateLine(template: string, date: string): ReactNode {
  const parts = template.split('{date}');

  if (parts.length === 1) {
    return template;
  }

  return parts.map((part, index) =>
    part ? <span key={`text-${index}`}>{part}</span> : <span key={`date-${index}`}>{date}</span>
  );
}

export function DisableAutoRenewConfirmModal({
  isOpen,
  nextChargeAt,
  expiresAt,
  loading = false,
  onCancel,
  onConfirm,
}: DisableAutoRenewConfirmModalProps) {
  const { lang } = useLang() as { lang: 'ru' | 'en' };
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const t = ui?.dashboard?.collection;

  const copy = useMemo(
    () => ({
      title: t?.billingDisableAutoRenewTitle ?? 'Отключить автопродление?',
      intro: t?.billingDisableAutoRenewIntro ?? 'Новые списания больше не будут выполняться.',
      accessTitle: t?.billingDisableAutoRenewAccessTitle ?? 'Доступ сохранится до конца периода',
      accessUntilDate: t?.billingDisableAutoRenewAccessBodyAbsolute ?? 'До {date}',
      confirm: t?.billingDisableAutoRenewConfirm ?? 'Отключить автопродление',
      cancel: ui?.buttons?.cancel ?? (lang === 'en' ? 'Cancel' : 'Отмена'),
      close: ui?.buttons?.articleLockedDialogClose ?? (lang === 'en' ? 'Close' : 'Закрыть'),
    }),
    [lang, t, ui?.buttons?.articleLockedDialogClose, ui?.buttons?.cancel]
  );

  const accessUntilLine = useMemo(() => {
    const targetIso = expiresAt ?? nextChargeAt;
    if (!targetIso) return '—';

    const formatted = formatPeriodEndDate(targetIso, lang);
    if (!formatted) return '—';

    return renderUntilDateLine(copy.accessUntilDate, formatted);
  }, [copy.accessUntilDate, expiresAt, lang, nextChargeAt]);

  return (
    <BillingModalShell
      isOpen={isOpen}
      titleId="billing-disable-autorenew-title"
      title={copy.title}
      closeLabel={copy.close}
      loading={loading}
      onClose={onCancel}
      cancelLabel={copy.cancel}
      confirmLabel={copy.confirm}
      onConfirm={onConfirm}
    >
      <BillingModalIntro>{copy.intro}</BillingModalIntro>

      <BillingModalInfoCard icon={Calendar} title={copy.accessTitle}>
        <BillingModalInfoText>{accessUntilLine}</BillingModalInfoText>
      </BillingModalInfoCard>
    </BillingModalShell>
  );
}
