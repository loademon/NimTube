import React, { useState } from 'react';
import { Camera, Check, Loader2 } from 'lucide-react';
import type { VideoInfo, TweetMeta, TweetMediaItem, TweetVerification } from '../core/types';
import { Language } from '../core/i18n';
import { renderElementToPng } from '../core/render/domToPng';

/**
 * Tweet card drawn locally from the extracted tweet data, matching the layout of
 * X's dark embedded post. It is styled with inline styles only, on purpose: the
 * PNG export serializes this subtree into an SVG that cannot see the app's CSS.
 */

interface TwitterCardProps {
  video: VideoInfo;
  lang: Language;
}

// Measured from X's dark embedded post.
const C = {
  bg: 'rgb(21, 32, 43)',
  border: 'rgb(66, 83, 100)',
  mediaBorder: 'rgb(56, 68, 77)',
  pillBorder: 'rgb(83, 100, 113)',
  text: 'rgb(247, 249, 249)',
  muted: 'rgb(139, 152, 165)',
  link: 'rgb(107, 201, 251)',
  blue: 'rgb(29, 155, 240)',
  pink: 'rgb(249, 24, 128)',
} as const;

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const CARD_EXPORT_WIDTH = 550;

const ICON = {
  x: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
  play: 'M21 12L4 2v20l17-10z',
  info: 'M13.5 8.5c0 .83-.67 1.5-1.5 1.5s-1.5-.67-1.5-1.5S11.17 7 12 7s1.5.67 1.5 1.5zM13 17v-5h-2v5h2zm-1 5.25c5.66 0 10.25-4.59 10.25-10.25S17.66 1.75 12 1.75 1.75 6.34 1.75 12 6.34 22.25 12 22.25zM20.25 12c0 4.56-3.69 8.25-8.25 8.25S3.75 16.56 3.75 12 7.44 3.75 12 3.75s8.25 3.69 8.25 8.25z',
  heart:
    'M20.884 13.19c-1.351 2.48-4.001 5.12-8.379 7.67l-.503.3-.504-.3c-4.379-2.55-7.029-5.19-8.382-7.67-1.36-2.5-1.41-4.86-.514-6.67.887-1.79 2.647-2.91 4.601-3.01 1.651-.09 3.368.56 4.798 2.01 1.429-1.45 3.146-2.1 4.796-2.01 1.954.1 3.714 1.22 4.601 3.01.896 1.81.846 4.17-.514 6.67z',
  reply:
    'M1.751 10c0-4.42 3.584-8 8.005-8h4.366c4.49 0 8.129 3.64 8.129 8.13 0 2.96-1.607 5.68-4.196 7.11l-8.054 4.46v-3.69h-.067c-4.49.1-8.183-3.51-8.183-8.01z',
  link: 'M18.36 5.64c-1.95-1.96-5.11-1.96-7.07 0L9.88 7.05 8.46 5.64l1.42-1.42c2.73-2.73 7.16-2.73 9.9 0 2.73 2.74 2.73 7.17 0 9.9l-1.42 1.42-1.41-1.42 1.41-1.41c1.96-1.96 1.96-5.12 0-7.07zm-2.12 3.53l-7.07 7.07-1.41-1.41 7.07-7.07 1.41 1.41zm-12.02.71l1.42-1.42 1.41 1.42-1.41 1.41c-1.96 1.96-1.96 5.12 0 7.07 1.95 1.96 5.11 1.96 7.07 0l1.41-1.41 1.42 1.41-1.42 1.42c-2.73 2.73-7.16 2.73-9.9 0-2.73-2.74-2.73-7.17 0-9.9z',
  // 22x22 view boxes
  verifiedRound:
    'M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z',
  verifiedSquare:
    'M12.05 2.056c-.568-.608-1.532-.608-2.1 0l-1.393 1.49c-.284.303-.685.47-1.1.455L5.42 3.932c-.832-.028-1.514.654-1.486 1.486l.069 2.039c.014.415-.152.816-.456 1.1l-1.49 1.392c-.608.568-.608 1.533 0 2.101l1.49 1.393c.304.284.47.684.456 1.1l-.07 2.038c-.027.832.655 1.514 1.487 1.486l2.038-.069c.415-.014.816.152 1.1.455l1.392 1.49c.569.609 1.533.609 2.102 0l1.393-1.49c.283-.303.684-.47 1.099-.455l2.038.069c.832.028 1.515-.654 1.486-1.486L18 14.542c-.015-.415.152-.815.455-1.099l1.49-1.393c.608-.568.608-1.533 0-2.101l-1.49-1.393c-.303-.283-.47-.684-.455-1.1l.068-2.038c.029-.832-.654-1.514-1.486-1.486l-2.038.07c-.415.013-.816-.153-1.1-.456zm-5.817 9.367l3.429 3.428 5.683-6.206-1.347-1.247-4.4 4.795-2.072-2.072z',
} as const;

