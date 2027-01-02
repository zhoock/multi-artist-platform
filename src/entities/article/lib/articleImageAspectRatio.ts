export function toAspectRatioStyle(width?: number, height?: number): string | null {
  if (!width || !height || width <= 0 || height <= 0) {
    return null;
  }
  return `${width} / ${height}`;
}
