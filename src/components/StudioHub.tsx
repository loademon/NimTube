import React, { useState, useRef } from 'react';
import {
  Download,
  Copy,
  Check,
  Film,
  Camera,
  Image as ImageIcon,
  FileText,
  Share2,
} from 'lucide-react';
import type { VideoInfo, VideoFormat, SubtitleTrack, AppSettings } from '../core/types';
import { Language, translations } from '../core/i18n';
import { FormatSelector } from './FormatSelector';
import { captureTweetCardPng } from './TwitterCard';

interface StudioHubProps {
  video: VideoInfo;
  settings: AppSettings;
  isDownloading: boolean;
  onDownloadVideo: (format: VideoFormat) => void;
  onDownloadAudio: (format: VideoFormat, targetType: 'mp3' | 'm4a') => void;
  onDownloadSubtitle: (subtitle: SubtitleTrack) => void;
  onUpdateSettings?: (partial: Partial<AppSettings>) => void;
  lang: Language;
  initialClipIndex?: number | null;
}

export const StudioHub: React.FC<StudioHubProps> = ({
  video,
  settings,
  isDownloading,
  onDownloadVideo,
  onDownloadAudio,
  onDownloadSubtitle,
  onUpdateSettings,
  lang,
  initialClipIndex,
}) => {
  const isTr = lang === 'tr';
  const hasVideos = video.formats && video.formats.length > 0;
  const hasPhotos = video.photos && video.photos.length > 0;
  const isTwitter =
    video.platform === 'twitter' ||
    video.originalUrl.includes('twitter.com') ||
    video.originalUrl.includes('x.com');

  // Multi-video clips
  const hasClips = video.videoClips && video.videoClips.length > 1;
  const [selectedClipIndex, setSelectedClipIndex] = useState<number | null>(initialClipIndex ?? null);

  React.useEffect(() => {
    if (initialClipIndex !== undefined) {
      setSelectedClipIndex(initialClipIndex);
    }
  }, [initialClipIndex]);

  // Default active tool tab:
  // If video exists -> 'video', else if twitter -> 'card', else if photos -> 'photos', else 'text'
  const defaultTab: 'video' | 'card' | 'photos' | 'text' = hasVideos
    ? 'video'
    : isTwitter
    ? 'card'
    : hasPhotos
    ? 'photos'
    : 'text';

  const [activeTab, setActiveTab] = useState<'video' | 'card' | 'photos' | 'text'>(defaultTab);
  const [copiedText, setCopiedText] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [downloadingPhotoIndex, setDownloadingPhotoIndex] = useState<number | null>(null);

  const handleCopyText = async () => {
    const text = video.description || video.title;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2000);
    } catch {}
  };

  const handleDownloadPhoto = async (photoUrl: string, idx: number) => {
    setDownloadingPhotoIndex(idx);
    try {
      let origUrl = photoUrl;
      if (origUrl.includes('twimg.com')) {
        try {
          const u = new URL(origUrl);
          u.searchParams.set('name', 'orig');
          origUrl = u.toString();
        } catch {}
      }

      const res = await fetch(origUrl);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `twitter-photo-${video.id || 'media'}-${idx + 1}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(photoUrl, '_blank');
    } finally {
      setDownloadingPhotoIndex(null);
    }
  };

  const handleExportPng = async (action: 'download' | 'copy') => {
    setIsExportingPng(true);
    try {
      // Renders the on-screen tweet card to PNG in the page itself (no extension needed)
      const blob = await captureTweetCardPng();
      if (!blob) {
        alert(isTr ? 'Ekrandaki tweet kartı bulunamadı.' : 'Tweet card not found on screen.');
        return;
      }

      if (action === 'copy' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          alert(isTr ? 'Ekran görüntüsü panoya kopyalandı.' : 'Screenshot copied to clipboard.');
          return;
        } catch {}
      }

      // Download
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `twitter-${video.id || 'card'}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      alert(err?.message || (isTr ? 'Ekran görüntüsü alınamadı.' : 'Could not capture screenshot.'));
    } finally {
      setIsExportingPng(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* --- Minimalist Studio Segmented Control --- */}
      <div className="flex items-center justify-between gap-2 p-1 h-11 bg-zinc-900/90 rounded-xl border border-zinc-800">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {hasVideos && (
            <button
              onClick={() => setActiveTab('video')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 shrink-0 ${
                activeTab === 'video'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>{isTr ? 'Video & Ses' : 'Video & Audio'}</span>
            </button>
          )}

          {isTwitter && (
            <button
              onClick={() => setActiveTab('card')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 shrink-0 ${
                activeTab === 'card'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{isTr ? 'Görsel Kart' : 'Tweet Card'}</span>
            </button>
          )}

          {hasPhotos && (
            <button
              onClick={() => setActiveTab('photos')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 shrink-0 ${
                activeTab === 'photos'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>
                {isTr ? 'Fotoğraflar' : 'Photos'} ({video.photos!.length})
              </span>
            </button>
          )}

          <button
            onClick={() => setActiveTab('text')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 shrink-0 ${
              activeTab === 'text'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{isTr ? 'Metin' : 'Text'}</span>
          </button>
        </div>

        {/* Clip selector badge if multi-video */}
        {hasClips && activeTab === 'video' && (
          <div className="flex items-center gap-1 pr-1 shrink-0">
            <span className="text-[11px] text-zinc-500 font-mono hidden sm:inline">
              {video.videoClips!.length} {isTr ? 'klip' : 'clips'}
            </span>
          </div>
        )}
      </div>

      {/* --- Clip Switcher Sub-Bar (When multiple video clips exist) --- */}
      {hasClips && activeTab === 'video' && (
        <div className="flex items-center gap-1.5 p-2 bg-zinc-900/40 rounded-xl border border-zinc-800/60 overflow-x-auto no-scrollbar">
          <span className="text-[11px] font-medium text-zinc-500 px-1.5 shrink-0">
            {isTr ? 'Klipler:' : 'Clips:'}
          </span>
          <button
            onClick={() => setSelectedClipIndex(null)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all shrink-0 ${
              selectedClipIndex === null
                ? 'bg-zinc-700 text-white'
                : 'text-zinc-400 hover:text-zinc-200 bg-zinc-800/40'
            }`}
          >
            {isTr ? 'Tümü' : 'All'}
          </button>

          {video.videoClips!.map((clip) => (
            <button
              key={clip.index}
              onClick={() => setSelectedClipIndex(clip.index)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all shrink-0 flex items-center gap-1 ${
                selectedClipIndex === clip.index
                  ? 'bg-zinc-200 text-zinc-900 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 bg-zinc-800/40'
              }`}
            >
              <span>{isTr ? `Klip ${clip.index + 1}` : `Clip ${clip.index + 1}`}</span>
              {clip.durationFormatted && (
                <span className="text-[10px] opacity-70 font-mono">({clip.durationFormatted})</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* --- Active Tool Content (Directly In-Page, Zero Modals) --- */}
      {activeTab === 'video' && (
        <FormatSelector
          video={video}
          settings={settings}
          isDownloading={isDownloading}
          onDownloadVideo={onDownloadVideo}
          onDownloadAudio={onDownloadAudio}
          onDownloadSubtitle={onDownloadSubtitle}
          onUpdateSettings={onUpdateSettings}
          lang={lang}
          selectedClipIndex={selectedClipIndex}
        />
      )}

      {/* In-page Direct Component Screenshot Tool */}
      {activeTab === 'card' && isTwitter && (
        <div className="pro-card p-4 flex flex-col gap-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
            <div>
              <span className="text-xs font-semibold text-zinc-200">
                {isTr ? 'Tweet Kartı Ekran Görüntüsü' : 'Tweet Card Screenshot'}
              </span>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                {isTr
                  ? 'Sol tarafta görünen tweet kartını, fotoğraf ve video kapağıyla birlikte PNG olarak üretir.'
                  : 'Renders the tweet card shown on the left, with its photos and video poster, as a PNG.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={() => handleExportPng('download')}
              disabled={isExportingPng}
              className="btn-solid px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {isExportingPng
                  ? isTr ? 'Çekiliyor...' : 'Capturing...'
                  : isTr ? 'Ekran Görüntüsünü İndir (PNG)' : 'Download Screenshot (PNG)'}
              </span>
            </button>

            <button
              onClick={() => handleExportPng('copy')}
              disabled={isExportingPng}
              className="btn-outline px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{isTr ? 'Panoya Kopyala' : 'Copy to Clipboard'}</span>
            </button>
          </div>
        </div>
      )}

      {/* In-page Photos Gallery */}
      {activeTab === 'photos' && hasPhotos && (
        <div className="pro-card p-4 flex flex-col gap-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
            <span className="text-xs font-semibold text-zinc-200">
              {isTr ? 'Orijinal Tweet Fotoğrafları' : 'Original Tweet Photos'}
            </span>
            <span className="text-[11px] text-zinc-500 font-mono">
              {video.photos!.length} {isTr ? 'Görsel' : 'Images'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {video.photos!.map((photoUrl, idx) => (
              <div
                key={idx}
                className="group relative aspect-video rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800"
              >
                <img
                  src={photoUrl}
                  alt={`Photo ${idx + 1}`}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                />
                <button
                  onClick={() => handleDownloadPhoto(photoUrl, idx)}
                  disabled={downloadingPhotoIndex === idx}
                  className="absolute inset-0 bg-black/70 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-xs font-medium text-white p-2"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isTr ? 'Orijinal Boyutta İndir' : 'Download Original'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* In-page Clean Text Viewer */}
      {activeTab === 'text' && (
        <div className="pro-card p-4 flex flex-col gap-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
            <span className="text-xs font-semibold text-zinc-200">
              {isTr ? 'Gönderi Metni' : 'Post Text'}
            </span>
            <button
              onClick={handleCopyText}
              className="btn-outline px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5"
            >
              {copiedText ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">{isTr ? 'Kopyalandı' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isTr ? 'Kopyala' : 'Copy'}</span>
                </>
              )}
            </button>
          </div>

          <div className="p-3 bg-zinc-950 rounded-xl border border-zinc-800/80 text-xs text-zinc-300 leading-relaxed font-sans whitespace-pre-wrap select-text">
            {video.description || video.title}
          </div>
        </div>
      )}
    </div>
  );
};
