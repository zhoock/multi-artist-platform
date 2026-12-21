import { useCallback, useId } from 'react';
import { Copy as CopyIcon, ExternalLink as ExternalLinkIcon, Mail as MailIcon } from 'lucide-react';
import { Popup, PopupCloseButton } from '@shared/ui/popup';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import {
  formatManagerTelegramForSettingsDisplay,
  normalizeTelegramContactHref,
} from '@shared/lib/parseTelegramFromSocialLinks';
import { toast } from '@shared/lib/toast/toastApi';
import { DashboardCard } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { TelegramBrandIcon } from './TelegramBrandIcon';
import { ArtistContactManagerOwnerBuilderBlock } from './ArtistContactManagerOwnerBuilderBlock';
import '@features/albumComments/ui/albumComments.scss';
import '@features/userNotifications/ui/userNotificationList.scss';
import '@shared/ui/emptyState/style.scss';
import './ArtistContactManagerModal.scss';

export type ArtistContactManagerModalLabels = {
  title: string;
  description: string;
  telegram: string;
  email: string;
  close: string;
  emailCopied: string;
  openTelegram: string;
  copyEmail: string;
};

type ArtistContactManagerModalProps = {
  isOpen: boolean;
  onClose: () => void;
  telegramUrl: string | null;
  managerEmail: string | null;
  labels: ArtistContactManagerModalLabels;
  /** Owner constructor: setup CTA instead of an empty contact list. */
  showOwnerBuilder?: boolean;
};

export function ArtistContactManagerModal({
  isOpen,
  onClose,
  telegramUrl,
  managerEmail,
  labels,
  showOwnerBuilder = false,
}: ArtistContactManagerModalProps) {
  const titleId = useId();
  const descriptionId = useId();

  const telegramHref = telegramUrl ? normalizeTelegramContactHref(telegramUrl) : null;
  const telegramDisplay =
    telegramUrl && telegramHref ? formatManagerTelegramForSettingsDisplay(telegramUrl) : '';

  const handleCopyEmail = useCallback(async () => {
    const email = managerEmail?.trim();
    if (!email) return;

    try {
      await navigator.clipboard.writeText(email);
      toast.show({ title: labels.emailCopied });
    } catch {
      // Clipboard may be blocked; user can still select the visible address.
    }
  }, [labels.emailCopied, managerEmail]);

  const showTelegram = Boolean(telegramHref && telegramDisplay);
  const showEmail = Boolean(managerEmail?.trim());

  return (
    <Popup isActive={isOpen} onClose={onClose} publicBackdrop aria-labelledby={titleId}>
      <div className="album-comments-fullscreen artist-contact-manager-modal">
        <header className="album-comments-fullscreen__header">
          <div className="album-comments-fullscreen__header-main">
            <div className="album-comments-fullscreen__column">
              <h2 id={titleId} className="album-comments-fullscreen__title">
                {labels.title}
              </h2>
            </div>
          </div>
          <PopupCloseButton
            type="button"
            className="album-comments-fullscreen__close"
            aria-label={labels.close}
          >
            <ModalCloseIcon />
          </PopupCloseButton>
        </header>

        <div className="album-comments-fullscreen__body">
          <div className="album-comments-fullscreen__column">
            {showOwnerBuilder ? (
              <ArtistContactManagerOwnerBuilderBlock />
            ) : (
              <>
                <div className="empty-state empty-state--search-no-results">
                  <p id={descriptionId} className="empty-state__description">
                    {labels.description}
                  </p>
                </div>

                {showTelegram || showEmail ? (
                  <ul
                    className="artist-contact-manager-modal__cards user-notification-list"
                    aria-describedby={descriptionId}
                  >
                    {showTelegram ? (
                      <li>
                        <DashboardCard className="artist-contact-manager-modal__card">
                          <a
                            className="user-notification-list__row artist-contact-manager-modal__row"
                            href={telegramHref ?? undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={labels.openTelegram}
                          >
                            <span className="user-notification-list__row-icon" aria-hidden>
                              <TelegramBrandIcon size={18} />
                            </span>
                            <span className="user-notification-list__row-main">
                              <span className="user-notification-list__row-body">
                                {labels.telegram}
                              </span>
                              <span className="user-notification-list__row-title">
                                {telegramDisplay}
                              </span>
                            </span>
                            <span className="user-notification-list__row-meta" aria-hidden>
                              <ExternalLinkIcon {...dashboardActionIconProps({ size: 16 })} />
                            </span>
                          </a>
                        </DashboardCard>
                      </li>
                    ) : null}

                    {showEmail ? (
                      <li>
                        <DashboardCard className="artist-contact-manager-modal__card">
                          <button
                            type="button"
                            className="user-notification-list__row artist-contact-manager-modal__row"
                            aria-label={labels.copyEmail}
                            onClick={() => {
                              void handleCopyEmail();
                            }}
                          >
                            <span className="user-notification-list__row-icon" aria-hidden>
                              <MailIcon {...dashboardActionIconProps({ size: 18 })} />
                            </span>
                            <span className="user-notification-list__row-main">
                              <span className="user-notification-list__row-body">
                                {labels.email}
                              </span>
                              <span className="user-notification-list__row-title">
                                {managerEmail}
                              </span>
                            </span>
                            <span className="user-notification-list__row-meta" aria-hidden>
                              <CopyIcon {...dashboardActionIconProps({ size: 16 })} />
                            </span>
                          </button>
                        </DashboardCard>
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </Popup>
  );
}
