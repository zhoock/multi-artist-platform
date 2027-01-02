import './ArticleDetailFigure.scss';
import { ArticleInlineImage } from './ArticleInlineImage';

type ArticleDetailFigureProps = {
  src: string | undefined;
  alt: string;
  caption?: string;
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  priority?: boolean;
};

export function ArticleDetailFigure({
  src,
  alt,
  caption,
  intrinsicWidth,
  intrinsicHeight,
  priority = false,
}: ArticleDetailFigureProps) {
  if (!src) {
    return null;
  }

  return (
    <figure className="article-detail-figure">
      <ArticleInlineImage
        src={src}
        alt={alt}
        priority={priority}
        intrinsicWidth={intrinsicWidth}
        intrinsicHeight={intrinsicHeight}
      />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
