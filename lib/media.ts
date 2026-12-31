import { fileMedia } from "@/lib/frameio";
import { fileUrl } from "@/lib/r2";

// Fichier d'une livraison. Frame.io : { fileId, name }.
// R2 : fileId = clé du fichier original, light = version 1080p (facultative), thumb = vignette,
// r = format (largeur / hauteur), pour réserver la bonne place dans la galerie avant que la vignette arrive
// playable = l'original se lit dans le navigateur (faux pour du ProRes, par exemple)
export type DFile = { fileId: string; name: string; mime?: string; size?: number; light?: string; thumb?: string; playable?: boolean; replace?: number; r?: number };

type Media = Awaited<ReturnType<typeof fileMedia>>;

// Nom du fichier enregistré, toujours avec une extension vidéo / photo connue (celle de l'original, sinon d'après le type).
// Sans elle, l'iPhone partage un document illisible dans Messages au lieu d'une vidéo.
const MEDIA_EXT = /\.(mp4|mov|m4v|webm|mkv|avi|mxf|jpe?g|png|heic|heif|webp|gif|tiff?|mp3|wav|m4a|aac|pdf|zip)$/i;
const EXT: Record<string, string> = { "video/mp4": ".mp4", "video/quicktime": ".mov", "video/x-m4v": ".m4v", "video/webm": ".webm", "image/jpeg": ".jpg", "image/png": ".png", "image/heic": ".heic", "image/webp": ".webp" };
export function saveName(name: string, key = "", mime = "") {
  if (MEDIA_EXT.test(name)) return name;
  return (name || "fichier") + (key.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? EXT[mime] ?? "");
}

async function r2Media(f: DFile): Promise<Media> {
  const mime = f.mime || "video/mp4";
  const image = mime.startsWith("image");
  const [orig, light, thumb, original] = await Promise.all([
    fileUrl(f.fileId),
    f.light ? fileUrl(f.light) : "",
    f.thumb ? fileUrl(f.thumb) : "",
    // Nom affiché sans extension : on remet celle du fichier d'origine pour l'enregistrement (.mp4, .mov, .jpeg…)
    fileUrl(f.fileId, saveName(f.name, f.fileId, mime)),
  ]);
  const playOrig = image || f.playable !== false ? orig : "";
  return {
    name: f.name, mediaType: mime,
    play: light || playOrig, light: light || playOrig, original,
    thumb: thumb || (image ? orig : ""),
    hq: "", efficient: light, originalPlay: playOrig, status: "",
  };
}

// Liens de lecture / téléchargement d'un fichier, quel que soit l'hébergement
export const mediaOf = (d: { storage: string; accountId: string }, f: DFile) => (d.storage === "r2" ? r2Media(f) : fileMedia(d.accountId, f.fileId));

// Qualités proposées au client. R2 : version légère d'abord (démarre vite partout), puis l'original
export function qualitiesOf(d: { storage: string }, m: Media) {
  if (d.storage === "r2") return [
    ...(m.efficient ? [{ key: "light", label: "1080p (léger)", url: m.efficient }] : []),
    ...(m.originalPlay ? [{ key: "original", label: "Original", url: m.originalPlay }] : []),
  ];
  return [
    ...(m.originalPlay || m.hq ? [{ key: "original", label: "Original", url: m.originalPlay || m.hq }] : []),
    ...(m.efficient ? [{ key: "light", label: "Léger", url: m.efficient }] : []),
  ];
}

// Toutes les clés R2 d'une liste de fichiers (original, version légère, vignette)
export const keysOf = (files: DFile[]) => files.flatMap((f) => [f.fileId, f.light ?? "", f.thumb ?? ""]).filter(Boolean);
