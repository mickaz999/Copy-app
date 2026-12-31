// Version légère (1080p, ~8 Mb/s) fabriquée dans le navigateur, avec la puce vidéo de l'ordinateur (WebCodecs).
// Sert à la lecture chez les clients à la connexion lente ; l'original reste pour le téléchargement.
import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output } from "mediabunny";

// Codecs que les navigateurs lisent directement (le ProRes, lui, ne se lit pas)
const PLAYABLE = ["avc", "hevc", "vp9", "av1", "vp8"];

export type Probe = { video: boolean; width: number; height: number; duration: number; bitrate: number; playable: boolean; heavy: boolean };

export async function probe(file: File): Promise<Probe | null> {
  if (!file.type.startsWith("video") && !/\.(mp4|mov|m4v|mkv|webm)$/i.test(file.name)) return null;
  try {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const duration = await input.computeDuration();
    const width = track.displayWidth, height = track.displayHeight;
    const bitrate = duration > 0 ? (file.size * 8) / duration : 0;
    const playable = PLAYABLE.includes(track.codec ?? "");
    // Lourd : plus grand que 1080p, ou plus de 20 Mb/s, ou illisible tel quel dans un navigateur.
    // HEVC : lu par les iPhone, pas par tous les Android et PC → version légère (H.264) aussi
    const heavy = Math.min(width, height) > 1080 || bitrate > 20e6 || !playable || track.codec === "hevc";
    return { video: true, width, height, duration, bitrate, playable, heavy };
  } catch { return null; }
}

export async function makeLight(file: File, p: Probe, onProgress: (x: number) => void): Promise<Blob> {
  if (typeof VideoEncoder === "undefined") throw new Error("Navigateur sans encodage vidéo (utilise Chrome ou Edge).");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  // Petit côté ramené à 1080 px, proportions gardées
  const size = p.width >= p.height ? { height: Math.min(1080, p.height) } : { width: Math.min(1080, p.width) };
  const conversion = await Conversion.init({
    input, output,
    video: { ...size, codec: "avc", bitrate: 8_000_000 },
    audio: { codec: "aac", bitrate: 192_000 },
  });
  if (!conversion.isValid) throw new Error("Format non pris en charge pour la version légère.");
  conversion.onProgress = (x) => onProgress(x);
  await conversion.execute();
  const buf = (output.target as BufferTarget).buffer;
  if (!buf) throw new Error("Version légère vide.");
  return new Blob([buf], { type: "video/mp4" });
}

// Vignette JPEG (640 px) prise à 1 s (ou au début pour une vidéo courte)
export async function makeThumb(file: Blob, duration: number): Promise<Blob | null> {
  try {
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    const sink = new CanvasSink(track, { width: 640, poolSize: 1 });
    const frame = await sink.getCanvas(Math.min(1, duration / 3));
    if (!frame) return null;
    const c = frame.canvas as HTMLCanvasElement | OffscreenCanvas;
    if ("convertToBlob" in c) return await c.convertToBlob({ type: "image/jpeg", quality: 0.82 });
    return await new Promise((ok) => (c as HTMLCanvasElement).toBlob(ok, "image/jpeg", 0.82));
  } catch { return null; }
}
