import React from 'react';
import '@shared/ui/skeleton/skeleton.scss';

export function ArticleSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="skeleton skeleton--text skeleton--title" />
      <div className="skeleton skeleton--text" />
      <div className="skeleton skeleton--text" />
      <div className="skeleton skeleton--text skeleton--title" />
    </div>
  );
}
