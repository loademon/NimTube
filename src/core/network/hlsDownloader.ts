import {
  Input,
  Output,
  Mp4OutputFormat,
  BufferTarget,
  StreamTarget,
  BlobSource,
  ALL_FORMATS,
  Conversion,
} from 'mediabunny';
import { sinkToWritableStream, type ByteSink } from '../storage/byteSink';
import { formatSpeed, type DownloadProgressUpdate } from './streamDownloader';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HlsDownloadOptions {
  playlistUrl: string;
  sink: ByteSink;
  onProgress?: (progress: DownloadProgressUpdate) => void;
  signal?: AbortSignal;
  concurrency?: number;
}

/** One variant of an HLS master playlist. */
export interface ParsedHlsStream {
  qualityLabel: string;
  resolution?: string;
  height?: number;
  bitrate?: number;
  codecs?: string;
  /** Media playlist URL of the (video) variant. */
  url: string;
  /** Separate audio rendition playlist (EXT-X-MEDIA TYPE=AUDIO), if the variant references one. */
  audioUrl?: string;
}

interface ByteRange {
  offset: number;
  length: number;
}

interface HlsKey {
  method: 'AES-128';
  uri: string;
  iv?: Uint8Array;
}

interface HlsSegment {
  url: string;
  seq: number;
  duration: number;
  byteRange?: ByteRange;
  key?: HlsKey;
}

export interface HlsMediaPlaylist {
  init?: { url: string; byteRange?: ByteRange };
  segments: HlsSegment[];
  totalDurationSeconds: number;
  /** True when the playlist has no #EXT-X-ENDLIST (stream still running). */
  isLive: boolean;
  /** Set when the stream uses an encryption we cannot decrypt (e.g. SAMPLE-AES / DRM). */
  unsupportedEncryption?: string;
}

// ---------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------

/** Parses an HLS attribute list, respecting quoted values that contain commas (e.g. CODECS="avc1,mp4a"). */
function parseAttributes(input: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    let value = m[2];
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    attrs[m[1].toUpperCase()] = value;
  }
  return attrs;
}

function resolveUrl(uri: string, baseUrl?: string): string {
  if (/^https?:\/\//i.test(uri) || !baseUrl) return uri;
  return new URL(uri, baseUrl).toString();
}

function parseByteRange(value: string, fallbackOffset: number): ByteRange {
  const [len, off] = value.split('@');
  return {
    length: parseInt(len, 10),
    offset: off !== undefined ? parseInt(off, 10) : fallbackOffset,
  };
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/i, '').padStart(32, '0');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

function sequenceIv(seq: number): Uint8Array {
  const iv = new Uint8Array(16);
  let n = seq;
  for (let i = 15; i >= 0 && n > 0; i--) {
    iv[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  return iv;
}

export function isMasterPlaylist(manifestText: string): boolean {
  return manifestText.includes('#EXT-X-STREAM-INF');
}

/** Parses an HLS master playlist into its variants (highest quality first). */
export function parseMasterM3u8(manifestText: string, baseUrl?: string): ParsedHlsStream[] {
  const lines = manifestText.split(/\r?\n/).map(l => l.trim());

  // 1. Collect audio renditions per group
  const audioGroups = new Map<string, { uri: string; isDefault: boolean }[]>();
  for (const line of lines) {
    if (!line.startsWith('#EXT-X-MEDIA:')) continue;
    const a = parseAttributes(line.slice('#EXT-X-MEDIA:'.length));
    if (a['TYPE'] !== 'AUDIO' || !a['URI'] || !a['GROUP-ID']) continue;
    const list = audioGroups.get(a['GROUP-ID']) || [];
    list.push({ uri: resolveUrl(a['URI'], baseUrl), isDefault: a['DEFAULT'] === 'YES' });
    audioGroups.set(a['GROUP-ID'], list);
  }

  // 2. Collect variants
  const streams: ParsedHlsStream[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const a = parseAttributes(line.slice('#EXT-X-STREAM-INF:'.length));

    let uri = '';
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j] && !lines[j].startsWith('#')) {
        uri = lines[j];
        i = j;
        break;
      }
    }
    if (!uri) continue;

    const resolution = a['RESOLUTION'];
    const height = resolution ? parseInt(resolution.split('x')[1], 10) : undefined;
    const bitrate = a['BANDWIDTH'] ? parseInt(a['BANDWIDTH'], 10) : undefined;
    const codecs = a['CODECS'];

    // Skip audio-only variants (no resolution + audio-only codecs)
    if (!resolution && codecs && !/avc|hvc|hev|vp0?9|av01/i.test(codecs)) continue;

    let audioUrl: string | undefined;
    const group = a['AUDIO'] ? audioGroups.get(a['AUDIO']) : undefined;
    if (group && group.length > 0) {
      audioUrl = (group.find(g => g.isDefault) || group[0]).uri;
    }

    streams.push({
      qualityLabel: height ? `${height}p` : bitrate ? `${Math.round(bitrate / 1000)}k` : 'HD',
      resolution,
      height,
      bitrate,
      codecs,
      url: resolveUrl(uri, baseUrl),
      audioUrl,
    });
  }

  streams.sort((x, y) => (y.height || 0) - (x.height || 0) || (y.bitrate || 0) - (x.bitrate || 0));
  return streams;
}

