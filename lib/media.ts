import { fileMedia } from "@/lib/frameio";
import { fileUrl } from "@/lib/r2";

// Fichier d'une livraison. Frame.io : { fileId, name }.
// R2 : fileId = clé du fichier original, light = version 1080p (facultative), thumb = vignette,
// playable = l'original se lit dans le navigateur (faux pour du ProRes, par exemple)
export type DFile = { fileId: string; name: string; mime?: string; size?: number; light?: string; thumb?: string; playable?: boolean; replace?: number };

type Media = Awaited<ReturnType<typeof fileMedia>>;

async function r2Media(f: DFile): Promise<Media> {
  const mime = f.mime || "video/mp4";
  const image = mime.startsWith("image");
  const [orig, light, thumb, original] = await Promise.all([
    fileUrl(f.fileId),
    f.light ? fileUrl(f.light) : "",
    f.thumb ? fileUrl(f.thumb) : "",
    // Nom affiché sans extension : on remet celle du fichier d'origine pour l'enregistrement (.mp4, .mov, .jpeg…)
    fileUrl(f.fileId, /\.[a-z0-9]{2,5}$/i.test(f.name) ? f.name : `${f.name}${f.fileId.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? ""}`),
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
