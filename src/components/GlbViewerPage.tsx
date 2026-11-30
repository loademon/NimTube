import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Box, Camera, Check, Copy, FolderOpen, Link2, RotateCcw, X } from 'lucide-react';
import '@google/model-viewer';
import type { ModelViewerElement } from '@google/model-viewer';
import { version as MODEL_VIEWER_VERSION } from '@google/model-viewer/package.json';
import { Language } from '../core/i18n';

/**
 * GLB / glTF viewer built on Google's <model-viewer> web component.
 *
 * Every control in the settings panel maps to one <model-viewer> attribute.
 * `buildAttributes` is the single source of truth: the same list is applied to
 * the live element and printed as the copyable embed snippet.
 */

interface GlbViewerPageProps {
  lang: Language;
  onBack: () => void;
}

type ToneMapping = 'auto' | 'neutral' | 'aces' | 'agx' | 'commerce';

interface ViewerSettings {
  cameraControls: boolean;
  disableZoom: boolean;
  disablePan: boolean;
  interactionPrompt: boolean;
  fieldOfView: number;
  cameraOrbit: string | null;
  autoRotate: boolean;
  rotationSpeed: number;
  autoRotateDelay: number;
  shadowIntensity: number;
  shadowSoftness: number;
  exposure: number;
  environment: 'neutral' | 'legacy';
  toneMapping: ToneMapping;
  background: string | null;
  autoplay: boolean;
  animationName: string | null;
  variantName: string | null;
}

/** The starting point: camera-controls, auto-rotate and shadow-intensity="1". */
const DEFAULT_SETTINGS: ViewerSettings = {
  cameraControls: true,
  disableZoom: false,
  disablePan: false,
  interactionPrompt: true,
  fieldOfView: 30,
  cameraOrbit: null,
  autoRotate: true,
  rotationSpeed: 6,
  autoRotateDelay: 3000,
  shadowIntensity: 1,
  shadowSoftness: 1,
  exposure: 1,
  environment: 'neutral',
  toneMapping: 'auto',
  background: null,
  autoplay: true,
  animationName: null,
  variantName: null,
};

// <model-viewer>'s own defaults: an attribute at its default is left out of the markup.
const MV_DEFAULT_FIELD_OF_VIEW = 30;
const MV_DEFAULT_ROTATION_SPEED = 6;
const MV_DEFAULT_ROTATE_DELAY = 3000;
const MV_DEFAULT_CAMERA_ORBIT = '0deg 75deg 105%';

const MANAGED_ATTRIBUTES = [
  'src',
  'camera-controls',
  'disable-zoom',
  'disable-pan',
  'interaction-prompt',
  'field-of-view',
  'camera-orbit',
  'auto-rotate',
  'rotation-per-second',
  'auto-rotate-delay',
  'shadow-intensity',
  'shadow-softness',
  'exposure',
  'environment-image',
  'tone-mapping',
  'autoplay',
  'animation-name',
  'variant-name',
] as const;

type AttributeList = Array<[name: string, value: string | true]>;

const SAMPLE_MODEL_URL = 'https://modelviewer.dev/shared-assets/models/Astronaut.glb';
const BACKGROUND_PRESETS = ['#18181b', '#f4f4f5', '#0b1220'];

interface LoadedModel {
  src: string;
  name: string;
  sizeBytes?: number;
  isLocal: boolean;
}

interface ModelInfo {
  animations: string[];
  variants: string[];
  dimensions: { x: number; y: number; z: number } | null;
}

const EMPTY_INFO: ModelInfo = { animations: [], variants: [], dimensions: null };

