import type {
  VideoInfo,
  VideoFormat,
  AppSettings,
  QuotedTweet,
  TwitterVideoClip,
  TweetMeta,
  TweetMediaItem,
  TweetVerification,
} from '../types';
import { formatDuration } from './innertubeParser';
import { isMasterPlaylist, parseMasterM3u8 } from '../network/hlsDownloader';
import {
  getExtensionStatus,
  isExtensionAvailable,
  resolveXBroadcastViaExtension,
} from '../extension/extensionBridge';

export interface TwitterHints {
  streamUrl?: string;
  title?: string;
  thumbnailUrl?: string;
  author?: string;
  isQuote?: boolean;
  quotedUrl?: string;
  clipIndex?: number;
}

const DEFAULT_TITLE = 'Twitter (X) Gönderisi';
const DEFAULT_CHANNEL = 'Twitter (X)';
const DEFAULT_THUMB = 'https://abs.twimg.com/favicons/twitter.3.ico';

/**
 * Checks if a URL belongs to Twitter / X or Twitter media CDN.
 */
export function isTwitterUrl(url: string): boolean {
  if (!url) return false;
  return (
    /(?:https?:\/\/)?(?:[\w-]+\.)?(?:twitter\.com|x\.com)/i.test(url) ||
    /(?:https?:\/\/)?(?:[\w-]+\.)?t\.co/i.test(url) ||
    /(?:https?:\/\/)?video\.twimg\.com\//i.test(url)
  );
}

/**
 * Extracts the status / tweet ID from any Twitter / X URL.
 */