const STRINGS = {
  tr: {
    follow: 'Takip et',
    reply: 'Yanıtla',
    copyLink: 'Bağlantıyı kopyala',
    copied: 'Kopyalandı',
    watchOnX: "X'te izle",
    readReplies: (n: string) => `${n} yanıtı oku`,
    readMore: "X'te daha fazlasını oku",
    cardLabel: 'Tweet Kartı',
    screenshot: 'Ekran Görüntüsü Al (PNG)',
    screenshotTitle: 'Kartın Ekran Görüntüsünü İndir (PNG)',
    capturing: 'Hazırlanıyor...',
    saved: 'Kaydedildi',
    captureFailed: 'Ekran görüntüsü oluşturulamadı.',
  },
  en: {
    follow: 'Follow',
    reply: 'Reply',
    copyLink: 'Copy link to post',
    copied: 'Copied',
    watchOnX: 'Watch on X',
    readReplies: (n: string) => `Read ${n} replies`,
    readMore: 'Read more on X',
    cardLabel: 'Tweet Card',
    screenshot: 'Screenshot (PNG)',
    screenshotTitle: 'Download Card Screenshot (PNG)',
    capturing: 'Rendering...',
    saved: 'Saved',
    captureFailed: 'Could not create the screenshot.',
  },
} as const;

/** Renders the on-screen tweet card to a PNG at X's native embed width. */
export async function captureTweetCardPng(): Promise<Blob | null> {
  const card = document.querySelector<HTMLElement>('[data-tweet-card]');
  if (!card) return null;
  return renderElementToPng(card, { width: CARD_EXPORT_WIDTH, scale: 2 });
}

function localeOf(lang: Language): string {
  return lang === 'tr' ? 'tr-TR' : 'en-US';
}

/** 3360 -> "3.3K" (X truncates rather than rounds). */
function formatCount(value: number, lang: Language): string {
  try {
    return new Intl.NumberFormat(localeOf(lang), {
      notation: 'compact',
      maximumFractionDigits: 1,
      roundingMode: 'trunc',
    } as Intl.NumberFormatOptions).format(value);
  } catch {
    return String(value);
  }
}

function formatTimestamp(ms: number, lang: Language): string {
  const date = new Date(ms);
  const locale = localeOf(lang);
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
  const day = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
  return `${time} · ${day}`;
}

function formatShortDate(ms: number, lang: Language): string {
  return new Intl.DateTimeFormat(localeOf(lang), { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(ms));
}

/** pbs.twimg.com serves originals at full size; the card only needs a medium rendition. */
function cardImageUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === 'pbs.twimg.com' && u.pathname.startsWith('/media/') && u.searchParams.has('name')) {
      u.searchParams.set('name', 'medium');
      return u.toString();
    }
  } catch {}
  return url;
}

/** Card data for inputs that carry no tweet payload (e.g. a bare video.twimg.com link). */
function fallbackMeta(video: VideoInfo): TweetMeta {
  const handle = video.channel.match(/@(\w+)/)?.[1] || '';
  const hasPoster = !!video.thumbnailUrl && !/favicons\//.test(video.thumbnailUrl);
  return {
    url: video.originalUrl,
    authorName: video.channel.replace(/\s*\(@[^)]+\)/, ''),
    authorHandle: handle,
    avatarUrl: video.channelAvatar,
    text: video.description || video.title,
    media: hasPoster ? [{ type: 'video', url: video.thumbnailUrl }] : [],
  };
}

