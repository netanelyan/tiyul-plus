import { fileNameFromUrl } from './photoCredit';
import { fnv1a } from '../photoMirror';

/** Where the homepage's own copies live, under public/. Made by scripts/home-photos.mjs. */
export const HOME_PHOTO_DIR = '/home/photos';

/**
 * The homepage's own copy of a catalog photo: WebP at 640 and 1280, so its large crops are
 * sharp without sending a phone half a megabyte of JPEG each. The catalog URL stays the
 * identity of the photo (credits are looked up by it), so swap only when rendering.
 */
export function homePhoto(url: string | undefined): string | undefined {
  const file = fileNameFromUrl(url);
  return file ? `${HOME_PHOTO_DIR}/${fnv1a(file)}-1280.webp` : url;
}