function buildAttributes(settings: ViewerSettings, src: string, info: ModelInfo): AttributeList {
  const attrs: AttributeList = [['src', src]];

  if (settings.cameraControls) {
    attrs.push(['camera-controls', true]);
    if (settings.disableZoom) attrs.push(['disable-zoom', true]);
    if (settings.disablePan) attrs.push(['disable-pan', true]);
    if (!settings.interactionPrompt) attrs.push(['interaction-prompt', 'none']);
  }
  if (settings.cameraOrbit) attrs.push(['camera-orbit', settings.cameraOrbit]);
  if (settings.fieldOfView !== MV_DEFAULT_FIELD_OF_VIEW) attrs.push(['field-of-view', `${settings.fieldOfView}deg`]);

  if (settings.autoRotate) {
    attrs.push(['auto-rotate', true]);
    if (settings.rotationSpeed !== MV_DEFAULT_ROTATION_SPEED) {
      attrs.push(['rotation-per-second', `${settings.rotationSpeed}deg`]);
    }
    if (settings.autoRotateDelay !== MV_DEFAULT_ROTATE_DELAY) {
      attrs.push(['auto-rotate-delay', String(settings.autoRotateDelay)]);
    }
  }

  if (settings.shadowIntensity > 0) {
    attrs.push(['shadow-intensity', String(settings.shadowIntensity)]);
    if (settings.shadowSoftness !== 1) attrs.push(['shadow-softness', String(settings.shadowSoftness)]);
  }
  if (settings.exposure !== 1) attrs.push(['exposure', String(settings.exposure)]);
  if (settings.environment !== 'neutral') attrs.push(['environment-image', settings.environment]);
  if (settings.toneMapping !== 'auto') attrs.push(['tone-mapping', settings.toneMapping]);

  if (info.animations.length > 0) {
    if (settings.autoplay) attrs.push(['autoplay', true]);
    if (settings.animationName && info.animations.includes(settings.animationName)) {
      attrs.push(['animation-name', settings.animationName]);
    }
  }
  if (settings.variantName && info.variants.includes(settings.variantName)) {
    attrs.push(['variant-name', settings.variantName]);
  }

  return attrs;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** One attribute per line, aligned under the first one. */
function formatSnippet(attrs: AttributeList, background: string | null): string {
  const parts = attrs.map(([name, value]) => (value === true ? name : `${name}="${escapeAttr(value)}"`));
  if (background) parts.push(`style="background-color: ${background}"`);
  parts.push('class="w-full h-full"');
  const indent = ' '.repeat('<model-viewer '.length);
  return `<model-viewer ${parts.join(`\n${indent}`)}>\n</model-viewer>`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileNameFromUrl(url: string): string {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop();
    return last ? decodeURIComponent(last) : 'model.glb';
  } catch {
    return 'model.glb';
  }
}

const STRINGS = {
  tr: {
    back: 'Geri Dön',
    title: 'GLB Görüntüleyici',
    subtitle:
      'GLB / glTF modelinizi tarayıcıda açın, ayarlarla canlı oynayın ve sitenize gömeceğiniz <model-viewer> kodunu kopyalayın. Dosya cihazınızdan çıkmaz.',
    dropTitle: 'GLB dosyasını buraya sürükleyin',
    dropHint: 'veya bilgisayarınızdan seçin (.glb, .gltf)',
    chooseFile: 'Dosya Seç',
    urlPlaceholder: 'https://.../model.glb',
    loadUrl: 'Aç',
    trySample: 'Örnek modeli dene',
    changeFile: 'Değiştir',
    close: 'Kapat',
    screenshot: 'PNG',
    screenshotTitle: 'Görünümü PNG olarak indir',
    loadError:
      'Model yüklenemedi. Dosyanın geçerli bir GLB / glTF olduğundan, bağlantıdaysa sunucunun başka sitelerden erişime (CORS) izin verdiğinden emin olun.',
    unsupported: 'Lütfen .glb veya .gltf uzantılı bir dosya seçin.',
    dimensions: 'Boyut',
    settings: 'Ayarlar',
    reset: 'Sıfırla',
    camera: 'Kamera',
    cameraControls: 'Fare / dokunmatik kontrol',
    disableZoom: 'Yakınlaştırmayı kapat',
    disablePan: 'Kaydırmayı kapat',
    interactionPrompt: 'Etkileşim ipucu',
    fieldOfView: 'Görüş açısı',
    saveOrbit: 'Bu açıyı başlangıç yap',
    orbitSaved: 'Açı kaydedildi',
    resetCamera: 'Kamerayı sıfırla',
    rotation: 'Döndürme',
    autoRotate: 'Otomatik döndür',
    rotationSpeed: 'Hız',
    rotateDelay: 'Etkileşimden sonra bekleme',
    lighting: 'Işık ve Gölge',
    shadowIntensity: 'Gölge yoğunluğu',
    shadowSoftness: 'Gölge yumuşaklığı',
    exposure: 'Pozlama',
    environment: 'Ortam ışığı',
    envNeutral: 'Nötr',
    envLegacy: 'Klasik',
    toneMapping: 'Ton eşleme',
    background: 'Arka Plan',
    transparent: 'Şeffaf',
    animation: 'Animasyon',
    autoplay: 'Otomatik oynat',
    clip: 'Klip',
    variant: 'Varyant',
    defaultOption: 'Varsayılan',
    embedCode: 'Gömme Kodu',
    embedHint: 'Ayarları değiştirdikçe kod güncellenir.',
    scriptHint: 'Sayfanıza bir kez ekleyin:',
    localSrcHint: 'Yerel dosya açık: src yolunu modeli yüklediğiniz adresle değiştirin.',
    copy: 'Kopyala',
    copied: 'Kopyalandı',
    perSecond: '°/sn',
    seconds: 'sn',
  },
  en: {
    back: 'Back',
    title: 'GLB Viewer',
    subtitle:
      'Open a GLB / glTF model in the browser, tune the settings live and copy the <model-viewer> markup for your own site. The file never leaves your device.',
    dropTitle: 'Drop a GLB file here',
    dropHint: 'or pick one from your computer (.glb, .gltf)',
    chooseFile: 'Choose File',
    urlPlaceholder: 'https://.../model.glb',
    loadUrl: 'Open',
    trySample: 'Try the sample model',
    changeFile: 'Change',
    close: 'Close',
    screenshot: 'PNG',
    screenshotTitle: 'Download the current view as PNG',
    loadError:
      'The model could not be loaded. Make sure it is a valid GLB / glTF file and, for links, that the server allows cross-origin (CORS) access.',
    unsupported: 'Please choose a .glb or .gltf file.',
    dimensions: 'Size',
    settings: 'Settings',
    reset: 'Reset',
    camera: 'Camera',
    cameraControls: 'Mouse / touch controls',
    disableZoom: 'Disable zoom',
    disablePan: 'Disable pan',
    interactionPrompt: 'Interaction prompt',
    fieldOfView: 'Field of view',
    saveOrbit: 'Use this angle as the start',
    orbitSaved: 'Angle saved',
    resetCamera: 'Reset camera',
    rotation: 'Rotation',
    autoRotate: 'Auto-rotate',
    rotationSpeed: 'Speed',
    rotateDelay: 'Delay after interaction',
    lighting: 'Light & Shadow',
    shadowIntensity: 'Shadow intensity',
    shadowSoftness: 'Shadow softness',
    exposure: 'Exposure',
    environment: 'Environment light',
    envNeutral: 'Neutral',
    envLegacy: 'Legacy',
    toneMapping: 'Tone mapping',
    background: 'Background',
    transparent: 'Transparent',
    animation: 'Animation',
    autoplay: 'Autoplay',
    clip: 'Clip',
    variant: 'Variant',
    defaultOption: 'Default',
    embedCode: 'Embed Code',
    embedHint: 'The markup updates as you change the settings.',
    scriptHint: 'Add once to your page:',
    localSrcHint: 'A local file is open: replace the src path with where you host the model.',
    copy: 'Copy',
    copied: 'Copied',
    perSecond: '°/s',
    seconds: 's',
  },
} as const;

/* ---------- Small form controls ---------- */

const Toggle: React.FC<{ label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }> = ({
  label,
  checked,
  disabled,
  onChange,
}) => (
  <label
    className={`flex items-center justify-between gap-3 py-1 text-xs ${
      disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
    }`}
  >
    <span className="text-zinc-300">{label}</span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-8 h-[18px] rounded-full transition-colors shrink-0 ${checked ? 'bg-zinc-200' : 'bg-zinc-700'}`}
    >
      <span
        className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full transition-transform ${
          checked ? 'translate-x-[14px] bg-zinc-900' : 'bg-zinc-400'
        }`}
      />
    </button>
  </label>
);