const Icon: React.FC<{
  d: string;
  size: number;
  color: string;
  viewBox?: string;
  evenOdd?: boolean;
  style?: React.CSSProperties;
}> = ({ d, size, color, viewBox = '0 0 24 24', evenOdd, style }) => (
  <svg viewBox={viewBox} width={size} height={size} aria-hidden="true" style={{ flexShrink: 0, ...style }}>
    <path d={d} fill={color} fillRule={evenOdd ? 'evenodd' : undefined} clipRule={evenOdd ? 'evenodd' : undefined} />
  </svg>
);

const VerifiedBadge: React.FC<{ kind: TweetVerification; size: number }> = ({ kind, size }) => (
  <Icon
    d={kind === 'blue' ? ICON.verifiedRound : ICON.verifiedSquare}
    size={size}
    viewBox="0 0 22 22"
    evenOdd={kind !== 'blue'}
    color={kind === 'blue' ? C.blue : kind === 'business' ? 'rgb(226, 183, 25)' : 'rgb(130, 154, 171)'}
    style={{ marginLeft: 2 }}
  />
);

const Avatar: React.FC<{ url?: string; name: string; size: number }> = ({ url, name, size }) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: 9999,
      overflow: 'hidden',
      flexShrink: 0,
      background: C.mediaBorder,
      color: C.text,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontWeight: 700,
      fontSize: Math.round(size * 0.42),
      lineHeight: 1,
    }}
  >
    {url ? (
      <img src={url} alt="" referrerPolicy="no-referrer" style={{ width: size, height: size, objectFit: 'cover' }} />
    ) : (
      name.charAt(0).toUpperCase()
    )}
  </div>
);

/** Tweet body with links, mentions and hashtags tinted the way X does. */
const TweetText: React.FC<{ meta: TweetMeta }> = ({ meta }) => {
  const nodes: React.ReactNode[] = [];
  const pattern = /https?:\/\/[^\s]+|[@#][\p{L}\p{N}_]+/gu;
  const text = meta.text;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    let token = match[0];
    const start = match.index;
    const isUrl = token.startsWith('http');

    // "foo@bar" and "a#b" are not mentions or hashtags.
    if (!isUrl && start > 0 && /[\p{L}\p{N}_]/u.test(text[start - 1])) continue;

    if (isUrl) {
      // Sentence punctuation right after a link is not part of it.
      token = token.replace(/[.,!?;:)\]]+$/, '');
      pattern.lastIndex = start + token.length;
    }

    if (start > cursor) nodes.push(text.slice(cursor, start));

    let href: string;
    let label: string;
    if (isUrl) {
      href = token;
      const bare = token.replace(/^https?:\/\/(?:www\.)?/, '');
      label = meta.linkDisplay?.[token] || (bare.length > 32 ? `${bare.slice(0, 31)}…` : bare);
    } else if (token.startsWith('@')) {
      href = `https://x.com/${token.slice(1)}`;
      label = token;
    } else {
      href = `https://x.com/hashtag/${encodeURIComponent(token.slice(1))}`;
      label = token;
    }

    nodes.push(
      <a key={start} href={href} target="_blank" rel="noreferrer" style={{ color: C.link, textDecoration: 'none' }}>
        {label}
      </a>
    );
    cursor = start + token.length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));

  return <>{nodes}</>;
};

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Markup for the inline player frame. video.twimg.com rejects requests that carry
 * another site's Referer, and <video> has no referrerpolicy attribute of its own,
 * so the player lives in a tiny document whose policy is "no-referrer".
 */
function playerDocument(item: TweetMediaItem): string {
  const flags = item.type === 'gif' ? 'autoplay loop muted playsinline' : 'controls autoplay playsinline';
  return (
    '<!doctype html><meta name="referrer" content="no-referrer">' +
    '<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}video{display:block;width:100%;height:100%}</style>' +
    `<video ${flags} poster="${escapeAttr(cardImageUrl(item.url))}" src="${escapeAttr(item.videoUrl || '')}"></video>`
  );
}

