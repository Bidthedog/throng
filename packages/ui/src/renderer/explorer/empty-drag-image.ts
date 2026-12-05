/**
 * `react-dnd-html5-backend`'s `getEmptyImage`, without a `data:` URI.
 *
 * react-arborist hands every tree row's drag preview `getEmptyImage()`, and the library's own version builds a 1×1
 * transparent GIF from a `data:image/gif` URI, which the renderer CSP's `img-src` blocks (a console error each time
 * the tree mounts). `vite.config.ts` (`emptyDragImageFromBlob`) points the library's `./getEmptyImage.js` here.
 *
 * Same image, same contract (one shared element), loaded from a `blob:` URL, which `img-src` allows. The tree drags
 * through its own pointer backend (`tree-pointer-backend.ts`), which never shows a drag preview, so the image only
 * has to load without an error.
 */

/** The 1×1 transparent GIF the library inlines as base64. */
const TRANSPARENT_GIF = Uint8Array.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 0, 0, 0, 33, 249, 4, 1, 10, 0, 1, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 76, 1, 0,
  59,
]);

let emptyImage: HTMLImageElement | undefined;

/** One transparent image for every caller, created on first use. Its object URL lives as long as the window. */
export function getEmptyImage(): HTMLImageElement {
  if (!emptyImage) {
    emptyImage = new Image();
    emptyImage.src = URL.createObjectURL(new Blob([TRANSPARENT_GIF], { type: 'image/gif' }));
  }
  return emptyImage;
}
