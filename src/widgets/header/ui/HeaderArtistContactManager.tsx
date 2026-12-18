import { memo, useCallback, useEffect, useState } from 'react';
import { Mail as MailIcon } from 'lucide-react';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import {
  ArtistContactManagerModal,
  buildArtistContactManagerModalLabels,
  usePublicArtistManagerContacts,
} from '@features/artistContactManager';
import './headerNotifications.scss';

type HeaderArtistContactManagerProps = {
  closeWhenSiblingMenuOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function HeaderArtistContactManagerComponent({
  closeWhenSiblingMenuOpen = false,
  onOpenChange,
}: HeaderArtistContactManagerProps) {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));
  const {
    isArtistPage,
    managerContactsResolved,
    hasManagerContacts,
    managerEmail,
    managerTelegramUrl,
  } = usePublicArtistManagerContacts();
  const [modalOpen, setModalOpen] = useState(false);

  const updateOpen = useCallback(
    (next: boolean) => {
      setModalOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange]
  );

  useEffect(() => {
    if (closeWhenSiblingMenuOpen) updateOpen(false);
  }, [closeWhenSiblingMenuOpen, updateOpen]);

  if (
    !isArtistPage ||
    !managerContactsResolved ||
    !hasManagerContacts ||
    (!managerEmail && !managerTelegramUrl)
  ) {
    return null;
  }

  const tooltipCopy =
    ui?.header?.contactManager?.ariaLabel ??
    ui?.artistContactManager?.linkLabel ??
    (lang === 'en' ? 'Contact manager' : 'Контакт менеджера');

  const labels = buildArtistContactManagerModalLabels(ui);

  return (
    <>
      <div className="header__notifications-wrap">
        <button
          type="button"
          className="header__notifications-bell"
          onClick={() => updateOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={modalOpen}
          aria-label={tooltipCopy}
          title={tooltipCopy}
        >
          <MailIcon
            className="header__notifications-bell-icon"
            size={22}
            strokeWidth={2}
            aria-hidden
          />
        </button>
      </div>
      <ArtistContactManagerModal
        isOpen={modalOpen}
        onClose={() => updateOpen(false)}
        telegramUrl={managerTelegramUrl}
        managerEmail={managerEmail}
        labels={labels}
      />
    </>
  );
}

export const HeaderArtistContactManager = memo(HeaderArtistContactManagerComponent);
