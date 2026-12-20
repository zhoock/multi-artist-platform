import { Link } from 'react-router-dom';
import { ExternalLink as ExternalLinkIcon } from 'lucide-react';

import type { CopyrightReportContextPayload } from '../lib/useCopyrightReportContext';
import type { CopyrightReportContentType } from '../lib/copyrightReportParams';

type CopyrightReportContentCardProps = {
  contentLabel: string;
  contentTypeLabel: string;
  contentPath: string;
  openContentLabel: string;
  titleLine: string;
  artistLine: string;
  context: CopyrightReportContextPayload;
  contentType: CopyrightReportContentType;
};

export function CopyrightReportContentCard({
  contentLabel,
  contentPath,
  openContentLabel,
  titleLine,
  artistLine,
  context,
}: CopyrightReportContentCardProps) {
  return (
    <section className="copyright-report-modal__content-card" aria-label={contentLabel}>
      <div className="copyright-report-modal__content-card-inner">
        <div
          className="copyright-report-modal__content-cover-wrap"
          aria-hidden={!context.coverImageUrl}
        >
          {context.coverImageUrl ? (
            <img
              className="copyright-report-modal__content-cover"
              src={context.coverImageUrl}
              alt=""
              width={79}
              height={79}
              loading="lazy"
              decoding="async"
            />
          ) : (
            <div className="copyright-report-modal__content-cover copyright-report-modal__content-cover--placeholder" />
          )}
        </div>
        <div className="copyright-report-modal__content-meta">
          <div className="copyright-report-modal__content-title">{titleLine}</div>
          <div className="copyright-report-modal__content-subtitle">{artistLine}</div>
        </div>
        <Link
          className="copyright-report-modal__content-open"
          to={contentPath}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLinkIcon size={18} aria-hidden />
          <span className="visually-hidden">{openContentLabel}</span>
        </Link>
      </div>
    </section>
  );
}