const MediaTile: React.FC<{ item: TweetMediaItem; tweetUrl: string; watchLabel: string; compact: boolean }> = ({
  item,
  tweetUrl,
  watchLabel,
  compact,
}) => {
  const [playing, setPlaying] = useState(false);
  const isVideo = item.type !== 'photo';
  const playSize = compact ? 43 : 67;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: '#000' }}>
      <img
        src={cardImageUrl(item.url)}
        alt=""
        referrerPolicy="no-referrer"
        style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', objectFit: 'cover' }}
      />

      {isVideo && (
        <>
          <div
            role={item.videoUrl ? 'button' : undefined}
            onClick={item.videoUrl ? () => setPlaying(true) : undefined}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: item.videoUrl ? 'pointer' : 'default',
            }}
          >
            <div
              style={{
                width: playSize,
                height: playSize,
                borderRadius: 9999,
                background: C.blue,
                border: `${compact ? 3 : 4}px solid rgb(255, 255, 255)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon d={ICON.play} size={Math.round(playSize / 2)} color="rgb(255, 255, 255)" style={{ marginLeft: 3 }} />
            </div>
          </div>

          {!compact && (
            <a
              href={tweetUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                position: 'absolute',
                top: 12,
                right: 8,
                height: 32,
                padding: '0 16px',
                borderRadius: 9999,
                background: 'rgba(15, 20, 25, 0.75)',
                display: 'flex',
                alignItems: 'center',
                color: 'rgb(255, 255, 255)',
                fontSize: 14,
                lineHeight: '16px',
                fontWeight: 700,
                textDecoration: 'none',
                whiteSpace: 'nowrap',
              }}
            >
              {watchLabel}
            </a>
          )}

          {playing && item.videoUrl && (
            <iframe
              data-snapshot-ignore
              title="video"
              srcDoc={playerDocument(item)}
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', border: 0, background: '#000' }}
            />
          )}
        </>
      )}
    </div>
  );
};

/** One item keeps its own shape; several are tiled the way X tiles them. */
const MediaGrid: React.FC<{ media: TweetMediaItem[]; tweetUrl: string; watchLabel: string }> = ({
  media,
  tweetUrl,
  watchLabel,
}) => {
  const items = media.slice(0, 4);
  if (items.length === 0) return null;

  if (items.length === 1) {
    const { width, height } = items[0];
    const ratio = width && height ? Math.min(5, Math.max(0.75, width / height)) : 16 / 9;
    return (
      <div style={{ width: '100%', aspectRatio: String(ratio) }}>
        <MediaTile item={items[0]} tweetUrl={tweetUrl} watchLabel={watchLabel} compact={false} />
      </div>
    );
  }

  return (
    <div
      style={{
        width: '100%',
        aspectRatio: '16 / 9',
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gridTemplateRows: items.length === 2 ? '1fr' : '1fr 1fr',
        gap: 2,
      }}
    >
      {items.map((item, idx) => (
        <div key={idx} style={{ minWidth: 0, minHeight: 0, gridRow: items.length === 3 && idx === 0 ? '1 / span 2' : undefined }}>
          <MediaTile item={item} tweetUrl={tweetUrl} watchLabel={watchLabel} compact />
        </div>
      ))}
    </div>
  );
};

const QuoteCard: React.FC<{ quote: TweetMeta; lang: Language; watchLabel: string }> = ({ quote, lang, watchLabel }) => (
  <div style={{ marginTop: 12, border: `1px solid ${C.mediaBorder}`, borderRadius: 12, overflow: 'hidden' }}>
    <div style={{ padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', fontSize: 15, lineHeight: '20px', minWidth: 0 }}>
        <Avatar url={quote.avatarUrl} name={quote.authorName} size={20} />
        <span
          style={{
            marginLeft: 4,
            fontWeight: 700,
            color: C.text,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {quote.authorName}
        </span>
        {quote.verified && <VerifiedBadge kind={quote.verified} size={16} />}
        <span style={{ marginLeft: 4, color: C.muted, whiteSpace: 'nowrap', flexShrink: 0 }}>
          {quote.authorHandle ? `@${quote.authorHandle}` : ''}
          {quote.createdAt ? ` · ${formatShortDate(quote.createdAt, lang)}` : ''}
        </span>
      </div>
      {quote.text && (
        <div
          style={{
            marginTop: 4,
            fontSize: 15,
            lineHeight: '20px',
            color: C.text,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'break-word',
          }}
        >
          <TweetText meta={quote} />
        </div>
      )}
    </div>
    <MediaGrid media={quote.media} tweetUrl={quote.url} watchLabel={watchLabel} />
  </div>
);

const actionLabelStyle: React.CSSProperties = {
  marginLeft: 4,
  fontSize: 14,
  lineHeight: '16px',
  fontWeight: 700,
  color: C.muted,
  whiteSpace: 'nowrap',
};

const actionIconBoxStyle: React.CSSProperties = {
  width: 32,
  height: 32,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
};

export const TwitterCard: React.FC<TwitterCardProps> = ({ video, lang }) => {
  const t = STRINGS[lang === 'tr' ? 'tr' : 'en'];
  const meta = video.tweet || fallbackMeta(video);
  const profileUrl = meta.authorHandle ? `https://x.com/${meta.authorHandle}` : meta.url;

  const [isCapturing, setIsCapturing] = useState(false);
  const [capturedOk, setCapturedOk] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const handleScreenshot = async () => {
    setIsCapturing(true);
    try {
      const blob = await captureTweetCardPng();
      if (!blob) throw new Error(t.captureFailed);

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `twitter-${video.id || 'card'}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);

      setCapturedOk(true);
      setTimeout(() => setCapturedOk(false), 2000);
    } catch (e: any) {
      alert(e?.message || t.captureFailed);
    } finally {
      setIsCapturing(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(meta.url);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {}
  };

  return (
    <div id="twitter-embed-card" className="w-full flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-medium text-zinc-500 font-mono">{t.cardLabel}</span>
        <button
          type="button"
          onClick={handleScreenshot}
          disabled={isCapturing}
          title={t.screenshotTitle}
          className="px-2.5 py-1 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-all flex items-center gap-1.5 shadow-sm"
        >
          {isCapturing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t.capturing}</span>
            </>
          ) : capturedOk ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400">{t.saved}</span>
            </>
          ) : (
            <>
              <Camera className="w-3.5 h-3.5 text-zinc-400" />
              <span>{t.screenshot}</span>
            </>
          )}
        </button>
      </div>

      <div className="w-full flex justify-center">
        {/* Everything below is inline-styled so the PNG export can reproduce it. */}
        <div
          key={video.id || video.originalUrl}
          data-tweet-card
          style={{
            width: '100%',
            maxWidth: CARD_EXPORT_WIDTH,
            minWidth: 250,
            border: `1px solid ${C.border}`,
            borderRadius: 12,
            overflow: 'hidden',
            background: C.bg,
            fontFamily: FONT,
            textAlign: 'left',
          }}
        >
          <article style={{ display: 'flex', flexDirection: 'column', padding: '12px 16px 4px', background: C.bg }}>
            {/* Author */}
            <div style={{ display: 'flex', paddingBottom: 12 }}>
              <a href={profileUrl} target="_blank" rel="noreferrer" style={{ flexShrink: 0, textDecoration: 'none' }}>
                <Avatar url={meta.avatarUrl} name={meta.authorName} size={48} />
              </a>
              <div
                style={{
                  margin: '0 4px',
                  minWidth: 0,
                  flex: '1 1 0%',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  fontSize: 15,
                  lineHeight: '20px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
                  <a
                    href={profileUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      fontWeight: 700,
                      color: C.text,
                      textDecoration: 'none',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {meta.authorName}
                  </a>
                  {meta.verified && <VerifiedBadge kind={meta.verified} size={18.75} />}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', minWidth: 0, color: C.muted }}>
                  {meta.authorHandle && (
                    <>
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        @{meta.authorHandle}
                      </span>
                      <span style={{ padding: '0 4px' }}>·</span>
                    </>
                  )}
                  <a
                    href={profileUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontWeight: 700, color: C.link, textDecoration: 'none', whiteSpace: 'nowrap' }}
                  >
                    {t.follow}
                  </a>
                </div>
              </div>
              <a
                href={meta.url}
                target="_blank"
                rel="noreferrer"
                aria-label="X"
                style={{ flexShrink: 0, alignSelf: 'flex-start', textDecoration: 'none' }}
              >
                <Icon d={ICON.x} size={25} color={C.text} />
              </a>
            </div>

            {/* Body */}
            {meta.text && (
              <div
                style={{
                  fontSize: 20,
                  lineHeight: '24px',
                  fontWeight: 400,
                  color: C.text,
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'break-word',
                }}
              >
                <TweetText meta={meta} />
              </div>
            )}

            {/* Media */}
            {meta.media.length > 0 && (
              <div
                style={{
                  marginTop: 12,
                  border: `1px solid ${C.mediaBorder}`,
                  borderRadius: 12,
                  overflow: 'hidden',
                }}
              >
                <MediaGrid media={meta.media} tweetUrl={meta.url} watchLabel={t.watchOnX} />
              </div>
            )}

            {meta.quote && <QuoteCard quote={meta.quote} lang={lang} watchLabel={t.watchOnX} />}

            {/* Timestamp */}
            <div style={{ display: 'flex', alignItems: 'center', marginTop: 2, height: 32 }}>
              <a
                href={meta.url}
                target="_blank"
                rel="noreferrer"
                style={{ fontSize: 15, lineHeight: '20px', color: C.muted, textDecoration: 'none', whiteSpace: 'nowrap' }}
              >
                {meta.createdAt ? formatTimestamp(meta.createdAt, lang) : video.uploadDate}
              </a>
              <div style={{ ...actionIconBoxStyle, marginLeft: 'auto', marginRight: -4 }}>
                <Icon d={ICON.info} size={20} color={C.muted} />
              </div>
            </div>

            {/* Actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                marginTop: 4,
                paddingTop: 4,
                borderTop: `1px solid ${C.border}`,
                overflow: 'hidden',
              }}
            >
              <a
                href={meta.url}
                target="_blank"
                rel="noreferrer"
                style={{ display: 'flex', alignItems: 'center', marginRight: 20, textDecoration: 'none' }}
              >
                <div style={{ ...actionIconBoxStyle, marginLeft: -4 }}>
                  <Icon d={ICON.heart} size={20} color={C.pink} />
                </div>
                {typeof meta.likes === 'number' && <span style={actionLabelStyle}>{formatCount(meta.likes, lang)}</span>}
              </a>
              <a
                href={meta.url}
                target="_blank"
                rel="noreferrer"
                style={{ display: 'flex', alignItems: 'center', marginRight: 20, textDecoration: 'none' }}
              >
                <div style={actionIconBoxStyle}>
                  <Icon d={ICON.reply} size={20} color={C.blue} />
                </div>
                <span style={actionLabelStyle}>{t.reply}</span>
              </a>
              <div
                role="button"
                onClick={handleCopyLink}
                style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', minWidth: 0 }}
              >
                <div style={{ ...actionIconBoxStyle, marginLeft: -4 }}>
                  <Icon d={ICON.link} size={20} color={C.muted} />
                </div>
                <span style={actionLabelStyle}>{linkCopied ? t.copied : t.copyLink}</span>
              </div>
            </div>

            {/* Conversation link */}
            <div style={{ padding: '4px 0 12px' }}>
              <a
                href={meta.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: 32,
                  padding: '0 16px',
                  border: `1px solid ${C.pillBorder}`,
                  borderRadius: 9999,
                  fontSize: 14,
                  lineHeight: '16px',
                  fontWeight: 700,
                  color: C.link,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {meta.replies ? t.readReplies(formatCount(meta.replies, lang)) : t.readMore}
              </a>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
};
