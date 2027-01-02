import clsx from 'clsx';
import { useCallback, useEffect, useRef, useState } from 'react';

import { toAspectRatioStyle } from '../lib/articleImageAspectRatio';

import '@shared/ui/skeleton/skeleton.scss';
import './ArticleDetailFigure.scss';

type ArticleInlineImageProps = {
  src: string | undefined;
  alt: string;
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  priority?: boolean;
  className?: string;
};

export function ArticleInlineImage({
  src,
  alt,
  intrinsicWidth,
  intrinsicHeight,
  priority = false,
  className,
}: ArticleInlineImageProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const aspectRatio = toAspectRatioStyle(intrinsicWidth, intrinsicHeight);
  const hasReservedLayout = aspectRatio !== null;
  const [visible, setVisible] = useState(false);

  const markVisible = useCallback(() => {
    setVisible(true);
  }, []);

  useEffect(() => {
    setVisible(false);
  }, [src]);

  useEffect(() => {
    const img = imgRef.current;
    if (!src || !img?.complete || img.naturalWidth <= 0) return;
    markVisible();
  }, [markVisible, src]);

  if (!src) {
    return null;
  }

  if (!hasReservedLayout) {
    return (
      <img
        className={clsx('article-detail-figure__img article-detail-figure__img--legacy', className)}
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
      />
    );
  }

  return (
    <div className={clsx('article-detail-figure__frame', className)} style={{ aspectRatio }}>
      {!visible ? (
        <span className="skeleton article-detail-figure__placeholder" aria-hidden="true" />
      ) : null}
      <img
        ref={imgRef}
        className={clsx(
          'article-detail-figure__img',
          visible && 'article-detail-figure__img--visible'
        )}
        src={src}
        alt={alt}
        width={intrinsicWidth}
        height={intrinsicHeight}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
        onLoad={markVisible}
        onError={markVisible}
      />
    </div>
  );
}
