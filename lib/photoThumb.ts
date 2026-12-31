// Vignette JPEG d'une photo (1000 px sur le grand côté), fabriquée dans le navigateur.
// La galerie du client charge ces vignettes, pas les originaux de plusieurs Mo.
const SIDE = 1000;

// Lecture directe, sinon par une balise image : l'iPhone et Safari lisent certains formats (HEIC) seulement ainsi
async function read(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; free: () => void }> {
  try {
    const b = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { src: b, w: b.width, h: b.height, free: () => b.close() };
  } catch {
    const url = URL.createObjectURL(file), img = new Image();
    const free = () => { img.src = ""; URL.revokeObjectURL(url); };
    try {
      await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
      if (!img.naturalWidth) throw new Error("photo");
      return { src: img, w: img.naturalWidth, h: img.naturalHeight, free };
    } catch (e) { free(); throw e; }
  }
}

export async function makePhotoThumb(file: Blob): Promise<Blob | null> {
  let bmp: Awaited<ReturnType<typeof read>> | null = null;
  try {
    bmp = await read(file);
    const k = Math.min(1, SIDE / Math.max(bmp.w, bmp.h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.w * k)); c.height = Math.max(1, Math.round(bmp.h * k));
    const g = c.getContext("2d");
    if (!g) return null;
    g.imageSmoothingQuality = "high";
    // Fond blanc : un PNG transparent deviendrait noir en JPEG
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp.src, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.8));
    c.width = c.height = 0; // Safari garde sinon la mémoire du dessin
    return out;
  } catch { return null; } // format que le navigateur ne lit pas (HEIC, RAW…) : la galerie garde l'original
  finally { bmp?.free(); }
}

// Vignette JPEG d'une vidéo en ligne (image à 1 s, 640 px de large au plus). Le navigateur ne lit que le début du fichier.
// null = vidéo que ce navigateur ne lit pas ; erreur = trop long (connexion)
export async function makeVideoThumb(url: string, ms = 20_000, signal?: AbortSignal): Promise<Blob | null> {
  const v = document.createElement("video");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    v.crossOrigin = "anonymous"; v.muted = true; v.playsInline = true; v.preload = "auto";
    const ready = await new Promise<boolean>((ok, ko) => {
      signal?.addEventListener("abort", () => ko(new Error("arrêté")), { once: true });
      timer = setTimeout(() => ko(new Error("vidéo trop longue à charger")), ms);
      const check = () => { if (v.readyState >= 2 && !v.seeking && v.currentTime > 0) ok(true); };
      v.onerror = () => ok(false);
      v.onloadedmetadata = () => {
        if (!v.videoWidth) return ok(false); // son seul, ou image non lue
        v.currentTime = Math.min(1, (v.duration || 3) / 3);
        v.play().catch(() => {}); // l'iPhone ne charge l'image qu'à la lecture (sans le son)
      };
      v.onseeked = v.onloadeddata = v.oncanplay = v.ontimeupdate = check;
      v.src = url;
    });
    if (!ready) return null;
    v.pause();
    const k = Math.min(1, 640 / v.videoWidth), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(v.videoWidth * k)); c.height = Math.max(1, Math.round(v.videoHeight * k));
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.82));
    c.width = c.height = 0;
    return out;
  } finally {
    clearTimeout(timer);
    v.onerror = v.onloadedmetadata = v.onseeked = v.onloadeddata = v.oncanplay = v.ontimeupdate = null;
    v.pause(); v.removeAttribute("src"); v.load(); // rend la mémoire tout de suite
  }
}

// Format (largeur / hauteur) d'une vignette, d'après son fichier ou son adresse. 0 = illisible
export async function ratioOf(src: Blob | string): Promise<number> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src), img = new Image();
  try {
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
    return img.naturalHeight ? Math.round((img.naturalWidth / img.naturalHeight) * 1000) / 1000 : 0;
  } catch { return 0; }
  finally { if (typeof src !== "string") URL.revokeObjectURL(url); }
}
