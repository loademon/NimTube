import {
  Input,
  Output,
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  StreamTarget,
  Mp3OutputFormat,
  canEncodeAudio,
  Conversion,
  type Source,
} from 'mediabunny';
import { registerMp3Encoder } from '@mediabunny/mp3-encoder';
import { sinkToWritableStream, type ByteSink } from '../storage/byteSink';

export interface ConvertToMp3Options {
  audioBlob?: Blob;
  source?: Source;
  bitrateKbps?: number;
  outputSink?: ByteSink | null;
  signal?: AbortSignal;
  onProgress?: (percentage: number, statusText: string) => void;
}

let encoderRegistered = false;

export async function ensureMp3EncoderRegistered(): Promise<void> {
  if (encoderRegistered) return;
  if (!(await canEncodeAudio('mp3'))) {
    registerMp3Encoder();
  }
  encoderRegistered = true;
}

/**
 * Converts any audio/video source (AAC/M4A, WebM/Opus, MP4 video) to standard MP3
 * using Mediabunny's official WASM-powered LAME MP3 encoder extension.
 */
export async function convertBlobToMp3({
  audioBlob,
  source,
  bitrateKbps = 320,
  outputSink,
  signal,
  onProgress,
}: ConvertToMp3Options): Promise<Blob> {
  await ensureMp3EncoderRegistered();

  onProgress?.(5, 'Ses akışı hazırlanıyor...');

  const src = source ?? (audioBlob ? new BlobSource(audioBlob) : null);
  if (!src) throw new Error('Ses verisi bulunamadı.');

  const input = new Input({
    source: src,
    formats: ALL_FORMATS,
  });

  const useDiskSink = Boolean(outputSink?.diskBacked);
  const bufferTarget = useDiskSink ? null : new BufferTarget();
  const target = useDiskSink
    ? new StreamTarget(sinkToWritableStream(outputSink!) as any, { chunked: true, chunkSize: 2 * 1024 * 1024 })
    : bufferTarget!;

  const output = new Output({
    format: new Mp3OutputFormat(),
    target,
  });

  const conversion = await Conversion.init({
    input,
    output,
    video: { discard: true },
    audio: {
      codec: 'mp3',
      bitrate: bitrateKbps * 1000,
    },
  });

  if (!conversion.isValid) {
    throw new Error('Ses akışı MP3 formatına dönüştürülemedi.');
  }

  let lastReport = 0;
  conversion.onProgress = (prog) => {
    const now = Date.now();
    if (now - lastReport < 200) return;
    lastReport = now;
    const pct = Math.min(98, 10 + Math.round(prog * 88));
    onProgress?.(pct, `MP3 (${bitrateKbps}kbps) kodlanıyor: %${Math.round(prog * 100)}`);
  };

  const onAbort = () => {
    conversion.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await conversion.execute();
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  if (signal?.aborted) throw new Error('İndirme iptal edildi.');

  onProgress?.(100, 'MP3 hazırlandı!');

  if (outputSink && useDiskSink) {
    return await outputSink.finish();
  }

  if (bufferTarget?.buffer) {
    const blob = new Blob([bufferTarget.buffer], { type: 'audio/mpeg' });
    if (outputSink) {
      await outputSink.write(0, new Uint8Array(bufferTarget.buffer));
      return await outputSink.finish();
    }
    return blob;
  }

  throw new Error('MP3 dosyası oluşturulamadı.');
}