export function extractTweetId(url: string): string | null {
  if (!url) return null;
  const match =
    url.match(/(?:twitter\.com|x\.com)\/(?:[^/?#]+)\/status\/(\d+)/i) ||
    url.match(/(?:twitter\.com|x\.com)\/i\/status\/(\d+)/i) ||
    url.match(/status\/(\d+)/i);
  return match ? match[1] : null;
}

/**
 * Extracts the broadcast ID from an X live broadcast URL (x.com/i/broadcasts/<id>).
 */
export function extractBroadcastId(url: string): string | null {
  if (!url) return null;
  return url.match(/(?:twitter\.com|x\.com)\/i\/broadcasts\/([A-Za-z0-9]+)/i)?.[1] || null;
}

/**
 * Canonicalizes Twitter / X URLs.
 */
export function normalizeTwitterUrl(raw: string): string {
  let url = raw.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  if (/video\.twimg\.com/i.test(url)) return url;

  const broadcastId = extractBroadcastId(url);
  if (broadcastId) return `https://x.com/i/broadcasts/${broadcastId}`;

  try {
    const u = new URL(url);
    const tweetId = extractTweetId(u.pathname);
    if (tweetId) {
      return `https://x.com/i/status/${tweetId}`;
    }
    return u.toString();
  } catch {
    return url;
  }
}

export function cleanTweetText(text?: string): string {
  if (!text) return '';
  return text
    .replace(/https:\/\/t\.co\/\w+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Derives a human-readable quality label from dimensions, bitrate, or URL pattern.
 */
export function resolveQualityLabel(url: string, width?: number, height?: number, bitrate?: number): string {
  let w = width;
  let h = height;

  if (!w || !h) {
    const match = url.match(/(?:vid|avc1)\/(\d+)x(\d+)/i) || url.match(/\/(\d+)x(\d+)\//);
    if (match) {
      w = parseInt(match[1], 10);
      h = parseInt(match[2], 10);
    }
  }

  if (w && h) {
    const minDim = Math.min(w, h);
    const maxDim = Math.max(w, h);
    if (minDim >= 2160 || maxDim >= 3840) return '4K (2160p)';
    if (minDim >= 1440 || maxDim >= 2560) return '1440p';
    if (minDim >= 1080 || maxDim >= 1920) return '1080p';
    if (minDim >= 720 || maxDim >= 1280) return '720p';
    if (minDim >= 540) return '540p';
    if (minDim >= 480) return '480p';
    if (minDim >= 360) return '360p';
    if (minDim >= 320) return '320p';
    if (minDim >= 240) return '240p';
    return `${minDim}p`;
  }

  if (bitrate) {
    if (bitrate >= 15000000) return '4K (2160p)';
    if (bitrate >= 6000000) return '1080p';
    if (bitrate >= 1500000) return '720p';
    if (bitrate >= 700000) return '480p';
    return '360p';
  }

  return 'Orijinal Kalite';
}

/**
 * Fetches JSON metadata for a tweet across high-availability open endpoints.
 */
async function fetchTweetMetadata(tweetId: string, corsProxyUrl?: string): Promise<{ source: 'fxtwitter' | 'vxtwitter'; data: any }> {
  // 1. Try FxTwitter (returns full array of all progressive MP4 qualities and bitrates)
  try {
    const fxUrl = `https://api.fxtwitter.com/Twitter/status/${tweetId}`;
    const res = await fetch(fxUrl, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const data = await res.json();
      if (data.tweet) {
        return { source: 'fxtwitter', data };
      }
    }
  } catch (e) {
    // Continue to next provider
  }

  // 2. Try VxTwitter as high-reliability second provider
  try {
    const vxUrl = `https://api.vxtwitter.com/Twitter/status/${tweetId}`;
    const res = await fetch(vxUrl, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const data = await res.json();
      if (data.tweetID) {
        return { source: 'vxtwitter', data };
      }
    }
  } catch (e) {
    // Continue to proxy fallback
  }

  // 3. Fallback via CORS proxy if configured
  if (corsProxyUrl) {
    for (const rawApi of [
      `https://api.fxtwitter.com/Twitter/status/${tweetId}`,
      `https://api.vxtwitter.com/Twitter/status/${tweetId}`,
    ]) {
      try {
        const proxied = `${corsProxyUrl}${encodeURIComponent(rawApi)}`;
        const res = await fetch(proxied, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          const data = await res.json();
          if (data.tweet) return { source: 'fxtwitter', data };
          if (data.tweetID) return { source: 'vxtwitter', data };
        }
      } catch {}
    }
  }

  throw new Error(
    'Twitter (X) video bilgileri alınamadı. Gönderi silinmiş, gizli bir hesaba ait olabilir veya ağ kısıtlaması bulunabilir.'
  );
}

/**
 * Picks a progressive MP4 for inline playback inside the tweet card:
 * the best rendition up to ~720p, so the preview stays light.
 */
function pickInlineVideoUrl(video: any): string | undefined {
  const mp4s = (video.variants || video.formats || []).filter(
    (v: any) => v?.url && (v.content_type === 'video/mp4' || v.container === 'mp4' || /\.mp4(?:\?|$)/i.test(v.url))
  );
  if (mp4s.length === 0) {
    return /\.mp4(?:\?|$)/i.test(video.url || '') ? video.url : undefined;
  }
  mp4s.sort((a: any, b: any) => (a.bitrate || 0) - (b.bitrate || 0));
  const light = mp4s.filter((v: any) => (v.bitrate || 0) <= 2_500_000);
  return (light.length > 0 ? light[light.length - 1] : mp4s[0]).url;
}

function toFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Card metadata from an FxTwitter status object (also used for the quoted status). */
function buildFxTweetMeta(tweet: any, withQuote = true): TweetMeta {
  const author = tweet.author || {};
  const media: TweetMediaItem[] = [];
  const rawMedia: any[] =
    Array.isArray(tweet.media?.all) && tweet.media.all.length > 0
      ? tweet.media.all
      : [...(tweet.media?.photos || []), ...(tweet.media?.videos || [])];

  for (const m of rawMedia) {
    if (m.type === 'video' || m.type === 'gif') {
      if (!m.thumbnail_url) continue;
      media.push({
        type: m.type,
        url: m.thumbnail_url,
        width: toFiniteNumber(m.width),
        height: toFiniteNumber(m.height),
        videoUrl: pickInlineVideoUrl(m),
        durationSeconds: toFiniteNumber(m.duration),
      });
    } else if (m.url) {
      media.push({ type: 'photo', url: m.url, width: toFiniteNumber(m.width), height: toFiniteNumber(m.height) });
    }
  }

  const linkDisplay: Record<string, string> = {};
  for (const facet of tweet.raw_text?.facets || []) {
    if (facet?.type === 'url' && facet.replacement && facet.display) {
      linkDisplay[facet.replacement] = facet.display;
    }
  }

  let verified: TweetVerification | undefined;
  if (author.verification?.verified) {
    const kind = String(author.verification.type || '').toLowerCase();
    verified = kind === 'government' ? 'government' : kind === 'business' || kind === 'organization' ? 'business' : 'blue';
  }

  const createdAt = toFiniteNumber(tweet.created_timestamp)
    ? tweet.created_timestamp * 1000
    : tweet.created_at
    ? Date.parse(tweet.created_at)
    : undefined;

  return {
    url: tweet.url || (tweet.id ? `https://x.com/i/status/${tweet.id}` : ''),
    authorName: author.name || author.screen_name || DEFAULT_CHANNEL,
    authorHandle: author.screen_name || '',
    avatarUrl: author.avatar_url || undefined,
    verified,
    text: tweet.text || '',
    linkDisplay,
    createdAt: createdAt && !Number.isNaN(createdAt) ? createdAt : undefined,
    likes: toFiniteNumber(tweet.likes),
    replies: toFiniteNumber(tweet.replies),
    media,
    quote: withQuote && tweet.quote ? buildFxTweetMeta(tweet.quote, false) : undefined,
  };
}

/** Card metadata from a VxTwitter payload (also used for its `qrt` quoted status). */
function buildVxTweetMeta(data: any, withQuote = true): TweetMeta {
  const media: TweetMediaItem[] = [];
  for (const m of data.media_extended || []) {
    const width = toFiniteNumber(m.size?.width);
    const height = toFiniteNumber(m.size?.height);
    if (m.type === 'video' || m.type === 'gif') {
      if (!m.thumbnail_url) continue;
      media.push({
        type: m.type,
        url: m.thumbnail_url,
        width,
        height,
        videoUrl: /\.mp4(?:\?|$)/i.test(m.url || '') ? m.url : undefined,
        durationSeconds: m.duration_millis ? m.duration_millis / 1000 : undefined,
      });
    } else if (m.url) {
      media.push({ type: 'photo', url: m.url, width, height });
    }
  }

  const createdAt = toFiniteNumber(data.date_epoch) ? data.date_epoch * 1000 : data.date ? Date.parse(data.date) : undefined;

  return {
    url: data.tweetURL || (data.tweetID ? `https://x.com/i/status/${data.tweetID}` : ''),
    authorName: data.user_name || data.user_screen_name || DEFAULT_CHANNEL,
    authorHandle: data.user_screen_name || '',
    avatarUrl: data.user_profile_image_url || undefined,
    // The media attachment is drawn as media, so drop its trailing t.co link from the text.
    text: String(data.text || '').replace(/\s*https:\/\/t\.co\/\w+\s*$/, ''),
    createdAt: createdAt && !Number.isNaN(createdAt) ? createdAt : undefined,
    likes: toFiniteNumber(data.likes),
    replies: toFiniteNumber(data.replies),
    media,
    quote: withQuote && data.qrt ? buildVxTweetMeta(data.qrt, false) : undefined,
  };
}

/**
 * X live broadcasts (x.com/i/broadcasts/<id>): the replay is an HLS stream on
 * Periscope's CDN (pscp.tv). The broadcast page is read through the extension,
 * which also lifts CORS on pscp.tv so the playlists and segments can be fetched.
 */
async function extractTwitterBroadcast(url: string): Promise<VideoInfo> {
  const needsUpdate = () => {
    const status = getExtensionStatus();
    return status.available && status.outdated;
  };

  if (!isExtensionAvailable()) {
    throw new Error('X canlı yayınlarını indirmek için NimTube Bridge eklentisi gereklidir.');
  }

  let bc;
  try {
    bc = await resolveXBroadcastViaExtension(url);
  } catch (err: any) {
    if (needsUpdate()) {
      throw new Error('X canlı yayınlarını indirmek için NimTube Bridge eklentisini güncelleyin.');
    }
    throw err;
  }

  if (bc.state === 'RUNNING') {
    throw new Error('Bu yayın hâlâ canlı. Yayın bittikten sonra kaydını indirebilirsiniz.');
  }
  if (bc.state === 'NOT_STARTED') {
    throw new Error('Bu yayın henüz başlamadı.');
  }
  if (!bc.streamUrl) {
    throw new Error('Bu yayının kaydı bulunamadı. Kayıt kapatılmış ya da silinmiş olabilir.');
  }

  let manifestText: string;
  try {
    const res = await fetch(bc.streamUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    manifestText = await res.text();
  } catch (err: any) {
    if (needsUpdate()) {
      throw new Error('X canlı yayınlarını indirmek için NimTube Bridge eklentisini güncelleyin.');
    }
    throw new Error(`Yayın kaydının oynatma listesi alınamadı (${err?.message || 'ağ hatası'}).`);
  }

  const formats: VideoFormat[] = [];
  if (isMasterPlaylist(manifestText)) {
    const seen = new Set<string>();
    // Highest first; X lists some playlists under two resolutions, so keep the first of each.
    for (const s of parseMasterM3u8(manifestText, bc.streamUrl)) {
      if (seen.has(s.url)) continue;
      seen.add(s.url);
      formats.push({
        formatId: `tw-bc-hls-${s.qualityLabel}`,
        qualityLabel: `${s.qualityLabel} (HLS)`,
        resolution: s.resolution,
        ext: 'mp4',
        hasVideo: true,
        hasAudio: true,
        isAdaptive: true,
        url: s.url,
        audioUrl: s.audioUrl,
        bitrate: s.bitrate,
      });
    }
  }
  if (formats.length === 0) {
    formats.push({
      formatId: 'tw-bc-hls',
      qualityLabel: 'Orijinal Kalite (HLS)',
      ext: 'mp4',
      hasVideo: true,
      hasAudio: true,
      isAdaptive: true,
      url: bc.streamUrl,
    });
  }

  const best = formats[0];
  const duration =
    bc.startTime && bc.endTime && bc.endTime > bc.startTime ? Math.round((bc.endTime - bc.startTime) / 1000) : 0;
  const author = bc.author || DEFAULT_CHANNEL;
  const title = bc.title || `${author} canlı yayını`;
  const canonicalUrl = bc.pageUrl || url;

  return {
    id: bc.broadcastId,
    title,
    channel: bc.handle ? `${author} (@${bc.handle})` : author,
    channelUrl: bc.handle ? `https://x.com/${bc.handle}` : canonicalUrl,
    duration,
    durationFormatted: formatDuration(duration),
    viewCount: bc.viewCount || 0,
    viewCountFormatted: bc.viewCount ? `${bc.viewCount.toLocaleString('tr-TR')} görüntülenme` : '',
    uploadDate: new Date(bc.startTime || Date.now()).toLocaleDateString('tr-TR'),
    thumbnailUrl: bc.thumbnailUrl || DEFAULT_THUMB,
    description: title,
    formats,
    audioFormats: [
      {
        formatId: 'tw-bc-audio-m4a',
        qualityLabel: 'Orijinal Ses (M4A)',
        ext: 'm4a',
        hasVideo: false,
        hasAudio: true,
        isAdaptive: true,
        bitrate: 128000,
        url: best.url,
        audioUrl: best.audioUrl,
      },
    ],
    subtitles: [],
    originalUrl: canonicalUrl,
    platform: 'twitter',
    tweet: {
      url: canonicalUrl,
      authorName: author,
      authorHandle: bc.handle,
      text: title,
      createdAt: bc.startTime,
      media: bc.thumbnailUrl
        ? [{ type: 'video', url: bc.thumbnailUrl, width: bc.width, height: bc.height, durationSeconds: duration || undefined }]
        : [],
    },
  };
}

/**
 * Extracts video formats, photos, quoted tweet, title, author, and thumbnail from a tweet or media URL.
 */
export async function extractTwitterInfo(
  rawUrl: string,
  settings: AppSettings,
  hints?: TwitterHints
): Promise<VideoInfo> {
  const url = normalizeTwitterUrl(rawUrl);

  const broadcastId = extractBroadcastId(url);
  if (broadcastId) {
    return await extractTwitterBroadcast(url);
  }

  const tweetId = extractTweetId(url);

  // Case A: Direct media URL on video.twimg.com without tweet ID
  if (/video\.twimg\.com/i.test(url) && !tweetId) {
    const isM3u8 = /\.m3u8(?:\?|$)/i.test(url);
    const isMp4 = /\.mp4(?:\?|$)/i.test(url);

    const formats: VideoFormat[] = [];

    if (isM3u8) {
      try {
        const res = await fetch(url);
        const manifestText = await res.text();
        if (isMasterPlaylist(manifestText)) {
          const parsed = parseMasterM3u8(manifestText, url);
          for (const s of parsed) {
            formats.push({
              formatId: `tw-hls-${s.qualityLabel}`,
              qualityLabel: `${s.qualityLabel} (HLS)`,
              resolution: s.resolution,
              ext: 'mp4',
              hasVideo: true,
              hasAudio: true,
              isAdaptive: true,
              url: s.url,
              audioUrl: s.audioUrl,
              bitrate: s.bitrate,
            });
          }
        }
      } catch {}
    }

    if (formats.length === 0) {
      const label = resolveQualityLabel(url);
      formats.push({
        formatId: 'tw-direct',
        qualityLabel: label,
        ext: isMp4 ? 'mp4' : 'm4a',
        hasVideo: isMp4 || isM3u8,
        hasAudio: true,
        isAdaptive: isM3u8,
        url,
      });
    }

    return {
      id: `tw-${Date.now()}`,
      title: hints?.title || DEFAULT_TITLE,
      channel: hints?.author || DEFAULT_CHANNEL,
      channelUrl: url,
      duration: 0,
      durationFormatted: '0:00',
      viewCount: 0,
      viewCountFormatted: '',
      uploadDate: new Date().toLocaleDateString('tr-TR'),
      thumbnailUrl: hints?.thumbnailUrl || DEFAULT_THUMB,
      description: '',
      formats,
      audioFormats: [
        {
          formatId: 'tw-audio-m4a',
          qualityLabel: 'Orijinal Ses (M4A)',
          ext: 'm4a',
          hasVideo: false,
          hasAudio: true,
          isAdaptive: false,
          bitrate: 128000,
          url: formats[0].url,
        },
      ],
      subtitles: [],
      originalUrl: url,
      platform: 'twitter',
    };
  }

  if (!tweetId) {
    throw new Error('Geçerli bir Twitter / X gönderi bağlantısı girin (örn: https://x.com/kullanici/status/123456789).');
  }

  // Fetch structured tweet payload
  const { source, data } = await fetchTweetMetadata(tweetId, settings.corsProxyUrl);

  const formats: VideoFormat[] = [];
  const videoClips: TwitterVideoClip[] = [];
  const photos: string[] = [];
  let quote: QuotedTweet | undefined;
  const seenUrls = new Set<string>();

  let rawTitle = DEFAULT_TITLE;
  let channel = DEFAULT_CHANNEL;
  let channelUrl = `https://x.com/i/status/${tweetId}`;
  let channelAvatar: string | undefined;
  let uploadDate = new Date().toLocaleDateString('tr-TR');
  let thumbnailUrl = hints?.thumbnailUrl || DEFAULT_THUMB;
  let duration = 0;
  let viewCount = 0;
  let viewCountFormatted = '';
  let description = '';
  const tweetMeta = source === 'fxtwitter' ? buildFxTweetMeta(data.tweet) : buildVxTweetMeta(data);

  if (source === 'fxtwitter') {
    const tweet = data.tweet;
    rawTitle = cleanTweetText(tweet.text) || cleanTweetText(hints?.title) || DEFAULT_TITLE;
    channel = tweet.author?.name ? `${tweet.author.name} (@${tweet.author.screen_name})` : DEFAULT_CHANNEL;
    channelUrl = `https://x.com/${tweet.author?.screen_name || ''}`;
    channelAvatar = tweet.author?.avatar_url;
    description = tweet.text || '';
    viewCount = tweet.views || tweet.likes || 0;
    if (tweet.views) {
      viewCountFormatted = `${tweet.views.toLocaleString('tr-TR')} görüntülenme`;
    } else if (tweet.likes) {
      viewCountFormatted = `${tweet.likes.toLocaleString('tr-TR')} beğeni`;
    }
    if (tweet.created_at) {
      uploadDate = new Date(tweet.created_at).toLocaleDateString('tr-TR');
    }

    // Collect photos from main tweet
    if (Array.isArray(tweet.media?.photos)) {
      for (const p of tweet.media.photos) {
        if (p.url && !photos.includes(p.url)) photos.push(p.url);
      }
    }

    // Check for Quoted Tweet
    if (tweet.quote) {
      const q = tweet.quote;
      quote = {
        id: q.id || extractTweetId(q.url || '') || '',
        url: q.url || (q.id ? `https://x.com/i/status/${q.id}` : ''),
        text: cleanTweetText(q.text),
        author: {
          name: q.author?.name || 'Twitter Kullanıcısı',
          screenName: q.author?.screen_name || '',
          avatarUrl: q.author?.avatar_url,
        },
        uploadDate: q.created_at ? new Date(q.created_at).toLocaleDateString('tr-TR') : undefined,
        hasMedia: !!(q.media?.videos?.length || q.media?.photos?.length),
      };

      // Also grab photos from quoted tweet if main has none
      if (photos.length === 0 && Array.isArray(q.media?.photos)) {
        for (const p of q.media.photos) {
          if (p.url && !photos.includes(p.url)) photos.push(p.url);
        }
      }
    }

    // Collect videos from main tweet, or from quoted tweet if main tweet has none!
    let rawVideos = tweet.media?.videos || tweet.media?.all?.filter((m: any) => m.type === 'video' || m.type === 'gif') || [];

    if (rawVideos.length === 0 && tweet.quote) {
      const qVideos = tweet.quote.media?.videos || tweet.quote.media?.all?.filter((m: any) => m.type === 'video' || m.type === 'gif') || [];
      if (qVideos.length > 0) {
        rawVideos = qVideos;
      }
    }

    if (rawVideos.length === 0 && hints?.streamUrl) {
      rawVideos.push({
        url: hints.streamUrl,
        thumbnail_url: hints.thumbnailUrl,
        variants: [{ url: hints.streamUrl, content_type: 'video/mp4' }],
      });
    }

    if (rawVideos.length > 0) {
      thumbnailUrl = rawVideos[0].thumbnail_url || thumbnailUrl;
      duration = Math.round(rawVideos[0].duration || 0);

      for (let vIdx = 0; vIdx < rawVideos.length; vIdx++) {
        const video = rawVideos[vIdx];
        const clipFormats: VideoFormat[] = [];
        const variants = (video.variants || video.formats || []).slice();

        // Sort variants by bitrate descending (highest quality first)
        variants.sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0));

        let hasMp4 = false;

        for (const v of variants) {
          if (!v.url || seenUrls.has(v.url)) continue;

          const isMp4 = v.content_type === 'video/mp4' || v.container === 'mp4' || /\.mp4(?:\?|$)/i.test(v.url);
          if (!isMp4) continue;

          hasMp4 = true;
          seenUrls.add(v.url);

          let w = video.width;
          let h = video.height;
          const dimMatch = v.url.match(/(?:vid|avc1)\/(\d+)x(\d+)/i) || v.url.match(/\/(\d+)x(\d+)\//);
          if (dimMatch) {
            w = parseInt(dimMatch[1], 10);
            h = parseInt(dimMatch[2], 10);
          }

          const baseLabel = resolveQualityLabel(v.url, w, h, v.bitrate);
          const displayLabel = rawVideos.length > 1 ? `Klip ${vIdx + 1} • ${baseLabel}` : baseLabel;

          const fmt: VideoFormat = {
            formatId: `tw-mp4-${vIdx}-${baseLabel.replace(/\s+/g, '_')}-${v.bitrate || 0}`,
            qualityLabel: displayLabel,
            resolution: w && h ? `${w}x${h}` : undefined,
            ext: 'mp4',
            hasVideo: true,
            hasAudio: true,
            isAdaptive: false,
            url: v.url,
            bitrate: v.bitrate,
          };

          formats.push(fmt);
          clipFormats.push(fmt);
        }

        // If no progressive MP4 was found, check if an m3u8 playlist exists
        if (!hasMp4) {
          const m3u8Variant = variants.find((v: any) => v.content_type?.includes('mpegURL') || /\.m3u8(?:\?|$)/i.test(v.url));
          if (m3u8Variant?.url && !seenUrls.has(m3u8Variant.url)) {
            seenUrls.add(m3u8Variant.url);
            try {
              const res = await fetch(m3u8Variant.url);
              const text = await res.text();
              if (isMasterPlaylist(text)) {
                const parsed = parseMasterM3u8(text, m3u8Variant.url);
                for (const s of parsed) {
                  let label = s.qualityLabel;
                  if (rawVideos.length > 1) label = `Klip ${vIdx + 1} • ${label}`;
                  const fmt: VideoFormat = {
                    formatId: `tw-hls-${vIdx}-${label}`,
                    qualityLabel: `${label} (HLS)`,
                    resolution: s.resolution,
                    ext: 'mp4',
                    hasVideo: true,
                    hasAudio: true,
                    isAdaptive: true,
                    url: s.url,
                    audioUrl: s.audioUrl,
                    bitrate: s.bitrate,
                  };
                  formats.push(fmt);
                  clipFormats.push(fmt);
                }
              }
            } catch {
              const fmt: VideoFormat = {
                formatId: `tw-hls-${vIdx}`,
                qualityLabel: rawVideos.length > 1 ? `Klip ${vIdx + 1} (HLS)` : 'Orijinal Kalite (HLS)',
                ext: 'mp4',
                hasVideo: true,
                hasAudio: true,
                isAdaptive: true,
                url: m3u8Variant.url,
              };
              formats.push(fmt);
              clipFormats.push(fmt);
            }
          }
        }

        videoClips.push({
          index: vIdx,
          id: video.id,
          thumbnailUrl: video.thumbnail_url || thumbnailUrl,
          duration: video.duration ? Math.round(video.duration) : undefined,
          durationFormatted: video.duration ? formatDuration(Math.round(video.duration)) : undefined,
          width: video.width,
          height: video.height,
          formats: clipFormats,
        });
      }
    }
  } else {
    // Source is vxtwitter
    rawTitle = cleanTweetText(data.text) || cleanTweetText(hints?.title) || DEFAULT_TITLE;
    channel = data.user_name ? `${data.user_name} (@${data.user_screen_name})` : DEFAULT_CHANNEL;
    channelUrl = `https://x.com/${data.user_screen_name || ''}`;
    channelAvatar = data.user_profile_image_url;
    description = data.text || '';
    if (data.likes) {
      viewCount = data.likes;
      viewCountFormatted = `${data.likes.toLocaleString('tr-TR')} beğeni`;
    }
    if (data.date) {
      uploadDate = new Date(data.date).toLocaleDateString('tr-TR');
    }

    // Collect photos
    const mediaList = data.media_extended || [];
    for (const m of mediaList) {
      if ((m.type === 'image' || m.type === 'photo') && m.url && !photos.includes(m.url)) {
        photos.push(m.url);
      }
    }

    // Check for quote tweet
    if (data.qrt) {
      const q = data.qrt;
      quote = {
        id: q.tweetID || extractTweetId(data.qrtURL || '') || '',
        url: data.qrtURL || (q.tweetID ? `https://x.com/i/status/${q.tweetID}` : ''),
        text: cleanTweetText(q.text),
        author: {
          name: q.user_name || 'Twitter Kullanıcısı',
          screenName: q.user_screen_name || '',
          avatarUrl: q.user_profile_image_url,
        },
        uploadDate: q.date ? new Date(q.date).toLocaleDateString('tr-TR') : undefined,
        hasMedia: !!(q.media_extended?.length),
      };
    }

    let videoMedia = mediaList.filter((m: any) => m.type === 'video' || m.type === 'gif');

    if (videoMedia.length === 0 && data.qrt?.media_extended) {
      const qVideos = data.qrt.media_extended.filter((m: any) => m.type === 'video' || m.type === 'gif');
      if (qVideos.length > 0) {
        videoMedia = qVideos;
      }
    }

    if (videoMedia.length === 0 && hints?.streamUrl) {
      videoMedia.push({
        url: hints.streamUrl,
        thumbnail_url: hints.thumbnailUrl || data.user_profile_image_url,
      });
    }

    if (videoMedia.length > 0) {
      thumbnailUrl = videoMedia[0]?.thumbnail_url || thumbnailUrl;
      duration = Math.round((videoMedia[0]?.duration_millis || 0) / 1000);

      for (let idx = 0; idx < videoMedia.length; idx++) {
        const vm = videoMedia[idx];
        if (!vm.url || seenUrls.has(vm.url)) continue;
        seenUrls.add(vm.url);

        const w = vm.size?.width;
        const h = vm.size?.height;
        const baseLabel = resolveQualityLabel(vm.url, w, h);
        const displayLabel = videoMedia.length > 1 ? `Klip ${idx + 1} • ${baseLabel}` : baseLabel;

        const fmt: VideoFormat = {
          formatId: `tw-video-${idx}-${h || 'orig'}`,
          qualityLabel: displayLabel,
          resolution: w && h ? `${w}x${h}` : undefined,
          ext: 'mp4',
          hasVideo: true,
          hasAudio: true,
          isAdaptive: false,
          url: vm.url,
        };

        formats.push(fmt);
        videoClips.push({
          index: idx,
          thumbnailUrl: vm.thumbnail_url || thumbnailUrl,
          duration: vm.duration_millis ? Math.round(vm.duration_millis / 1000) : undefined,
          durationFormatted: vm.duration_millis ? formatDuration(Math.round(vm.duration_millis / 1000)) : undefined,
          width: w,
          height: h,
          formats: [fmt],
        });
      }
    }
  }

  // If extension sniffed an m3u8 playlist on the active tab, parse it to ensure all qualities exist
  if (hints?.streamUrl && /\.m3u8(?:\?|$)/i.test(hints.streamUrl) && formats.length <= 1) {
    try {
      const res = await fetch(hints.streamUrl);
      const manifestText = await res.text();
      if (isMasterPlaylist(manifestText)) {
        const parsed = parseMasterM3u8(manifestText, hints.streamUrl);
        for (const s of parsed) {
          if (!formats.some(f => f.qualityLabel.includes(s.qualityLabel))) {
            formats.push({
              formatId: `tw-hls-sniffed-${s.qualityLabel}`,
              qualityLabel: `${s.qualityLabel} (HLS)`,
              resolution: s.resolution,
              ext: 'mp4',
              hasVideo: true,
              hasAudio: true,
              isAdaptive: true,
              url: s.url,
              audioUrl: s.audioUrl,
              bitrate: s.bitrate,
            });
          }
        }
      }
    } catch {}
  }

  // Sort formats highest quality first
  formats.sort((a, b) => {
    const ha = parseInt(a.qualityLabel.match(/(\d+)p/)?.[1] || '0', 10);
    const hb = parseInt(b.qualityLabel.match(/(\d+)p/)?.[1] || '0', 10);
    if (hb !== ha) return hb - ha;
    return (b.bitrate || 0) - (a.bitrate || 0);
  });

  const bestFormat = formats.find(f => !f.isAdaptive) || formats[0];

  const audioFormats: VideoFormat[] = bestFormat
    ? [
        {
          formatId: 'tw-audio-m4a',
          qualityLabel: 'Orijinal Ses (M4A)',
          ext: 'm4a',
          hasVideo: false,
          hasAudio: true,
          isAdaptive: bestFormat.isAdaptive,
          bitrate: 128000,
          url: bestFormat.url,
          audioUrl: bestFormat.audioUrl,
        },
      ]
    : [];

  return {
    id: tweetId,
    title: rawTitle,
    channel,
    channelUrl,
    channelAvatar,
    duration,
    durationFormatted: formatDuration(duration),
    viewCount,
    viewCountFormatted,
    uploadDate,
    thumbnailUrl,
    description,
    formats,
    audioFormats,
    subtitles: [],
    originalUrl: url,
    platform: 'twitter',
    quote,
    photos: photos.length > 0 ? photos : undefined,
    videoClips: videoClips.length > 0 ? videoClips : undefined,
    tweet: tweetMeta,
  };
}