/** Parses an HLS media playlist (segments, init map, keys, byte ranges). */
export function parseHlsPlaylist(manifestText: string, baseUrl: string): HlsMediaPlaylist {
  const lines = manifestText.split(/\r?\n/).map(l => l.trim());
  const segments: HlsSegment[] = [];
  let init: HlsMediaPlaylist['init'];
  let totalDuration = 0;
  let mediaSequence = 0;
  let currentKey: HlsKey | undefined;
  let unsupportedEncryption: string | undefined;
  let pendingDuration = 0;
  let pendingRange: string | undefined;
  let lastRangeEnd = new Map<string, number>();
  let hasEndList = false;
  let isVod = false;

  for (const line of lines) {
    if (!line) continue;

    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      mediaSequence = parseInt(line.split(':')[1], 10) || 0;
    } else if (line.startsWith('#EXT-X-PLAYLIST-TYPE:')) {
      isVod = line.includes('VOD');
    } else if (line.startsWith('#EXT-X-ENDLIST')) {
      hasEndList = true;
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const a = parseAttributes(line.slice('#EXT-X-KEY:'.length));
      const method = (a['METHOD'] || 'NONE').toUpperCase();
      if (method === 'NONE') {
        currentKey = undefined;
      } else if (method === 'AES-128' && a['URI']) {
        currentKey = {
          method: 'AES-128',
          uri: resolveUrl(a['URI'], baseUrl),
          iv: a['IV'] ? hexToBytes(a['IV']) : undefined,
        };
      } else {
        unsupportedEncryption = method;
      }
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const a = parseAttributes(line.slice('#EXT-X-MAP:'.length));
      if (a['URI']) {
        init = {
          url: resolveUrl(a['URI'], baseUrl),
          byteRange: a['BYTERANGE'] ? parseByteRange(a['BYTERANGE'], 0) : undefined,
        };
      }
    } else if (line.startsWith('#EXTINF:')) {
      pendingDuration = parseFloat(line.slice('#EXTINF:'.length)) || 0;
    } else if (line.startsWith('#EXT-X-BYTERANGE:')) {
      pendingRange = line.slice('#EXT-X-BYTERANGE:'.length);
    } else if (!line.startsWith('#')) {
      const url = resolveUrl(line, baseUrl);
      let byteRange: ByteRange | undefined;
      if (pendingRange) {
        byteRange = parseByteRange(pendingRange, lastRangeEnd.get(url) || 0);
        lastRangeEnd.set(url, byteRange.offset + byteRange.length);
      }
      const seq = mediaSequence + segments.length;
      segments.push({ url, seq, duration: pendingDuration, byteRange, key: currentKey });
      totalDuration += pendingDuration;
      pendingDuration = 0;
      pendingRange = undefined;
    }
  }

  // Some packagers list the init segment as the first media segment too
  if (init && segments.length > 0 && segments[0].url === init.url && !segments[0].byteRange) {
    segments.shift();
  }

  return {
    init,
    segments,
    totalDurationSeconds: totalDuration,
    isLive: !hasEndList && !isVod,
    unsupportedEncryption,
  };
}

// ---------------------------------------------------------------------------
// Network helpers
// ---------------------------------------------------------------------------

function abortError(): Error {
  const err = new Error('İndirme iptal edildi.');
  err.name = 'AbortError';
  return err;
}

