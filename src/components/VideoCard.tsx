import React from 'react';
import { ExternalLink, Quote } from 'lucide-react';
import type { VideoInfo } from '../core/types';
import { translations, Language } from '../core/i18n';

interface VideoCardProps {
  video: VideoInfo;
  lang: Language;
}

export const VideoCard: React.FC<VideoCardProps> = ({ video, lang }) => {
  const t = translations[lang].card;

  return (
    <div className="pro-card p-4">
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
        {/* Thumbnail / Media Preview */}
        {video.thumbnailUrl && (
          <div className="relative shrink-0 w-full sm:w-48 aspect-video rounded-lg overflow-hidden bg-zinc-800 border border-zinc-800">
            <img
              src={video.thumbnailUrl}
              alt={video.title}
              className="w-full h-full object-cover"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
            {video.duration > 0 && (
              <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 bg-black/85 rounded text-[10px] font-mono text-zinc-200">
                {video.durationFormatted}
              </div>
            )}
          </div>
        )}

        {/* Info */}
        <div className="flex-1 min-w-0">
          <h2 className="text-sm sm:text-base font-medium text-zinc-100 light:text-zinc-900 leading-snug line-clamp-3 mb-1.5">
            {video.title}
          </h2>

          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 light:text-zinc-500">
            <a
              href={video.channelUrl}
              target="_blank"
              rel="noreferrer"
              className="text-zinc-300 light:text-zinc-700 hover:underline flex items-center gap-1.5 font-medium truncate max-w-[240px]"
            >
              {video.channelAvatar && (
                <img
                  src={video.channelAvatar}
                  alt={video.channel}
                  className="w-4 h-4 rounded-full shrink-0"
                />
              )}
              <span>{video.channel}</span>
              <ExternalLink className="w-2.5 h-2.5 opacity-60 shrink-0" />
            </a>

            {video.viewCount > 0 && (
              <>
                <span>•</span>
                <span>
                  {video.viewCountFormatted || `${video.viewCount.toLocaleString()} ${t.views}`}
                </span>
              </>
            )}

            {video.uploadDate && (
              <>
                <span>•</span>
                <span>{video.uploadDate}</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* --- Quoted Tweet (Alıntı Tweet) Box --- */}
      {video.quote && (
        <div className="mt-3.5 pt-3 border-t border-zinc-800/80 light:border-zinc-200">
          <div className="p-3 rounded-xl bg-zinc-900/60 light:bg-zinc-50 border border-zinc-800/80 light:border-zinc-200">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2">
                {video.quote.author.avatarUrl ? (
                  <img
                    src={video.quote.author.avatarUrl}
                    alt={video.quote.author.name}
                    className="w-4 h-4 rounded-full shrink-0"
                  />
                ) : (
                  <Quote className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
                <span className="text-xs font-semibold text-zinc-200 light:text-zinc-800">
                  {video.quote.author.name}
                </span>
                <span className="text-[11px] text-zinc-500 font-mono">
                  @{video.quote.author.screenName}
                </span>
              </div>

              {video.quote.url && (
                <a
                  href={video.quote.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-zinc-500 hover:text-zinc-300 flex items-center gap-1"
                >
                  <span>{lang === 'tr' ? 'Orijinal Tweet' : 'Original Tweet'}</span>
                  <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                </a>
              )}
            </div>

            <p className="text-xs text-zinc-300 light:text-zinc-700 leading-relaxed">
              {video.quote.text}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
