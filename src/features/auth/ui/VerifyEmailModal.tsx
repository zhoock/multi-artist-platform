import { useState, useRef } from 'react';
import { Mail as MailIcon } from 'lucide-react';
import { Popup, PopupCloseButton } from '@shared/ui/popup';
import { refreshAuthSession, resendVerificationEmail } from '@shared/lib/auth';
import { useAuthSessionUser } from '@shared/lib/hooks/useAuthSessionUser';
import {
  useEmailVerificationCopy,
  useResendCooldown,
  resolveVerificationEmailSend,
} from '@shared/lib/emailVerification';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { DashboardButton } from '@shared/ui/dashboard';
import { ChangeEmailModal } from './ChangeEmailModal';
import './VerifyEmailModal.style.scss';

interface VerifyEmailModalProps {
  isOpen: boolean;
  onContinueLater: () => void;
  onClose?: () => void;
}

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="m5 12 5 5L20 7"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function VerifyEmailModal({ isOpen, onContinueLater, onClose }: VerifyEmailModalProps) {
  const user = useAuthSessionUser();
  const copy = useEmailVerificationCopy();
  const { remaining, isCoolingDown, startCooldown } = useResendCooldown();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [showChangeEmail, setShowChangeEmail] = useState(false);
  const requestCloseRef = useRef<(() => void) | null>(null);

  const handleDismiss = onClose ?? onContinueLater;

  const handleResend = async () => {
    if (isCoolingDown || loading) return;
    setLoading(true);
    setError(null);
    const result = await resendVerificationEmail();
    setLoading(false);
    const resolution = resolveVerificationEmailSend(result, copy, startCooldown);
    if (resolution.kind === 'success') {
      setSuccess(true);
      return;
    }
    if (resolution.kind === 'already-verified') {
      // Sync auth state — the parent will hide the modal once user.isEmailVerified flips.
      void refreshAuthSession();
      requestCloseRef.current?.();
      return;
    }
    setError(resolution.message);
  };

  const resendLabel = isCoolingDown ? `${copy.resendEmail} (${remaining}s)` : copy.resendEmail;

  if (showChangeEmail) {
    return (
      <ChangeEmailModal
        isOpen={isOpen}
        onBack={() => setShowChangeEmail(false)}
        onClose={handleDismiss}
      />
    );
  }

  return (
    <Popup
      isActive={isOpen}
      onClose={handleDismiss}
      closeBlocked={loading}
      requestCloseRef={requestCloseRef}
      bgColor="rgba(var(--deep-black-rgb) / 95%)"
    >
      <div className="verify-email-modal">
        <div className="verify-email-modal__container">
          <div className="verify-email-modal__header">
            <div className="verify-email-modal__title-row">
              <span className="verify-email-modal__icon" aria-hidden="true">
                <MailIcon {...dashboardActionIconProps({ size: 22, strokeWidth: 1.75 })} />
              </span>
              <h2 className="verify-email-modal__title">{copy.verifyTitle}</h2>
            </div>
            <PopupCloseButton
              className="verify-email-modal__close"
              disabled={loading}
              aria-label={copy.close}
            >
              <ModalCloseIcon />
            </PopupCloseButton>
          </div>

          <div className="verify-email-modal__body">
            <p className="verify-email-modal__message">{copy.verifyBody}</p>
            {user?.email ? <p className="verify-email-modal__email">{user.email}</p> : null}
            {success ? (
              <div className="verify-email-modal__success" role="status" aria-live="polite">
                <span className="verify-email-modal__success-icon" aria-hidden="true">
                  <CheckIcon />
                </span>
                <div className="verify-email-modal__success-copy">
                  <p className="verify-email-modal__success-title">{copy.verificationSentTitle}</p>
                  <p className="verify-email-modal__success-body">{copy.verificationSentBody}</p>
                </div>
              </div>
            ) : null}
            {error ? (
              <div className="verify-email-modal__error" role="alert">
                {error}
              </div>
            ) : null}

            <div className="verify-email-modal__actions">
              <DashboardButton
                type="button"
                variant="outline"
                className="verify-email-modal__action"
                onClick={() => setShowChangeEmail(true)}
                disabled={loading}
              >
                {copy.changeEmail}
              </DashboardButton>
              <DashboardButton
                type="button"
                variant="primary"
                className="verify-email-modal__action"
                onClick={handleResend}
                disabled={loading || isCoolingDown}
                loading={loading}
              >
                {loading ? copy.submitting : resendLabel}
              </DashboardButton>
            </div>

            <PopupCloseButton type="button" className="verify-email-modal__footer-link">
              {copy.continueLater}
            </PopupCloseButton>
          </div>
        </div>
      </div>
    </Popup>
  );
}
