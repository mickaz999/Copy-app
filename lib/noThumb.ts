// Fichier R2 dont l'aperçu peut être fabriqué après coup : photo, ou vidéo lisible dans un navigateur
export const noThumb = (f: { mime?: string; thumb?: string; light?: string; playable?: boolean }) =>
  !f.thumb && (!f.mime || f.mime.startsWith("image") || (f.mime.startsWith("video") && (!!f.light || f.playable !== false)));
