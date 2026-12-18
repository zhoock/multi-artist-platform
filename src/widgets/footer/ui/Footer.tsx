import { memo } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '@app/providers/lang';
import { useAppSelector } from '@shared/lib/hooks/useAppSelector';
import { selectUiDictionaryFirst } from '@shared/model/uiDictionary';
import { buildSupportMailtoHref } from '@shared/lib/supportEmail';
import { platformDisplayName } from '@shared/constants/platformBranding';
import { buildLocalizedPublicPath } from '@shared/lib/i18n/routeLang';
import { buildHelpHomePath } from '@shared/lib/seo/publicPagePaths';
import './style.scss';

const supportLink = (label: string) => <a href={buildSupportMailtoHref()}>{label}</a>;

function FooterComponent() {
  const { lang } = useLang();
  const ui = useAppSelector((state) => selectUiDictionaryFirst(state, lang));

  return (
    <footer role="contentinfo" className="footer extra-background">
      <div className="wrapper">
        <ul className="copyright-list">
          <li className="copyright-list__item">
            <small>
              <span>© 2026 {platformDisplayName(lang)}</span>
            </small>
          </li>
          <li>
            <small>{supportLink(ui?.titles?.support ?? 'Поддержка')}</small>
          </li>
          <li>
            <small>
              <Link to={buildHelpHomePath(lang)}>{ui?.links?.helpCenter ?? 'Help center'}</Link>
            </small>
          </li>
          <li>
            <small>
              <Link to={buildLocalizedPublicPath(lang, '/offer')}>
                {ui?.links?.publicOffer ?? 'Публичная оферта'}
              </Link>
            </small>
          </li>
        </ul>
      </div>
    </footer>
  );
}

export const Footer = memo(FooterComponent);
export default Footer;
