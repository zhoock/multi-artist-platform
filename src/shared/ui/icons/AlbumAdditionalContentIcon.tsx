import { FileArchive as FileArchiveIcon } from 'lucide-react';

import {
  DASHBOARD_ACTION_ICON_STROKE_WIDTH,
  dashboardActionIconProps,
} from './dashboardActionIcon';

type AlbumAdditionalContentIconProps = {
  className?: string;
  size?: number;
  strokeWidth?: number;
};

/** Album Additional Content (ZIP bundle) — same FileArchive glyph in dashboard and public album track list. */
export function AlbumAdditionalContentIcon({
  className,
  size = 18,
  strokeWidth = DASHBOARD_ACTION_ICON_STROKE_WIDTH,
}: AlbumAdditionalContentIconProps) {
  return (
    <FileArchiveIcon
      {...dashboardActionIconProps({
        size,
        strokeWidth,
        className,
      })}
    />
  );
}
