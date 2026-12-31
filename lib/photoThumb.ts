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
