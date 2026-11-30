import React, { useState, useEffect, Suspense } from 'react';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { Header } from './components/Header';
import { UrlInput } from './components/UrlInput';
import { VideoCard } from './components/VideoCard';
import { TwitterCard } from './components/TwitterCard';
import { StudioHub } from './components/StudioHub';
import { DownloadProgress } from './components/DownloadProgress';
import { SettingsModal } from './components/SettingsModal';
import { HistoryModal } from './components/HistoryModal';
import { HowItWorks } from './components/HowItWorks';
import { ExtensionPage } from './components/ExtensionPage';
import { ReleaseNotes } from './components/ReleaseNotes';
import { ExtensionModal } from './components/ExtensionModal';

// three.js + <model-viewer> are heavy, so the 3D viewer loads only when it is opened.
const GlbViewerPage = React.lazy(() => import('./components/GlbViewerPage'));
import { engine } from './core/engine';
import { Language, translations } from './core/i18n';
import { getHistory, addToHistory, HistoryItem } from './core/storage/history';
import { isExtensionAvailable, subscribeExtensionStatus, getExtensionStatus, ExtensionStatus } from './core/extension/extensionBridge';
import type { 
  VideoInfo, 
  VideoFormat, 
  SubtitleTrack, 
  DownloadProgress as DownloadProgressType, 
  AppSettings 
} from './core/types';

const isAppleDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return (
    /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    /Mac/i.test((navigator as any).platform || '')
  );
};

const DEFAULT_SETTINGS: AppSettings = {
  corsProxyUrl: '',
  customProxyList: [],
  theme: 'dark',
  useFileSystemAccess: true,
  audioBitrate: '320k',
  defaultFormat: 'video_best',
  debugLogs: false,
  macCompatibilityMode: isAppleDevice(),
};

