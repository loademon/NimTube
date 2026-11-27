/**
 * Rasterizes a DOM subtree to PNG entirely inside the page — no extension,
 * no screen-capture prompt:
 *
 *   clone -> inline <img> sources as data URLs -> SVG <foreignObject> -> canvas
 *
 * The subtree must carry its styling inline (style attributes, no stylesheet
 * classes): the SVG image is rendered in isolation from the document's CSS.
 * Images must be CORS-readable; any that are not are dropped from the output.
 */

/** Mirrors the bits of the app's CSS reset that inline-styled markup relies on. */
const RESET_CSS =
  '*{box-sizing:border-box;margin:0;padding:0;border:0 solid;}' +
  'img,svg{display:block;}' +
  'a{color:inherit;text-decoration:none;}';

export interface RenderToPngOptions {
  /** Layout width in CSS pixels. Defaults to the element's on-screen width. */
  width?: number;
  /** Output pixel density. Defaults to 2 for crisp text. */
  scale?: number;
}

async function toDataUrl(url: string): Promise<string | null> {
  if (url.startsWith('data:')) return url;
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function renderElementToPng(
  source: HTMLElement,
  options: RenderToPngOptions = {}
): Promise<Blob | null> {
  const scale = options.scale ?? 2;
  const width = Math.round(options.width ?? source.getBoundingClientRect().width);
  if (!width) return null;

  const clone = source.cloneNode(true) as HTMLElement;

  // Live players cannot be serialized; the poster markup underneath them stays.
  clone.querySelectorAll('video, iframe, [data-snapshot-ignore]').forEach((node) => node.remove());

  await Promise.all(
    Array.from(clone.querySelectorAll('img')).map(async (img) => {
      const src = img.getAttribute('src');
      img.removeAttribute('srcset');
      img.removeAttribute('loading');
      const dataUrl = src ? await toDataUrl(src) : null;
      if (dataUrl) {
        img.setAttribute('src', dataUrl);
      } else {
        img.remove();
      }
    })
  );

  // Lay the clone out off-screen at the export width to learn its height.
  const stage = document.createElement('div');
  stage.style.cssText = `position:fixed;left:-100000px;top:0;width:${width}px;pointer-events:none;`;
  stage.appendChild(clone);
  document.body.appendChild(stage);
  let height = 0;
  try {
    height = Math.ceil(clone.getBoundingClientRect().height);
  } finally {
    stage.remove();
  }
  if (!height) return null;

  const xhtml = new XMLSerializer()
    .serializeToString(clone)
    // Characters that are not legal in XML would make the whole image fail to parse.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;">` +
    `<style>${RESET_CSS}</style>${xhtml}</div></foreignObject></svg>`;

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Kart görseli oluşturulamadı.'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  return new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}
