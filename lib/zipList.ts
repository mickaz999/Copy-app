// Liste le contenu d'un zip stocké sur R2 sans le télécharger : lecture du répertoire central par requêtes Range
export type ZipEntry = { name: string; size: number };

async function range(url: string, start: number, end: number) {
  const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
  if (!r.ok && r.status !== 206) throw new Error("Lecture du zip impossible.");
  return new DataView(await r.arrayBuffer());
}
const u64 = (v: DataView, o: number) => Number(v.getBigUint64(o, true));

export async function listZip(url: string, total: number, max = 5000): Promise<ZipEntry[]> {
  const tailLen = Math.min(total, 66_000 + 20);
  const tail = await range(url, total - tailLen, total - 1);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("Zip illisible.");
  let count = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
  // Zip64 (gros fichiers)
  const loc = eocd - 20;
  if (loc >= 0 && tail.getUint32(loc, true) === 0x07064b50) {
    const z64 = u64(tail, loc + 8);
    const rec = await range(url, z64, z64 + 55);
    if (rec.getUint32(0, true) === 0x06064b50) { count = u64(rec, 32); cdSize = u64(rec, 40); cdOff = u64(rec, 48); }
  }
  if (cdSize > 50_000_000) throw new Error("Zip trop grand pour l'aperçu.");
  const cd = await range(url, cdOff, cdOff + cdSize - 1);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength && out.length < max; n++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    let size = cd.getUint32(p + 24, true);
    const nl = cd.getUint16(p + 28, true), el = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl)).replace(/\\/g, "/");
    if (size === 0xffffffff) {
      // Taille réelle dans l'extra Zip64
      let e = p + 46 + nl; const end = e + el;
      while (e + 4 <= end) { const id = cd.getUint16(e, true), len = cd.getUint16(e + 2, true); if (id === 1) { size = u64(cd, e + 4); break; } e += 4 + len; }
    }
    if (!name.endsWith("/") && !name.startsWith("__MACOSX/") && !name.split("/").pop()!.startsWith("._")) out.push({ name, size });
    p += 46 + nl + el + cl;
  }
  return out;
}
