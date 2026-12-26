import { useMemo, useState } from 'react';
import { Lock as LockIcon } from 'lucide-react';

import { refreshAuthSession, resendVerificationEmail } from '@shared/lib/auth';
import { useAuthSessionUser } from '@shared/lib/hooks/useAuthSessionUser';
import { DashboardEmptyState } from '@shared/ui/dashboard';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

import type { EmailVerificationOnboardingContext } from './EmailVerificationOnboarding.types';
import { getEmailVerificationOnboardingBody } from './getEmailVerificationOnboardingBody';
import { useEmailVerificationCopy } from './useEmailVerificationCopy';
import { useResendCooldown } from './useResendCooldown';
import { resolveVerificationEmailSend } from './resolveVerificationEmailSendResult';

type EmailVerificationOnboardingProps = {
  context: EmailVerificationOnboardingContext;
};

const LOCK_ICON_SIZE = 108;

function formatEmailFootnote(template: string, email: string): string {
  return template.replace('{{email}}', email);
}

export function EmailVerificationOnboarding({ context }: EmailVerificationOnboardingProps) {
  const user = useAuthSessionUser();
  const copy = useEmailVerificationCopy();
  const { remaining, isCoolingDown, startCooldown } = useResendCooldown();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const body = getEmailVerificationOnboardingBody(copy, context);
  const sendLabel = isCoolingDown
    ? `${copy.sendConfirmationEmail} (${remaining}s)`
    : copy.sendConfirmationEmail;

  const description = useMemo(() => {
    const lines = [body];
    if (success) {
      lines.push(`${copy.verificationSentTitle}. ${copy.verificationSentBody}`);
    } else if (error) {
      lines.push(error);
    }
    if (user?.email && !success) {
      lines.push(formatEmailFootnote(copy.emailWillBeSentTo, user.email));
    }
    return lines.join('\n\n');
  }, [
    body,
    copy.emailWillBeSentTo,
    copy.verificationSentBody,
    copy.verificationSentTitle,
    error,
    success,
    user?.email,
  ]);

  const handleSend = async () => {
    if (isCoolingDown || loading || success) return;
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
      void refreshAuthSession();
      return;
    }
    setSuccess(false);
    setError(resolution.message);
  };

  return (
    <div role="region" aria-labelledby="email-onboarding-title">
      <DashboardEmptyState
        variant="tab"
        icon={
          <LockIcon {...dashboardActionIconProps({ size: LOCK_ICON_SIZE, strokeWidth: 1.15 })} />
        }
        title={<span id="email-onboarding-title">{copy.verifyTitle}</span>}
        description={description}
        descriptionMultiline
        primaryAction={{
          label: loading ? copy.submitting : sendLabel,
          onClick: () => void handleSend(),
          disabled: loading || isCoolingDown || success,
          buttonProps: { loading },
        }}
      />
    </div>
  );
}
