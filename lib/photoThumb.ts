// Vignette JPEG d'une photo (1000 px sur le grand côté), fabriquée dans le navigateur.
// La galerie du client charge ces vignettes, pas les originaux de plusieurs Mo.
const SIDE = 1000;

export async function makePhotoThumb(file: Blob): Promise<Blob | null> {
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext("2d");
    if (!g) return null;
    g.imageSmoothingQuality = "high";
    // Fond blanc : un PNG transparent deviendrait noir en JPEG
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.8));
  } catch { return null; } // format que le navigateur ne lit pas (HEIC, RAW…) : la galerie garde l'original
  finally { bmp?.close(); }
}