async function fetchText(url: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HLS listesi alınamadı (HTTP ${res.status})`);
  return await res.text();
}

async function fetchWithRetry(
  url: string,
  signal?: AbortSignal,
  byteRange?: ByteRange,
  maxRetries = 4
): Promise<Uint8Array> {
  const headers: Record<string, string> = {};
  if (byteRange) headers['Range'] = `bytes=${byteRange.offset}-${byteRange.offset + byteRange.length - 1}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) throw abortError();
    try {
      const res = await fetch(url, { signal, headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) throw abortError();
      if (attempt >= maxRetries) throw new Error(`Segment indirilemedi (${err?.message || 'ağ hatası'}).`);
      await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw new Error('Segment indirilemedi.');
}

class KeyCache {
  private keys = new Map<string, Promise<CryptoKey>>();

  get(uri: string, signal?: AbortSignal): Promise<CryptoKey> {
    let p = this.keys.get(uri);
    if (!p) {
      p = fetchWithRetry(uri, signal).then(raw =>
        crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-CBC' }, false, ['decrypt'])
      );
      this.keys.set(uri, p);
    }
    return p;
  }
}

async function fetchSegment(seg: HlsSegment, keys: KeyCache, signal?: AbortSignal): Promise<Uint8Array> {
  const data = await fetchWithRetry(seg.url, signal, seg.byteRange);
  if (!seg.key) return data;
  const key = await keys.get(seg.key.uri, signal);
  const iv = seg.key.iv || sequenceIv(seg.seq);
  const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, key, data as BufferSource);
  return new Uint8Array(plain);
}

/** Loads a playlist; if it is a master playlist, returns the best variant's media playlist. */
async function loadMediaPlaylist(
  playlistUrl: string,
  signal?: AbortSignal
): Promise<{ url: string; text: string }> {
  const text = await fetchText(playlistUrl, signal);
  if (!isMasterPlaylist(text)) return { url: playlistUrl, text };

  const best = parseMasterM3u8(text, playlistUrl)[0];
  if (!best) throw new Error('HLS ana listesinde oynatılabilir bir kalite bulunamadı.');
  return { url: best.url, text: await fetchText(best.url, signal) };
}

/**
 * Resolves the playlists to download for a given HLS URL.
 * Master playlists resolve to their best variant (+ its separate audio rendition, if any).
 */
export async function resolveHlsRenditions(
  playlistUrl: string,
  signal?: AbortSignal
): Promise<{ videoUrl: string; audioUrl?: string }> {
  const text = await fetchText(playlistUrl, signal);
  if (!isMasterPlaylist(text)) return { videoUrl: playlistUrl };
  const best = parseMasterM3u8(text, playlistUrl)[0];
  if (!best) throw new Error('HLS ana listesinde oynatılabilir bir kalite bulunamadı.');
  return { videoUrl: best.url, audioUrl: best.audioUrl };
}

// ---------------------------------------------------------------------------
// Ordered writer
// ---------------------------------------------------------------------------

/**
 * Serializes writes to the ByteSink in strict segment order (0, 1, 2, ... N)
 * while segments are fetched in parallel.
 */
class HlsOrderedWriter {
  private nextIndex = 0;
  private position: number;
  private pending = new Map<number, Uint8Array>();
  private writeChain: Promise<void> = Promise.resolve();
  private waiters: Array<() => void> = [];

  constructor(private sink: ByteSink, startPos = 0) {
    this.position = startPos;
  }

  put(index: number, data: Uint8Array): Promise<void> {
    this.pending.set(index, data);
    this.writeChain = this.writeChain.then(async () => {
      while (this.pending.has(this.nextIndex)) {
        const chunk = this.pending.get(this.nextIndex)!;
        this.pending.delete(this.nextIndex);
        const writePos = this.position;
        this.position += chunk.byteLength;
        await this.sink.write(writePos, chunk);
        this.nextIndex++;
        const w = this.waiters;
        this.waiters = [];
        w.forEach(fn => fn());
      }
    });
    return this.writeChain;
  }

  async waitForSlot(index: number, maxAhead: number, signal?: AbortSignal): Promise<void> {
    while (index >= this.nextIndex + maxAhead) {
      if (signal?.aborted) throw abortError();
      await new Promise<void>(resolve => {
        const onAbort = () => resolve();
        signal?.addEventListener('abort', onAbort, { once: true });
        this.waiters.push(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        });
      });
    }
  }

  flush(): Promise<void> {
    return this.writeChain;
  }
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

/**
 * Downloads a single HLS rendition (TS or fMP4 segments) into a ByteSink using a
 * parallel worker pool with strictly ordered writes. Supports AES-128, byte ranges
 * and init maps. Master playlists are resolved to their best variant (video only —
 * use {@link resolveHlsRenditions} to also obtain a separate audio rendition).
 */
