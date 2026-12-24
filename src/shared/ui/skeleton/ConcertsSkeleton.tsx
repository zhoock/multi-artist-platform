import './ConcertsSkeleton.scss';

type ConcertsSkeletonProps = {
  count?: number;
};

export function ConcertsSkeleton({ count = 3 }: ConcertsSkeletonProps) {
  return (
    <div className="concerts-skeleton" aria-hidden>
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="concerts-skeleton__card">
          <div className="concerts-skeleton__row">
            <div className="skeleton skeleton--text concerts-skeleton__date" />
            <div className="concerts-skeleton__place">
              <div className="skeleton skeleton--text concerts-skeleton__city" />
              <div className="skeleton skeleton--text concerts-skeleton__venue" />
            </div>
            <div className="skeleton skeleton--text concerts-skeleton__time" />
            <div className="skeleton skeleton--button concerts-skeleton__action" />
          </div>
        </div>
      ))}
    </div>
  );
}
