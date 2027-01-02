export type ImageIntrinsicSize = {
  width: number;
  height: number;
};

export function readImageFileIntrinsicSize(file: File): Promise<ImageIntrinsicSize> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      cleanup();
      if (width > 0 && height > 0) {
        resolve({ width, height });
      } else {
        reject(new Error('Image has no intrinsic size'));
      }
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('Failed to read image file dimensions'));
    };

    img.src = objectUrl;
  });
}
