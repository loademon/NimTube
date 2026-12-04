/**
 * Longest title part of a file name, in user-perceived characters. Windows caps a
 * file name at 255 UTF-16 units and, by default, the whole path at 260, so a name
 * built from a full tweet or post text has to be cut well short of that. (Chrome's
 * save picker rejects an over-long name with a misleading "this folder contains
 * system files" dialog.)
 */
const MAX_TITLE_LENGTH = 120;
/** ext4 and most other Unix file systems cap a name at 255 bytes, not characters. */
const MAX_NAME_BYTES = 240;
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function splitGraphemes(text: string): string[] {
  const Segmenter = (Intl as any).Segmenter;
  if (typeof Segmenter === 'function') {
    return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s: any) => s.segment);
  }
  return Array.from(text);
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Makes a string safe to use as a file name on Windows, macOS and Linux:
 * forbidden and invisible characters are removed, and an over-long title is cut
 * at a word boundary while its trailing "[1080p]"-style tag and its extension
 * are kept. Safe to apply more than once.
 */
export function sanitizeFilename(filename: string): string {
  let name = filename
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1F\x7F]/g, '_')
    // Zero-width spaces and bidirectional controls. The joiners U+200C / U+200D stay:
    // emoji sequences and some scripts need them.
    .replace(/[​‎‏‪-‮⁠-⁩﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Set aside the parts that must survive truncation.
  let ext = '';
  const extMatch = name.match(/\.[A-Za-z0-9]{1,5}$/);
  if (extMatch) {
    ext = extMatch[0];
    name = name.slice(0, -ext.length);
  }
  let tag = '';
  const tagMatch = name.match(/\s*\[[^[\]]{1,40}\]$/);
  if (tagMatch) {
    tag = ` ${tagMatch[0].trim()}`;
    name = name.slice(0, -tagMatch[0].length);
  }

  let title = name.trim();
  let parts = splitGraphemes(title);
  if (parts.length > MAX_TITLE_LENGTH) {
    parts = parts.slice(0, MAX_TITLE_LENGTH);
    let cut = parts.join('');
    const lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > cut.length * 0.6) cut = cut.slice(0, lastSpace);
    title = cut.replace(/[\s.,;:\-–—]+$/, '');
    parts = splitGraphemes(title);
  }
  while (parts.length > 1 && utf8Length(parts.join('') + tag + ext) > MAX_NAME_BYTES) {
    parts.pop();
    title = parts.join('').trimEnd();
  }

  if (!title) title = 'nimtube';
  else if (WINDOWS_RESERVED_NAME.test(title)) title = `${title}_`;

  // Windows silently drops trailing dots and spaces from a name.
  return `${title}${tag}${ext}`.replace(/[. ]+$/, '');
}

export interface SaveFileOptions {
  filename: string;
  mimeType: string;
  data: ArrayBuffer | Blob | Uint8Array;
  useFileSystemAccess?: boolean;
}

/**
 * Hands a Blob/File to the browser's download manager. Works for disk-backed
 * Files (OPFS) of any size — the browser reads from disk, not from RAM.
 */
export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = sanitizeFilename(filename);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();

  // Keep the URL alive long enough for the download manager to pick it up.
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(objectUrl);
  }, 60_000);
}

export async function saveFileToDisk({
  filename,
  mimeType,
  data,
  useFileSystemAccess = true,
}: SaveFileOptions): Promise<boolean> {
  const cleanName = sanitizeFilename(filename);
  const ext = cleanName.split('.').pop() || 'mp4';
  const blob = data instanceof Blob ? data : new Blob([data as any], { type: mimeType });

  // 1. Try File System Access API if supported and enabled
  if (useFileSystemAccess && 'showSaveFilePicker' in window) {
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: cleanName,
        types: [
          {
            description: 'Media File',
            accept: {
              [mimeType]: [`.${ext}`],
            },
          },
        ],
      });

      const writable = await handle.createWritable();
      // Stream instead of loading the whole file into memory.
      await blob.stream().pipeTo(writable);
      return true;
    } catch (err: any) {
      // If user aborted/cancelled the picker, don't fallback to automatic download
      if (err.name === 'AbortError') {
        return false;
      }
      console.warn('File System Access API failed, falling back to Blob download:', err);
    }
  }

  // 2. Fallback: Standard Blob Download
  triggerBrowserDownload(blob, cleanName);
  return true;
}
