import type { VideoInfo, VideoFormat, AppSettings } from '../types';
import { formatDuration } from './innertubeParser';
import {
  isExtensionAvailable,
  checkExtensionAvailability,
  resolveLinkedInViaExtension,
  type LinkedInResolveResult,
} from '../extension/extensionBridge';
import { parseHlsPlaylist, parseMasterM3u8, isMasterPlaylist, type ParsedHlsStream } from '../network/hlsDownloader';

export { type ParsedHlsStream, parseMasterM3u8 };

export interface LinkedInHints {
  streamUrl?: string;
  title?: string;
  thumbnailUrl?: string;
  author?: string;
}

const DEFAULT_TITLE = 'LinkedIn Video';
const DEFAULT_EVENT_TITLE = 'LinkedIn Canlı Yayın Kaydı';
const DEFAULT_CHANNEL = 'LinkedIn';
const DEFAULT_THUMB = 'https://static.licdn.com/aero-v1/sc/h/al2o9zrvru7aqj8e1x2rzsrca';

const TRACKING_PARAMS = [
  'trk', 'trackingId', 'lipi', 'rcm', 'refId', 'midToken', 'midSig', 'eBP', 'originalSubdomain',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
];

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------

export function isLinkedInUrl(url: string): boolean {
  if (!url) return false;
  return (
    /(?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com/i.test(url) ||
    /(?:https?:\/\/)?(?:[\w-]+\.)?lnkd\.in/i.test(url) ||
    /(?:https?:\/\/)?dms\.licdn\.com\/(?:playlist|media)\//i.test(url)
  );
}

/**
 * Extracts the numeric event id from any LinkedIn event URL:
 * `/events/7501559651067625473/`, `/events/some-title7501559651067625473/theater/`, ...
 * LinkedIn ids are 19-digit snowflakes, so when the slug itself ends in digits
 * (e.g. "...mspo2026" + id) only the trailing 19 digits are the id.
 */
export function extractLinkedInEventId(url: string): string | null {
  const seg = url.match(/\/events\/([^/?#]+)/i)?.[1];
  const digits = seg?.match(/(\d+)$/)?.[1];
  if (!digits) return null;
  return digits.length > 19 ? digits.slice(-19) : digits;
}

/** Canonicalizes LinkedIn URLs (event ids, country subdomains, tracking params). */
export function normalizeLinkedInUrl(raw: string): string {
  let url = raw.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (/dms\.licdn\.com/i.test(url)) return url;

  try {
    const u = new URL(url);
    if (/(^|\.)lnkd\.in$/i.test(u.hostname)) return u.toString();
    if (/(^|\.)linkedin\.com$/i.test(u.hostname)) u.hostname = 'www.linkedin.com';

    const eventId = extractLinkedInEventId(u.pathname);
    if (eventId) return `https://www.linkedin.com/events/${eventId}/`;

    TRACKING_PARAMS.forEach(p => u.searchParams.delete(p));
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

function isEventUrl(url: string): boolean {
  return /linkedin\.com\/events\/\d+/i.test(url);
}

function isProgressiveMp4(url: string): boolean {
  return /\/mp4-\d+p|\.mp4(?:$|\?)/i.test(url);
}

/** Parses ISO 8601 duration (e.g. PT1M2S, PT1H29M10S, PT45S) into seconds */
export function parseDurationISO(durationStr?: string): number {
  if (!durationStr || typeof durationStr !== 'string') return 0;
  const match = durationStr.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/i);
  if (!match) return 0;
  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  const seconds = parseFloat(match[3] || '0');
  return Math.round(hours * 3600 + minutes * 60 + seconds);
}

function decodeEntities(str: string): string {
  if (!str) return '';
  return str
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function stripLinkedInSuffix(title: string, channel?: string): string {
  let t = title.trim();
  if (channel && t.endsWith(` | ${channel}`)) t = t.slice(0, -(channel.length + 3));
  return t.replace(/\s*\|\s*LinkedIn\s*$/i, '').trim();
}

function isLoginTitle(t: string): boolean {
  return /log ?in|sign ?up|giriş yap|üye ol|authwall/i.test(t);
}

function sortFormats(formats: VideoFormat[]): VideoFormat[] {
  return formats.sort((a, b) => {
    const ha = parseInt(a.qualityLabel, 10) || 0;
    const hb = parseInt(b.qualityLabel, 10) || 0;
    return hb - ha || (b.bitrate || 0) - (a.bitrate || 0);
  });
}

function mp4Format(url: string, bitrate?: number, fallbackLabel = 'Orijinal Kalite'): VideoFormat {
  const height = url.match(/mp4-(\d+)p/i)?.[1];
  const label = height ? `${height}p` : bitrate ? `${Math.round(bitrate / 1000)}k` : fallbackLabel;
  return {
    formatId: `li-mp4-${label}`,
    qualityLabel: label,
    ext: 'mp4',
    hasVideo: true,
    hasAudio: true,
    isAdaptive: false,
    bitrate,
    url,
  };
}

function videoIdFrom(url: string, fallback: string): string {
  const eventId = extractLinkedInEventId(url);
  if (eventId) return `event-${eventId}`;
  const urn = url.match(/urn:li:(?:activity|ugcPost|share):(\d+)/i)?.[1] || url.match(/activity-(\d{15,20})/i)?.[1];
  if (urn) return urn;
  return url.split('/').filter(Boolean).pop()?.split('?')[0] || fallback;
}

function baseInfo(originalUrl: string, partial: Partial<VideoInfo>): VideoInfo {
  const duration = partial.duration || 0;
  const formats = partial.formats || [];
  const bestFormatForAudio = formats[0] || null;
  const audioFormats: VideoFormat[] = partial.audioFormats?.length
    ? partial.audioFormats
    : bestFormatForAudio
    ? [
        {
          formatId: 'li-audio-m4a',
          qualityLabel: 'Orijinal Ses (M4A)',
          ext: 'm4a',
          hasVideo: false,
          hasAudio: true,
          isAdaptive: false,
          bitrate: 128000,
          url: bestFormatForAudio.audioUrl || bestFormatForAudio.url,
        },
      ]
    : [];

  return {
    id: videoIdFrom(originalUrl, 'linkedin-video'),
    title: DEFAULT_TITLE,
    channel: DEFAULT_CHANNEL,
    channelUrl: originalUrl,
    viewCount: 0,
    viewCountFormatted: '',
    uploadDate: new Date().toLocaleDateString('tr-TR'),
    thumbnailUrl: DEFAULT_THUMB,
    description: '',
    subtitles: [],
    originalUrl,
    ...partial,
    formats,
    audioFormats,
    duration,
    durationFormatted: formatDuration(duration),
  };
}

/** Fills placeholder metadata from hints / extension metadata without overriding real values. */
function applyMetadata(info: VideoInfo, meta: LinkedInHints): VideoInfo {
  if (meta.title && (!info.title || info.title === DEFAULT_TITLE || info.title === DEFAULT_EVENT_TITLE)) {
    info.title = meta.title;
  }
  if (meta.author && (!info.channel || info.channel === DEFAULT_CHANNEL || info.channel === 'LinkedIn Live')) {
    info.channel = meta.author;
  }
  if (meta.thumbnailUrl && (!info.thumbnailUrl || info.thumbnailUrl === DEFAULT_THUMB)) {
    info.thumbnailUrl = meta.thumbnailUrl;
  }
  return info;
}

// ---------------------------------------------------------------------------
// HLS
// ---------------------------------------------------------------------------

interface HlsFormatsResult {
  formats: VideoFormat[];
  duration: number;
  isLive: boolean;
}

async function buildHlsFormats(playlistUrl: string): Promise<HlsFormatsResult> {
  const res = await fetch(playlistUrl);
  if (!res.ok) throw new Error(`Yayın akış listesi alınamadı (HTTP ${res.status}). Bağlantının süresi dolmuş olabilir.`);
  const text = await res.text();

  if (!isMasterPlaylist(text)) {
    const media = parseHlsPlaylist(text, playlistUrl);
    if (media.segments.length === 0) throw new Error('Yayın akışında indirilebilir parça bulunamadı.');
    return {
      duration: Math.round(media.totalDurationSeconds),
      isLive: media.isLive,
      formats: [{
        formatId: 'li-hls-direct',
        qualityLabel: 'Orijinal Kalite',
        ext: 'mp4',
        hasVideo: true,
        hasAudio: true,
        isAdaptive: false,
        url: playlistUrl,
      }],
    };
  }

  // Master playlist: one format per resolution (best bitrate wins)
  const variants = parseMasterM3u8(text, playlistUrl);
  const byLabel = new Map<string, ParsedHlsStream>();
  for (const v of variants) {
    const existing = byLabel.get(v.qualityLabel);
    if (!existing || (v.bitrate || 0) > (existing.bitrate || 0)) byLabel.set(v.qualityLabel, v);
  }

  let duration = 0;
  let isLive = false;
  const best = variants[0];
  if (best) {
    try {
      const vr = await fetch(best.url);
      if (vr.ok) {
        const media = parseHlsPlaylist(await vr.text(), best.url);
        duration = Math.round(media.totalDurationSeconds);
        isLive = media.isLive;
      }
    } catch {
      /* duration is cosmetic */
    }
  }

  const formats: VideoFormat[] = Array.from(byLabel.values()).map(v => ({
    formatId: `li-hls-${v.qualityLabel}`,
    qualityLabel: v.qualityLabel,
    resolution: v.resolution,
    ext: 'mp4',
    hasVideo: true,
    hasAudio: true,
    isAdaptive: false,
    bitrate: v.bitrate,
    url: v.url,
    audioUrl: v.audioUrl,
    filesize: v.bitrate && duration ? Math.round((v.bitrate / 8) * duration) : undefined,
  }));

  if (formats.length === 0) throw new Error('Yayın akışında oynatılabilir kalite bulunamadı.');
  return { formats: sortFormats(formats), duration, isLive };
}

async function infoFromStream(streamUrl: string, originalUrl: string, meta: LinkedInHints): Promise<VideoInfo> {
  const event = isEventUrl(originalUrl);

  if (isProgressiveMp4(streamUrl)) {
    return applyMetadata(baseInfo(originalUrl, { formats: [mp4Format(streamUrl)] }), meta);
  }

  const { formats, duration, isLive } = await buildHlsFormats(streamUrl);
  if (isLive) {
    formats.forEach(f => (f.qualityLabel = `${f.qualityLabel} (yayın sürüyor)`));
  }

  return applyMetadata(
    baseInfo(originalUrl, {
      title: event ? DEFAULT_EVENT_TITLE : DEFAULT_TITLE,
      channel: event ? 'LinkedIn Live' : DEFAULT_CHANNEL,
      duration,
      formats,
    }),
    meta
  );
}

// ---------------------------------------------------------------------------
// HTML parsing (post pages)
// ---------------------------------------------------------------------------

export async function parseLinkedInHtml(html: string, originalUrl: string): Promise<VideoInfo> {
  const cleaned = decodeEntities(html)
    .replace(/\\"/g, '"')
    .replace(/\\\//g, '/')
    .replace(/\\u0026/g, '&');

  let title = DEFAULT_TITLE;
  let description = '';
  let channel = DEFAULT_CHANNEL;
  let channelUrl = 'https://www.linkedin.com';
  let duration = 0;
  let thumbnailUrl = '';
  let uploadDate = '';
  let hlsFromSources: string | undefined;
  const formats: VideoFormat[] = [];
  const addFormat = (f: VideoFormat) => {
    if (!formats.some(x => x.url === f.url || x.qualityLabel === f.qualityLabel)) formats.push(f);
  };

  // 1. Schema.org VideoObject JSON-LD
  const jsonLdRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = jsonLdRegex.exec(html)) !== null) {
    try {
      const data = JSON.parse(m[1]);
      const objects = Array.isArray(data) ? data : data['@graph'] || [data];
      for (const obj of objects) {
        if (obj['@type'] !== 'VideoObject') continue;
        if (obj.creator?.name || obj.author?.name) {
          channel = decodeEntities(obj.creator?.name || obj.author?.name).trim();
          channelUrl = obj.creator?.url || obj.author?.url || channelUrl;
        }
        if (obj.name || obj.headline) title = stripLinkedInSuffix(decodeEntities(obj.name || obj.headline), channel);
        description = obj.description || description;
        thumbnailUrl = obj.thumbnailUrl || (Array.isArray(obj.thumbnail) ? obj.thumbnail[0]?.url || obj.thumbnail[0] : obj.thumbnail?.url) || thumbnailUrl;
        if (Array.isArray(thumbnailUrl)) thumbnailUrl = thumbnailUrl[0];
        if (obj.duration) duration = parseDurationISO(obj.duration);
        if (obj.uploadDate) {
          const d = new Date(obj.uploadDate);
          if (!isNaN(d.getTime())) uploadDate = d.toLocaleDateString('tr-TR');
        }
        if (obj.contentUrl) addFormat(mp4Format(decodeEntities(obj.contentUrl)));
      }
    } catch {
      /* malformed JSON-LD */
    }
  }

  // 2. <video data-sources="[...]"> (every player on the page)
  const dsRegex = /data-sources=["']([^"']+)["']/gi;
  while ((m = dsRegex.exec(html)) !== null) {
    try {
      const sources = JSON.parse(decodeEntities(m[1]));
      if (!Array.isArray(sources)) continue;
      for (const s of sources) {
        if (!s?.src) continue;
        const src = decodeEntities(s.src);
        const bitrate = s['data-bitrate'] ? parseInt(s['data-bitrate'], 10) : undefined;
        if (isProgressiveMp4(src)) addFormat(mp4Format(src, bitrate));
        else if (/\/playlist\/vid\//i.test(src) && !hlsFromSources) hlsFromSources = src;
      }
    } catch {
      /* not JSON */
    }
  }

  // 3. Metadata fallbacks
  if (!thumbnailUrl) {
    const poster = html.match(/data-poster-url=["']([^"']+)["']/i)?.[1] || html.match(/\sposter=["']([^"']+)["']/i)?.[1];
    const og = cleaned.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1];
    thumbnailUrl = decodeEntities(poster || og || '');
  }
  if (title === DEFAULT_TITLE) {
    const og = cleaned.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1];
    const pt = cleaned.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    const candidate = stripLinkedInSuffix(decodeEntities(og || pt || ''));
    if (candidate && !isLoginTitle(candidate)) title = candidate;
  }

  // 4. Progressive MP4 URLs anywhere in embedded JSON (signed URLs only)
  if (formats.length === 0) {
    const re = /https:\/\/dms\.licdn\.com\/playlist\/vid\/[^\s"'<>\\]+/gi;
    while ((m = re.exec(cleaned)) !== null) {
      const u = m[0].replace(/[;,)]+$/, '');
      if (u.includes('t=') && isProgressiveMp4(u)) addFormat(mp4Format(u));
    }
  }

  const base: Partial<VideoInfo> = {
    title,
    channel,
    channelUrl,
    duration,
    thumbnailUrl: thumbnailUrl || DEFAULT_THUMB,
    description,
    ...(uploadDate ? { uploadDate } : {}),
  };

  if (formats.length > 0) {
    return baseInfo(originalUrl, { ...base, formats: sortFormats(formats) });
  }

  // 5. HLS (event recordings, live posts)
  const hlsUrl =
    hlsFromSources ||
    cleaned.match(/https:\/\/dms\.licdn\.com\/playlist\/vid\/(?:dynamic|pl)\/[^\s"'<>\\]+/i)?.[0];
  if (hlsUrl) {
    const hls = await buildHlsFormats(hlsUrl.replace(/[;,)]+$/, ''));
    return baseInfo(originalUrl, { ...base, duration: hls.duration || duration, formats: hls.formats });
  }

  throw new Error('Bu LinkedIn sayfasında indirilebilir bir video bulunamadı.');
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function extractLinkedInInfo(
  rawUrl: string,
  settings: AppSettings,
  hints?: LinkedInHints
): Promise<VideoInfo> {
  const url = normalizeLinkedInUrl(rawUrl);
  const event = isEventUrl(url);
  const errors: string[] = [];

  const isGenericFeedOrCompany =
    /linkedin\.com\/(?:feed\/?(?:\?|$)|company\/[^/]+\/(?:posts|videos)|school\/[^/]+\/posts|in\/[^/]+\/recent-activity)/i.test(url) ||
    url.includes('feedView=');
  if (isGenericFeedOrCompany && !hints?.streamUrl) {
    throw new Error(
      'Bu bağlantı tek bir video yerine bir akış sayfasını gösteriyor. Videolu gönderinin bağlantısını girin (gönderideki "..." menüsü → "Gönderi bağlantısını kopyala") veya videonun üzerindeki "NimTube İndir" butonunu kullanın.'
    );
  }

  // 1. Direct media URL (dms.licdn.com)
  if (/dms\.licdn\.com/i.test(url)) {
    return await infoFromStream(url, url, hints || {});
  }

  // 2. Resolve through the extension (logged-in session, open tabs, GraphQL).
  //    Opened from the LinkedIn button, the first poll may not have finished yet -> ping actively.
  const extensionReady = isExtensionAvailable() || (await checkExtensionAvailability());
  let ext: LinkedInResolveResult | null = null;
  if (extensionReady) {
    try {
      ext = await resolveLinkedInViaExtension(url);
    } catch (err: any) {
      errors.push(err?.message || String(err));
    }
  }

  // Page metadata from the extension is authoritative; hints come from the clicked DOM.
  const meta: LinkedInHints = event
    ? { title: ext?.title || hints?.title, thumbnailUrl: ext?.thumbnailUrl || hints?.thumbnailUrl, author: ext?.author || hints?.author }
    : { title: hints?.title || ext?.title, thumbnailUrl: hints?.thumbnailUrl || ext?.thumbnailUrl, author: hints?.author || ext?.author };

  // 2a. Post HTML (multiple MP4 qualities)
  if (ext?.html) {
    try {
      return applyMetadata(await parseLinkedInHtml(ext.html, ext.finalUrl || url), meta);
    } catch (err: any) {
      errors.push(err?.message || String(err));
    }
  }

  // 2b. Stream resolved by the extension
  if (ext?.streamUrl) {
    try {
      return await infoFromStream(ext.streamUrl, url, meta);
    } catch (err: any) {
      errors.push(err?.message || String(err));
    }
  }

  // 3. Stream captured from the page by the overlay button / context menu
  if (hints?.streamUrl) {
    try {
      return await infoFromStream(hints.streamUrl, url, meta);
    } catch (err: any) {
      errors.push(err?.message || String(err));
    }
  }

  // 4. Without the extension, LinkedIn pages are only reachable through a CORS proxy
  if (settings.corsProxyUrl && !event) {
    try {
      const res = await fetch(`${settings.corsProxyUrl}${encodeURIComponent(url)}`);
      if (res.ok) return applyMetadata(await parseLinkedInHtml(await res.text(), url), meta);
      errors.push(`HTTP ${res.status}`);
    } catch (err: any) {
      errors.push(err?.message || String(err));
    }
  }

  if (!extensionReady) {
    throw new Error('LinkedIn videoları için NimTube Bridge eklentisi gerekiyor. Lütfen eklentiyi kurup sayfayı yenileyin.');
  }
  if (event) {
    throw new Error(
      'Bu etkinliğin video kaydı bulunamadı. Yayın henüz başlamamış, kayıt yayınlanmamış ya da LinkedIn oturumunuz kapalı olabilir. Etkinlik sayfasını açıp videoyu birkaç saniye oynatın ve tekrar deneyin.'
    );
  }
  throw new Error(
    errors.find(e => /bulunamadı|giriş|oturum/i.test(e)) ||
      'Bu LinkedIn videosu alınamadı. Gönderi gizli olabilir veya LinkedIn oturumunuz kapalı olabilir; linkedin.com\'a giriş yaptığınızdan emin olun.'
  );
}
