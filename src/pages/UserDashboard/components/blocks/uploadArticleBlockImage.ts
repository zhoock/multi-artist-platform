import { uploadFile } from '@shared/api/storage';
import { readImageFileIntrinsicSize } from '@shared/lib/media/readImageFileIntrinsicSize';
import { sanitizeFileName } from '@shared/lib/sanitizeFileName';
import { uniqueUploadFileSuffix } from '@shared/lib/uniqueUploadFileSuffix';

export type ArticleBlockImageUploadResult = {
  imageKey: string;
  width: number;
  height: number;
};

export async function uploadArticleBlockImage(
  file: File
): Promise<ArticleBlockImageUploadResult | null> {
  const fileExtension = file.name.split('.').pop() || 'jpg';
  const baseFileName = file.name.replace(/\.[^/.]+$/, '');
  const rawFileName = `article_${uniqueUploadFileSuffix()}_${baseFileName}.${fileExtension}`;
  // upload-file stores sanitizeFileName(rawFileName). Persist that object key, not the raw photo name.
  const imageKey = sanitizeFileName(rawFileName);

  const [url, intrinsic] = await Promise.all([
    uploadFile({
      file,
      category: 'articles',
      fileName: imageKey,
    }),
    readImageFileIntrinsicSize(file),
  ]);

  if (!url) {
    return null;
  }

  return {
    imageKey,
    width: intrinsic.width,
    height: intrinsic.height,
  };
}
