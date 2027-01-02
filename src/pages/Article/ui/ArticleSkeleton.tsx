import '@entities/article/ui/style.scss';
import '@shared/ui/contextNav/contextNav.scss';
import '@shared/ui/skeleton/skeleton.scss';
import './ArticleSkeleton.scss';

const BODY_LINE_COUNT = 5;

export function ArticleSkeleton() {
  return (
    <div className="article-skeleton" aria-busy="true" aria-label="Загрузка статьи">
      <span className="skeleton article-skeleton__date" />
      <span className="skeleton article-skeleton__title" />
      <div className="article-skeleton__body" aria-hidden="true">
        {Array.from({ length: BODY_LINE_COUNT }, (_, index) => (
          <span
            key={index}
            className={[
              'skeleton article-skeleton__line',
              index === BODY_LINE_COUNT - 1 ? 'article-skeleton__line--short' : null,
            ]
              .filter(Boolean)
              .join(' ')}
          />
        ))}
      </div>
    </div>
  );
}

/** Полная оболочка страницы статьи (lazy route / Suspense). */
export function ArticlePageSkeleton() {
  return (
    <section className="article main-background" aria-label="Блок со статьёй">
      <div className="wrapper article-page-skeleton-shell">
        <nav className="context-nav" aria-hidden="true">
          <span className="skeleton skeleton--context-nav" />
        </nav>
        <ArticleSkeleton />
      </div>
    </section>
  );
}