const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, display, disabled, onChange }) => (
  <label className={`block py-1 text-xs ${disabled ? 'opacity-40' : ''}`}>
    <span className="flex items-center justify-between gap-3 mb-1">
      <span className="text-zinc-300">{label}</span>
      <span className="font-mono text-[11px] text-zinc-400">{display}</span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full h-1 accent-zinc-200 cursor-pointer disabled:cursor-not-allowed"
    />
  </label>
);

const Select: React.FC<{
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
}> = ({ label, value, options, onChange }) => (
  <label className="flex items-center justify-between gap-3 py-1 text-xs">
    <span className="text-zinc-300 shrink-0">{label}</span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="min-w-0 max-w-[60%] bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  </label>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="py-3 border-t border-zinc-800/70 first:border-t-0 first:pt-0">
    <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 mb-1.5">{title}</div>
    {children}
  </div>
);

const CopyButton: React.FC<{ text: string; copyLabel: string; copiedLabel: string }> = ({
  text,
  copyLabel,
  copiedLabel,
}) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {}
      }}
      className="btn-outline px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 shrink-0"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-emerald-400">{copiedLabel}</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" />
          <span>{copyLabel}</span>
        </>
      )}
    </button>
  );
};

/* ---------- Page ---------- */

export const GlbViewerPage: React.FC<GlbViewerPageProps> = ({ lang, onBack }) => {
  const t = STRINGS[lang === 'tr' ? 'tr' : 'en'];

  const viewerRef = useRef<ModelViewerElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [model, setModel] = useState<LoadedModel | null>(null);
  const [info, setInfo] = useState<ModelInfo>(EMPTY_INFO);
  const [settings, setSettings] = useState<ViewerSettings>(DEFAULT_SETTINGS);
  const [progress, setProgress] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [orbitSaved, setOrbitSaved] = useState(false);

  const update = useCallback((partial: Partial<ViewerSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
  }, []);

  const releaseObjectUrl = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  useEffect(() => releaseObjectUrl, []);

  const openModel = (next: LoadedModel | null) => {
    setModel(next);
    setInfo(EMPTY_INFO);
    setProgress(0);
    setIsLoaded(false);
    setError(null);
    // Model-specific choices do not carry over to another model.
    update({ cameraOrbit: null, animationName: null, variantName: null });
  };

  const openFile = (file: File | undefined | null) => {
    if (!file) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      setError(t.unsupported);
      return;
    }
    releaseObjectUrl();
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    openModel({ src: url, name: file.name, sizeBytes: file.size, isLocal: true });
  };

  const openUrl = (raw: string) => {
    const url = raw.trim();
    if (!/^https?:\/\//i.test(url)) return;
    releaseObjectUrl();
    openModel({ src: url, name: fileNameFromUrl(url), isLocal: false });
  };

  const closeModel = () => {
    releaseObjectUrl();
    openModel(null);
  };

  const liveAttributes = useMemo(
    () => (model ? buildAttributes(settings, model.src, info) : null),
    [settings, model, info]
  );

  // Mirror the settings onto the element as plain attributes.
  useEffect(() => {
    const el = viewerRef.current;
    if (!el || !liveAttributes) return;
    const next = new Map(liveAttributes);
    for (const name of MANAGED_ATTRIBUTES) {
      if (!next.has(name) && el.hasAttribute(name)) el.removeAttribute(name);
    }
    for (const [name, value] of next) {
      const text = value === true ? '' : value;
      if (el.getAttribute(name) !== text) el.setAttribute(name, text);
    }
    el.style.backgroundColor = settings.background ?? '';
  }, [liveAttributes, settings.background]);

  // Removing `autoplay` does not stop a clip that is already running.
  useEffect(() => {
    const el = viewerRef.current;
    if (!el || !isLoaded || info.animations.length === 0) return;
    if (settings.autoplay) el.play();
    else el.pause();
  }, [settings.autoplay, isLoaded, info.animations.length]);

  useEffect(() => {
    const el = viewerRef.current;
    if (!el || !model) return;

    const onLoad = () => {
      let dimensions: ModelInfo['dimensions'] = null;
      try {
        const d = el.getDimensions();
        dimensions = { x: d.x, y: d.y, z: d.z };
      } catch {}
      setInfo({
        animations: [...(el.availableAnimations || [])],
        variants: [...(el.availableVariants || [])],
        dimensions,
      });
      setIsLoaded(true);
      setProgress(1);
    };
    const onError = () => setError(t.loadError);
    const onProgress = (e: Event) => {
      const total = (e as CustomEvent<{ totalProgress: number }>).detail?.totalProgress;
      if (typeof total === 'number') setProgress(total);
    };

    el.addEventListener('load', onLoad);
    el.addEventListener('error', onError);
    el.addEventListener('progress', onProgress);
    return () => {
      el.removeEventListener('load', onLoad);
      el.removeEventListener('error', onError);
      el.removeEventListener('progress', onProgress);
    };
  }, [model, t.loadError]);

  const handleSaveOrbit = () => {
    const el = viewerRef.current;
    if (!el) return;
    const orbit = el.getCameraOrbit();
    const deg = (rad: number) => `${((rad * 180) / Math.PI).toFixed(1)}deg`;
    update({ cameraOrbit: `${deg(orbit.theta)} ${deg(orbit.phi)} ${orbit.radius.toFixed(3)}m` });
    setOrbitSaved(true);
    setTimeout(() => setOrbitSaved(false), 2000);
  };

  const handleResetCamera = () => {
    const el = viewerRef.current;
    update({ cameraOrbit: null, fieldOfView: MV_DEFAULT_FIELD_OF_VIEW });
    if (!el) return;
    el.cameraOrbit = MV_DEFAULT_CAMERA_ORBIT;
    el.cameraTarget = 'auto auto auto';
    el.resetTurntableRotation(0);
    el.jumpCameraToGoal();
  };

  const handleScreenshot = async () => {
    const el = viewerRef.current;
    if (!el || !model) return;
    try {
      const blob = await el.toBlob({ idealAspect: false });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${model.name.replace(/\.(glb|gltf)$/i, '') || 'model'}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {}
  };

  const snippet = useMemo(() => {
    if (!model) return '';
    const displaySrc = model.isLocal ? `/models/${model.name}` : model.src;
    return formatSnippet(buildAttributes(settings, displaySrc, info), settings.background);
  }, [model, settings, info]);

  const scriptTag = `<script type="module" src="https://cdn.jsdelivr.net/npm/@google/model-viewer@${MODEL_VIEWER_VERSION}/dist/model-viewer.min.js"></script>`;

  const dropHandlers = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      openFile(e.dataTransfer.files?.[0]);
    },
  };

  const dims = info.dimensions;

  return (
    <div className="w-full py-2 sm:py-4 animate-in fade-in duration-150">
      <div className="flex items-center justify-between mb-5">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-200 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{t.back}</span>
        </button>
      </div>

      <div className="mb-5">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-100 mb-2">{t.title}</h1>
        <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-3xl">{t.subtitle}</p>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
        className="hidden"
        onChange={(e) => {
          openFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {error && (
        <div className="mb-4 p-3 rounded-lg border border-red-900/50 bg-red-950/25 text-xs text-red-300 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="shrink-0 text-red-300 hover:text-white" aria-label={t.close}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!model ? (
        /* ---------- Empty state: pick a model ---------- */
        <div
          {...dropHandlers}
          className={`pro-card border-dashed p-8 sm:p-12 flex flex-col items-center text-center gap-4 transition-colors ${
            isDragging ? '!border-zinc-400 bg-zinc-900/60' : ''
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
            <Box className="w-6 h-6 text-zinc-300" />
          </div>
          <div>
            <div className="text-sm font-medium text-zinc-200">{t.dropTitle}</div>
            <div className="text-xs text-zinc-500 mt-1">{t.dropHint}</div>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-solid px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{t.chooseFile}</span>
          </button>

          <form
            className="w-full max-w-md flex items-center gap-2 mt-2"
            onSubmit={(e) => {
              e.preventDefault();
              openUrl(urlInput);
            }}
          >
            <div className="flex-1 min-w-0 flex items-center gap-2 px-3 h-9 rounded-lg bg-zinc-900 border border-zinc-800 focus-within:border-zinc-600">
              <Link2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={t.urlPlaceholder}
                className="flex-1 min-w-0 bg-transparent text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
              />
            </div>
            <button type="submit" className="btn-outline px-3 h-9 rounded-lg text-xs font-medium shrink-0">
              {t.loadUrl}
            </button>
          </form>

          <button
            type="button"
            onClick={() => openUrl(SAMPLE_MODEL_URL)}
            className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-2 transition-colors"
          >
            {t.trySample}
          </button>
        </div>
      ) : (
        /* ---------- Viewer + live settings ---------- */
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
          <div className="flex flex-col gap-4 min-w-0">
            <div className="pro-card overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-3 h-11 border-b border-zinc-800">
                <div className="min-w-0 flex items-baseline gap-2">
                  <span className="text-xs font-medium text-zinc-200 truncate">{model.name}</span>
                  <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                    {[
                      model.sizeBytes ? formatBytes(model.sizeBytes) : null,
                      dims ? `${dims.x.toFixed(2)} × ${dims.y.toFixed(2)} × ${dims.z.toFixed(2)} m` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleScreenshot}
                    disabled={!isLoaded}
                    title={t.screenshotTitle}
                    className="btn-outline px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{t.screenshot}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-outline px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t.changeFile}</span>
                  </button>
                  <button
                    type="button"
                    onClick={closeModel}
                    title={t.close}
                    aria-label={t.close}
                    className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div {...dropHandlers} className="relative w-full h-[360px] sm:h-[520px]">
                {/* Attributes are applied imperatively from the settings (see the effect above). */}
                {React.createElement('model-viewer', {
                  key: model.src,
                  ref: viewerRef,
                  class: 'block w-full h-full',
                })}

                {progress < 1 && !error && (
                  <div className="absolute left-0 top-0 h-0.5 bg-zinc-200 transition-all" style={{ width: `${progress * 100}%` }} />
                )}
                {isDragging && (
                  <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/80 border-2 border-dashed border-zinc-500 text-sm text-zinc-200 pointer-events-none">
                    {t.dropTitle}
                  </div>
                )}
              </div>
            </div>

            {/* Embed code */}
            <div className="pro-card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-zinc-200">{t.embedCode}</div>
                  <p className="text-[11px] text-zinc-500 mt-0.5">{t.embedHint}</p>
                </div>
                <CopyButton text={snippet} copyLabel={t.copy} copiedLabel={t.copied} />
              </div>
              <pre className="p-3 bg-zinc-950 rounded-xl border border-zinc-800/80 text-[11px] leading-relaxed text-zinc-300 font-mono overflow-x-auto select-text">
                {snippet}
              </pre>
              {model.isLocal && <p className="text-[11px] text-amber-300/90">{t.localSrcHint}</p>}

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-zinc-500">{t.scriptHint}</span>
                <CopyButton text={scriptTag} copyLabel={t.copy} copiedLabel={t.copied} />
              </div>
              <pre className="p-3 bg-zinc-950 rounded-xl border border-zinc-800/80 text-[11px] leading-relaxed text-zinc-400 font-mono overflow-x-auto select-text">
                {scriptTag}
              </pre>
            </div>
          </div>

          {/* Settings */}
          <div className="pro-card p-4 min-w-0">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-zinc-200">{t.settings}</span>
              <button
                type="button"
                onClick={() => {
                  setSettings(DEFAULT_SETTINGS);
                  handleResetCamera();
                }}
                className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t.reset}</span>
              </button>
            </div>

            <Section title={t.camera}>
              <Toggle label={t.cameraControls} checked={settings.cameraControls} onChange={(v) => update({ cameraControls: v })} />
              <Toggle
                label={t.disableZoom}
                checked={settings.disableZoom}
                disabled={!settings.cameraControls}
                onChange={(v) => update({ disableZoom: v })}
              />
              <Toggle
                label={t.disablePan}
                checked={settings.disablePan}
                disabled={!settings.cameraControls}
                onChange={(v) => update({ disablePan: v })}
              />
              <Toggle
                label={t.interactionPrompt}
                checked={settings.interactionPrompt}
                disabled={!settings.cameraControls}
                onChange={(v) => update({ interactionPrompt: v })}
              />
              <Slider
                label={t.fieldOfView}
                value={settings.fieldOfView}
                min={10}
                max={45}
                step={1}
                display={`${settings.fieldOfView}°`}
                onChange={(v) => update({ fieldOfView: v })}
              />
              <div className="flex flex-wrap gap-1.5 pt-2">
                <button
                  type="button"
                  onClick={handleSaveOrbit}
                  disabled={!isLoaded}
                  className="btn-outline px-2.5 py-1 rounded-md text-[11px] font-medium disabled:opacity-40"
                >
                  {orbitSaved ? t.orbitSaved : t.saveOrbit}
                </button>
                <button
                  type="button"
                  onClick={handleResetCamera}
                  disabled={!isLoaded}
                  className="btn-outline px-2.5 py-1 rounded-md text-[11px] font-medium disabled:opacity-40"
                >
                  {t.resetCamera}
                </button>
              </div>
            </Section>

            <Section title={t.rotation}>
              <Toggle label={t.autoRotate} checked={settings.autoRotate} onChange={(v) => update({ autoRotate: v })} />
              <Slider
                label={t.rotationSpeed}
                value={settings.rotationSpeed}
                min={-90}
                max={90}
                step={1}
                display={`${settings.rotationSpeed}${t.perSecond}`}
                disabled={!settings.autoRotate}
                onChange={(v) => update({ rotationSpeed: v })}
              />
              <Slider
                label={t.rotateDelay}
                value={settings.autoRotateDelay}
                min={0}
                max={10000}
                step={500}
                display={`${(settings.autoRotateDelay / 1000).toFixed(1)} ${t.seconds}`}
                disabled={!settings.autoRotate}
                onChange={(v) => update({ autoRotateDelay: v })}
              />
            </Section>

            <Section title={t.lighting}>
              <Slider
                label={t.shadowIntensity}
                value={settings.shadowIntensity}
                min={0}
                max={2}
                step={0.1}
                display={settings.shadowIntensity.toFixed(1)}
                onChange={(v) => update({ shadowIntensity: v })}
              />
              <Slider
                label={t.shadowSoftness}
                value={settings.shadowSoftness}
                min={0}
                max={1}
                step={0.05}
                display={settings.shadowSoftness.toFixed(2)}
                disabled={settings.shadowIntensity === 0}
                onChange={(v) => update({ shadowSoftness: v })}
              />
              <Slider
                label={t.exposure}
                value={settings.exposure}
                min={0}
                max={2}
                step={0.05}
                display={settings.exposure.toFixed(2)}
                onChange={(v) => update({ exposure: v })}
              />
              <Select
                label={t.environment}
                value={settings.environment}
                options={[
                  { value: 'neutral', label: t.envNeutral },
                  { value: 'legacy', label: t.envLegacy },
                ]}
                onChange={(v) => update({ environment: v as ViewerSettings['environment'] })}
              />
              <Select
                label={t.toneMapping}
                value={settings.toneMapping}
                options={[
                  { value: 'auto', label: t.defaultOption },
                  { value: 'neutral', label: 'Neutral' },
                  { value: 'aces', label: 'ACES' },
                  { value: 'agx', label: 'AgX' },
                  { value: 'commerce', label: 'Commerce' },
                ]}
                onChange={(v) => update({ toneMapping: v as ToneMapping })}
              />
            </Section>

            <Section title={t.background}>
              <div className="flex items-center gap-1.5 flex-wrap py-1">
                <button
                  type="button"
                  onClick={() => update({ background: null })}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    settings.background === null
                      ? 'bg-zinc-200 text-zinc-900 border-zinc-200'
                      : 'text-zinc-300 border-zinc-800 hover:border-zinc-600'
                  }`}
                >
                  {t.transparent}
                </button>
                {BACKGROUND_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => update({ background: color })}
                    aria-label={color}
                    title={color}
                    className={`w-6 h-6 rounded-md border transition-colors ${
                      settings.background === color ? 'border-zinc-200' : 'border-zinc-700 hover:border-zinc-500'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
                <input
                  type="color"
                  value={settings.background ?? '#18181b'}
                  onChange={(e) => update({ background: e.target.value })}
                  aria-label={t.background}
                  className="w-7 h-6 p-0 bg-transparent border border-zinc-700 rounded-md cursor-pointer"
                />
              </div>
            </Section>

            {info.animations.length > 0 && (
              <Section title={t.animation}>
                <Toggle label={t.autoplay} checked={settings.autoplay} onChange={(v) => update({ autoplay: v })} />
                {info.animations.length > 1 && (
                  <Select
                    label={t.clip}
                    value={settings.animationName ?? ''}
                    options={[{ value: '', label: t.defaultOption }, ...info.animations.map((a) => ({ value: a, label: a }))]}
                    onChange={(v) => update({ animationName: v || null })}
                  />
                )}
              </Section>
            )}

            {info.variants.length > 0 && (
              <Section title={t.variant}>
                <Select
                  label={t.variant}
                  value={settings.variantName ?? ''}
                  options={[{ value: '', label: t.defaultOption }, ...info.variants.map((v) => ({ value: v, label: v }))]}
                  onChange={(v) => update({ variantName: v || null })}
                />
              </Section>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default GlbViewerPage;
