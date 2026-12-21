import { ArrowUpRight as ArrowUpRightIcon } from 'lucide-react';
import { EXTERNAL_LINK_TARGET_ATTRS } from '@shared/lib/externalLinkTarget';
import { dashboardActionIconProps } from '@shared/ui/icons/dashboardActionIcon';

type GetButtonProps = {
  buttonClass: string;
  buttonUrl: string | undefined;
  buttonText: string;
  /** Top-right external-link cue on aggregator tiles (not Buy Album). */
  showExternalLinkIcon?: boolean;
};

export function GetButton({
  buttonClass,
  buttonUrl,
  buttonText,
  showExternalLinkIcon = false,
}: GetButtonProps) {
  if (!buttonUrl) return null;

  return (
    <li className="service-buttons__list-item">
      <a
        className={`service-buttons__link ${buttonClass}`}
        href={buttonUrl}
        {...EXTERNAL_LINK_TARGET_ATTRS}
      >
        <span className="visually-hidden">{buttonText}</span>
        {showExternalLinkIcon ? (
          <ArrowUpRightIcon
            className="service-buttons__external-link-icon"
            {...dashboardActionIconProps({ size: 14 })}
          />
        ) : null}
      </a>
    </li>
  );
}

export default GetButton;