export async function downloadHlsStreamWithProgress(options: HlsDownloadOptions): Promise<Blob> {
  const { playlistUrl, sink, onProgress, signal, concurrency = 12 } = options;
  if (signal?.aborted) throw abortError();

  const media = await loadMediaPlaylist(playlistUrl, signal);
  const parsed = parseHlsPlaylist(media.text, media.url);

  if (parsed.unsupportedEncryption) {
    throw new Error(`Bu yayın DRM ile korunuyor (${parsed.unsupportedEncryption}) ve indirilemez.`);
  }
  if (parsed.segments.length === 0) {
    throw new Error('HLS listesinde indirilebilir parça bulunamadı. Yayın henüz başlamamış veya kaydı kaldırılmış olabilir.');
  }

  const keys = new KeyCache();
  const totalSegments = parsed.segments.length;
  let totalDownloadedBytes = 0;
  let lastSpeedCalcTime = Date.now();
  let bytesSinceLastCalc = 0;
  let currentSpeed = 0;

  const emitProgress = (completed: number) => {
    if (!onProgress) return;
    const now = Date.now();
    const dt = (now - lastSpeedCalcTime) / 1000;
    if (dt >= 0.5) {
      currentSpeed = bytesSinceLastCalc / dt;
      bytesSinceLastCalc = 0;
      lastSpeedCalcTime = now;
    }
    const avgBytesPerSeg = totalDownloadedBytes / (completed || 1);
    const estimatedTotalBytes = Math.round(avgBytesPerSeg * totalSegments);
    const remainingBytes = Math.max(0, estimatedTotalBytes - totalDownloadedBytes);
    onProgress({
      downloadedBytes: totalDownloadedBytes,
      totalBytes: estimatedTotalBytes,
      percentage: Math.min(100, Math.round((completed / totalSegments) * 100)),
      speed: currentSpeed,
      speedFormatted: formatSpeed(currentSpeed),
      etaSeconds: currentSpeed > 0 ? Math.round(remainingBytes / currentSpeed) : 0,
    });
  };

  // Init segment (fMP4 header) first
  let initialPos = 0;
  if (parsed.init) {
    const initData = await fetchWithRetry(parsed.init.url, signal, parsed.init.byteRange);
    await sink.write(0, initData);
    initialPos = initData.byteLength;
    totalDownloadedBytes += initData.byteLength;
  }

  const writer = new HlsOrderedWriter(sink, initialPos);
  let nextFetchIndex = 0;
  let completedCount = 0;

  const worker = async () => {
    while (nextFetchIndex < totalSegments) {
      if (signal?.aborted) throw abortError();
      const index = nextFetchIndex++;
      await writer.waitForSlot(index, 36, signal);
      const data = await fetchSegment(parsed.segments[index], keys, signal);
      await writer.put(index, data);
      totalDownloadedBytes += data.byteLength;
      bytesSinceLastCalc += data.byteLength;
      completedCount++;
      emitProgress(completedCount);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, totalSegments) }, () => worker()));
  await writer.flush();
  emitProgress(totalSegments);
  return await sink.finish();
}

// ---------------------------------------------------------------------------
// Remux
// ---------------------------------------------------------------------------

/**
 * Losslessly remuxes concatenated HLS segments (fMP4 or MPEG-TS) into a standard,
 * fully seekable MP4 with a proper duration and sample tables.
 */
export async function remuxFmp4ToMp4({
  inputBlob,
  outputSink,
  signal,
  onProgress,
}: {
  inputBlob: Blob;
  outputSink: ByteSink;
  signal?: AbortSignal;
  onProgress?: (percentage: number) => void;
}): Promise<Blob> {
  if (signal?.aborted) throw abortError();

  const input = new Input({ source: new BlobSource(inputBlob), formats: ALL_FORMATS });
  const isDisk = outputSink.diskBacked;
  const buffer = isDisk ? null : new BufferTarget();
  const target = isDisk ? new StreamTarget(sinkToWritableStream(outputSink) as any) : buffer!;

  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: isDisk ? false : 'in-memory' }),
    target,
  });

  const conv = await Conversion.init({ input, output });
  if (!conv.isValid) throw new Error('Video formatı doğrulanamadı.');

  let lastReport = 0;
  conv.onProgress = (prog: number) => {
    const now = Date.now();
    if (now - lastReport < 200) return;
    lastReport = now;
    onProgress?.(Math.round(prog * 100));
  };

  const onAbort = () => {
    conv.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await conv.execute();
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  if (signal?.aborted) throw abortError();

  if (buffer && buffer.buffer) {
    await outputSink.write(0, new Uint8Array(buffer.buffer));
  }
  return await outputSink.finish();
}