export const App: React.FC = () => {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('nimtube_lang');
    return (saved === 'en' || saved === 'tr') ? saved : 'tr';
  });

  const [activeView, setActiveView] = useState<'home' | 'how-it-works' | 'extension' | 'releases' | 'glb-viewer'>('home');
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isExtensionModalOpen, setIsExtensionModalOpen] = useState(false);
  const [historyList, setHistoryList] = useState<HistoryItem[]>(getHistory);
  const [extStatus, setExtStatus] = useState<ExtensionStatus>(getExtensionStatus());
  const [hasExtension, setHasExtension] = useState(isExtensionAvailable());
  const [initialSearchUrl, setInitialSearchUrl] = useState('');
  const [showExtensionWarning, setShowExtensionWarning] = useState(false);

  useEffect(() => {
    return subscribeExtensionStatus((active, status) => {
      setHasExtension(active);
      setExtStatus(status);
    });
  }, []);

  // Grace period to prevent 1-second warning flash during extension handshake
  useEffect(() => {
    if (extStatus.available) {
      setShowExtensionWarning(false);
      return;
    }

    const timer = setTimeout(() => {
      if (!extStatus.available) {
        setShowExtensionWarning(true);
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [extStatus.available]);

  const [settings, setSettings] = useState<AppSettings>(() => {
    const saved = localStorage.getItem('nimtube_settings');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          macCompatibilityMode:
            parsed.macCompatibilityMode !== undefined
              ? parsed.macCompatibilityMode
              : isAppleDevice(),
        };
      } catch {
        return DEFAULT_SETTINGS;
      }
    }
    return DEFAULT_SETTINGS;
  });

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null);
  const [selectedClipIndex, setSelectedClipIndex] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [searchError, setSearchError] = useState<string | null>(null);

  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressType>({
    stage: 'idle',
    percentage: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    speed: 0,
    speedFormatted: '',
    etaSeconds: 0,
    statusMessage: '',
  });

  // Save language
  const handleSwitchLanguage = (l: Language) => {
    setLang(l);
    localStorage.setItem('nimtube_lang', l);
  };

  // Save settings & lock to dark mode
  useEffect(() => {
    localStorage.setItem('nimtube_settings', JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.classList.remove('light');
  }, []);

  // Handle URL search
  const handleSearch = async (
    url: string,
    hints?: {
      streamUrl?: string;
      title?: string;
      thumbnailUrl?: string;
      author?: string;
      isQuote?: boolean;
      quotedUrl?: string;
      clipIndex?: number;
    }
  ) => {
    setIsLoading(true);
    setStatusMessage(lang === 'tr' ? 'Video bilgileri alınıyor...' : 'Fetching video info...');
    setVideoInfo(null);
    setSelectedClipIndex(null);
    setSearchError(null);

    try {
      const info = await engine.extractInfo(url, settings, hints);
      setVideoInfo(info);
      setStatusMessage('');
    } catch (err: any) {
      setSearchError(
        err?.message ||
          (lang === 'tr'
            ? 'Video bilgileri alınamadı. Lütfen bağlantıyı kontrol edin.'
            : 'Could not fetch video info. Please check the URL.')
      );
      setStatusMessage('');
    } finally {
      setIsLoading(false);
    }
  };

  // Update document.title based on active view and language for SEO
  useEffect(() => {
    if (activeView === 'how-it-works') {
      document.title = lang === 'tr' 
        ? 'Nasıl Çalışır? — NimTube' 
        : 'How It Works — NimTube';
    } else if (activeView === 'extension') {
      document.title = lang === 'tr' 
        ? 'NimTube Bridge Eklentisi — Kurulum & Güvenlik' 
        : 'NimTube Bridge Extension — Setup & Security';
    } else if (activeView === 'releases') {
      document.title = lang === 'tr' 
        ? 'Sürüm Notları — NimTube' 
        : 'Release Notes — NimTube';
    } else if (activeView === 'glb-viewer') {
      document.title = lang === 'tr'
        ? 'GLB Görüntüleyici — NimTube'
        : 'GLB Viewer — NimTube';
    } else if (videoInfo?.title) {
      document.title = `${videoInfo.title} — NimTube`;
    } else {
      document.title = lang === 'tr'
        ? 'NimTube — İstemci Taraflı Video ve Ses İndirici'
        : 'NimTube — Pure Client-Side Video & Audio Downloader';
    }
  }, [activeView, lang, videoInfo]);

  // Auto-load URL from query string or hash (triggered by context menu or popup)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    if (
      viewParam === 'how-it-works' ||
      viewParam === 'extension' ||
      viewParam === 'releases' ||
      viewParam === 'glb-viewer'
    ) {
      setActiveView(viewParam);
    }

    const videoId = params.get('v');
    let target = '';

    if (videoId) {
      target = `https://www.youtube.com/watch?v=${videoId}`;
    } else {
      const queryUrl = params.get('url');
      if (queryUrl) {
        target = queryUrl;
      } else if (window.location.hash.startsWith('#url=')) {
        target = decodeURIComponent(window.location.hash.slice(5));
      }
    }

    const streamUrl = params.get('streamUrl');
    const title = params.get('title');
    const thumb = params.get('thumb');
    const author = params.get('author');
    const clipParam = params.get('clip');
    const isQuote = params.get('isQuote') === 'true';
    const quotedUrl = params.get('quotedUrl');

    if (clipParam !== null && !isNaN(parseInt(clipParam, 10))) {
      setSelectedClipIndex(parseInt(clipParam, 10));
    }

    // If target is generic feed or missing, but streamUrl is provided, use streamUrl as target
    if ((!target || (target.includes('linkedin.com/feed') && !target.includes('/update/'))) && streamUrl) {
      target = streamUrl;
    }

    if (target) {
      setInitialSearchUrl(target);
      handleSearch(target, {
        streamUrl: streamUrl || undefined,
        title: title || undefined,
        thumbnailUrl: thumb || undefined,
        author: author || undefined,
        isQuote: isQuote || undefined,
        quotedUrl: quotedUrl || undefined,
        clipIndex: clipParam !== null ? parseInt(clipParam, 10) : undefined,
      });
    }
  }, []);

  // Video download
  const handleDownloadVideo = async (format: VideoFormat) => {
    if (!videoInfo) return;
    const ok = await engine.downloadVideo(videoInfo, format, settings, (p) => {
      setDownloadProgress(p);
    });

    if (ok) {
      const updated = addToHistory({
        videoId: videoInfo.id,
        title: videoInfo.title,
        thumbnailUrl: videoInfo.thumbnailUrl,
        formatLabel: format.qualityLabel,
        ext: format.ext,
        filesizeFormatted: format.filesizeFormatted,
        originalUrl: videoInfo.originalUrl,
      });
      setHistoryList(updated);
    }
  };

  // Audio download
  const handleDownloadAudio = async (format: VideoFormat, targetType: 'mp3' | 'm4a') => {
    if (!videoInfo) return;
    const ok = await engine.downloadAudio(videoInfo, format, targetType, settings, (p) => {
      setDownloadProgress(p);
    });

    if (ok) {
      const updated = addToHistory({
        videoId: videoInfo.id,
        title: videoInfo.title,
        thumbnailUrl: videoInfo.thumbnailUrl,
        formatLabel: targetType === 'mp3' ? `MP3 (${settings.audioBitrate})` : 'M4A Original',
        ext: targetType,
        originalUrl: videoInfo.originalUrl,
      });
      setHistoryList(updated);
    }
  };

  // Subtitle download
  const handleDownloadSubtitle = async (subtitle: SubtitleTrack) => {
    if (!videoInfo) return;
    const ok = await engine.downloadSubtitle(videoInfo, subtitle, settings);
    if (ok) {
      const updated = addToHistory({
        videoId: videoInfo.id,
        title: `${videoInfo.title} (${subtitle.languageName})`,
        thumbnailUrl: videoInfo.thumbnailUrl,
        formatLabel: `Altyazı (.${subtitle.ext})`,
        ext: subtitle.ext,
        originalUrl: videoInfo.originalUrl,
      });
      setHistoryList(updated);
    }
  };

  // Cancel download
  const handleCancelDownload = () => {
    engine.cancelDownload();
    setDownloadProgress({
      stage: 'idle',
      percentage: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      speed: 0,
      speedFormatted: '',
      etaSeconds: 0,
      statusMessage: '',
    });
  };

  const isDownloading =
    downloadProgress.stage !== 'idle' &&
    downloadProgress.stage !== 'completed' &&
    downloadProgress.stage !== 'error';

  // Warn before closing/reloading the tab while a download is in progress.
  useEffect(() => {
    if (!isDownloading) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDownloading]);

  return (
    <div className="min-h-screen flex flex-col bg-[#09090b] text-zinc-100">
      {/* Header */}
      <Header
        settings={settings}
        lang={lang}
        onUpdateSettings={(newPartial) => setSettings({ ...settings, ...newPartial })}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onToggleHistory={() => setIsHistoryOpen(true)}
        onNavigate={(view) => {
          setActiveView(view);
          if (typeof window !== 'undefined') {
            const newUrl = view === 'home' ? '/' : `/?view=${view}`;
            window.history.replaceState({}, '', newUrl);
          }
        }}
        onSwitchLanguage={handleSwitchLanguage}
        activeView={activeView}
      />

      {/* Main Container */}
      <main
        className={`flex-1 w-full mx-auto px-4 py-6 flex flex-col justify-start transition-all duration-300 ease-out ${
          activeView === 'extension'
            ? 'max-w-3xl'
            : activeView === 'glb-viewer'
            ? 'max-w-6xl'
            : videoInfo
            ? 'max-w-6xl'
            : 'max-w-2xl'
        }`}
      >
        {activeView === 'extension' ? (
          <ExtensionPage
            lang={lang}
            onBack={() => {
              setActiveView('home');
              window.history.replaceState({}, '', '/');
            }}
          />
        ) : activeView === 'how-it-works' ? (
          <HowItWorks
            lang={lang}
            onBack={() => {
              setActiveView('home');
              window.history.replaceState({}, '', '/');
            }}
          />
        ) : activeView === 'releases' ? (
          <ReleaseNotes
            lang={lang}
            onBack={() => {
              setActiveView('home');
              window.history.replaceState({}, '', '/');
            }}
          />
        ) : activeView === 'glb-viewer' ? (
          <Suspense
            fallback={
              <div className="py-16 text-center text-xs text-zinc-500">
                {lang === 'tr' ? '3D görüntüleyici yükleniyor...' : 'Loading the 3D viewer...'}
              </div>
            }
          >
            <GlbViewerPage
              lang={lang}
              onBack={() => {
                setActiveView('home');
                window.history.replaceState({}, '', '/');
              }}
            />
          </Suspense>
        ) : (
          <>
            {/* Warning banner when extension is not installed or requires update */}
            {showExtensionWarning && !extStatus.available ? (
              <div className="mb-4 p-3 rounded-lg border border-amber-900/40 bg-amber-950/20 text-xs text-amber-300 flex items-center justify-between gap-3 animate-in fade-in duration-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    {lang === 'tr'
                      ? 'Videoları doğrudan kendi IP adresinizle indirmek için NimTube Bridge eklentisi gereklidir.'
                      : 'NimTube Bridge extension is required to download streams directly via your IP.'}
                  </span>
                </div>

                <button
                  onClick={() => {
                    const a = document.createElement('a');
                    a.href = `/nimtube-bridge.zip?t=${Date.now()}`;
                    a.download = 'nimtube-bridge.zip';
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setIsExtensionModalOpen(true);
                  }}
                  className="font-medium hover:text-white shrink-0 text-amber-400 inline-flex items-center gap-1 transition-colors group"
                >
                  <span>{lang === 'tr' ? 'Eklentiyi İndir & Kur' : 'Download & Install Extension'}</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>
            ) : extStatus.outdated ? (
              <div className="mb-4 p-3 rounded-lg border border-amber-900/50 bg-amber-950/25 text-xs text-amber-300 flex items-center justify-between gap-3 animate-in fade-in duration-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    {lang === 'tr'
                      ? `Eklenti güncellemesi gerekiyor (Yüklü: v${extStatus.version} → Güncel: v${extStatus.latestVersion}).`
                      : `Extension update required (Installed: v${extStatus.version} → Latest: v${extStatus.latestVersion}).`}
                  </span>
                </div>

                <button
                  onClick={() => {
                    const a = document.createElement('a');
                    a.href = `/nimtube-bridge.zip?t=${Date.now()}`;
                    a.download = 'nimtube-bridge.zip';
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setIsExtensionModalOpen(true);
                  }}
                  className="font-medium hover:text-white shrink-0 text-amber-400 inline-flex items-center gap-1 transition-colors group"
                >
                  <span>{lang === 'tr' ? 'Eklentiyi Güncelle (.zip)' : 'Update Extension (.zip)'}</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>
            ) : null}

            {/* Initial Centered View */}
            {!videoInfo ? (
              <div className="w-full">
                <UrlInput
                  onSearch={handleSearch}
                  isLoading={isLoading}
                  statusMessage={statusMessage}
                  lang={lang}
                  initialUrl={initialSearchUrl}
                  errorMessage={searchError}
                  onClearError={() => setSearchError(null)}
                  hasVideo={false}
                />
              </div>
            ) : (
              /* Master-Detail Split View (Left: Input + Native Card, Right: Studio Hub) */
              <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-6 items-start animate-in fade-in duration-300">
                {/* Left Column: Search Bar & Authentic Card Preview */}
                <div className="flex flex-col gap-3 min-w-0">
                  <UrlInput
                    onSearch={handleSearch}
                    isLoading={isLoading}
                    statusMessage={statusMessage}
                    lang={lang}
                    initialUrl={initialSearchUrl}
                    errorMessage={searchError}
                    onClearError={() => setSearchError(null)}
                    hasVideo={true}
                    onReset={() => {
                      setVideoInfo(null);
                      setSelectedClipIndex(null);
                      setInitialSearchUrl('');
                    }}
                  />

                  {videoInfo.platform === 'twitter' ||
                  videoInfo.originalUrl.includes('twitter.com') ||
                  videoInfo.originalUrl.includes('x.com') ? (
                    <TwitterCard video={videoInfo} lang={lang} />
                  ) : (
                    <VideoCard video={videoInfo} lang={lang} />
                  )}
                </div>

                {/* Right Column: Studio Hub (Video/Audio, Tweet Card Exporter, Photos, Text) */}
                <div className="flex flex-col gap-3 min-w-0">
                  <StudioHub
                    video={videoInfo}
                    settings={settings}
                    isDownloading={isDownloading}
                    onDownloadVideo={handleDownloadVideo}
                    onDownloadAudio={handleDownloadAudio}
                    onDownloadSubtitle={handleDownloadSubtitle}
                    onUpdateSettings={(newPartial) => setSettings({ ...settings, ...newPartial })}
                    lang={lang}
                    initialClipIndex={selectedClipIndex}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Floating Minimizable Progress Toast */}
      <DownloadProgress
        progress={downloadProgress}
        onCancel={handleCancelDownload}
        onOpenHistory={() => setIsHistoryOpen(true)}
        lang={lang}
      />

      {/* History Modal */}
      <HistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        history={historyList}
        onHistoryCleared={() => setHistoryList([])}
        lang={lang}
      />

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onSave={(newSettings) => setSettings(newSettings)}
        lang={lang}
        onNavigateToExtension={() => {
          setIsSettingsOpen(false);
          setActiveView('extension');
        }}
      />

      {/* Extension Quick Modal */}
      <ExtensionModal
        isOpen={isExtensionModalOpen}
        onClose={() => setIsExtensionModalOpen(false)}
        lang={lang}
        mode={extStatus.outdated ? 'update' : 'install'}
        onOpenFullPage={() => {
          setIsExtensionModalOpen(false);
          setActiveView('extension');
        }}
      />

      {/* Footer */}
      <footer className="w-full py-5 text-center text-xs text-zinc-400 font-normal border-t border-zinc-800/40 light:border-zinc-200 flex items-center justify-center gap-3">
        <span>
          NimTube for nimnim | powered by <span className="text-zinc-300 light:text-zinc-700">loademon</span>
        </span>
        <span>•</span>
        <button
          onClick={() => {
            setActiveView('releases');
            window.history.replaceState({}, '', '/?view=releases');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="text-zinc-300 light:text-zinc-700 hover:text-white light:hover:text-black underline transition-colors"
        >
          {translations[lang].nav.releases}
        </button>
        <span>•</span>
        <a
          href="https://github.com/loademon/NimTube"
          target="_blank"
          rel="noreferrer"
          className="text-zinc-300 light:text-zinc-700 hover:text-white light:hover:text-black underline transition-colors"
        >
          GitHub
        </a>
      </footer>
    </div>
  );
};
export default App;
