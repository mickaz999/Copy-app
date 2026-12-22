// Zip fabriqué dans le navigateur, au fil du téléchargement : les fichiers viennent directement de R2 (adresses signées),
// rien ne passe par le serveur. Sans compression (photos et vidéos le sont déjà), Zip64 pour dépasser 4 Go.

export type ZipFile = { path: string; size: number; url: string; date: string };
// Destination : `write` écrit à une position précise (l'en-tête d'un gros fichier est complété une fois son contenu lu)
// `seq` : destination sans retour en arrière possible, la somme de contrôle est alors écrite après le contenu
export type ZipSink = { seq?: boolean; write: (pos: number, data: Uint8Array) => Promise<void> };
export type ZipProgress = { files: number; bytes: number };

const SMALL = 8 * 1024 * 1024; // en dessous : chargé en mémoire, plusieurs à la fois
const AHEAD = 8;
const TRIES = 25; // environ 2 min de coupure tolérées
const FIRST_TRIES = 5; // rien reçu du tout : inutile d'insister
const MAX32 = 0xffffffff;

const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(data: Uint8Array, crc: number) {
  let c = ~crc;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

let reached = false; // le stockage a déjà répondu
class Gone extends Error {}
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// Lit un fichier ; après une coupure, reprend là où on s'était arrêté
async function pull(url: string, signal: AbortSignal, onData: (d: Uint8Array) => Promise<void> | void) {
  let got = 0;
  for (let attempt = 1; ; attempt++) {
    const before = got;
    try {
      const r = await fetch(url, { signal, headers: got ? { Range: `bytes=${got}-` } : undefined });
      if (r.status === 404) throw new Gone();
      if (got && r.status === 416) return got; // tout était déjà arrivé
      if (!r.ok || !r.body || (got && r.status !== 206)) throw new Error(`HTTP ${r.status}`);
      const want = got + (Number(r.headers.get("content-length")) || 0);
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length; reached = true;
        try { await onData(value); } catch (e) { reader.cancel().catch(() => {}); throw new SinkError(e as Error); }
      }
      if (got < want) throw new Error("coupure");
      return got;
    } catch (e) {
      if (signal.aborted || e instanceof Gone || e instanceof SinkError) throw e;
      if (got > before) attempt = 1; // ça avance : on repart avec tous les essais
      if (attempt >= (reached ? TRIES : FIRST_TRIES)) throw new Error("Connexion au stockage impossible ou trop instable.");
      await pause(Math.min(800 * attempt, 5000));
    }
  }
}
// Erreur d'écriture (disque plein…) : inutile de retélécharger
class SinkError extends Error { constructor(e: Error) { super(e.message); this.name = e.name; } }

type Entry = { name: Uint8Array; date: number; crc: number; size: number; offset: number; after?: boolean };

function dosDate(iso: string) {
  const d = new Date(iso);
  return (((d.getFullYear() - 1980) << 25) | ((d.getMonth() + 1) << 21) | (d.getDate() << 16) | (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) >>> 0;
}

const flags = (e: Entry) => 0x0800 | (e.after ? 8 : 0); // noms en UTF-8 ; 8 = tailles après le contenu
function descriptor(e: Entry, big: boolean) {
  const b = new Uint8Array(big ? 24 : 16), v = new DataView(b.buffer);
  v.setUint32(0, 0x08074b50, true); v.setUint32(4, e.crc, true);
  if (big) { v.setBigUint64(8, BigInt(e.size), true); v.setBigUint64(16, BigInt(e.size), true); }
  else { v.setUint32(8, e.size, true); v.setUint32(12, e.size, true); }
  return b;
}

function localHeader(e: Entry, big: boolean) {
  const b = new Uint8Array(30 + e.name.length + (big ? 20 : 0)), v = new DataView(b.buffer);
  v.setUint32(0, 0x04034b50, true); v.setUint16(4, big ? 45 : 20, true); v.setUint16(6, flags(e), true);
  v.setUint32(10, e.date, true); v.setUint32(14, e.crc, true);
  v.setUint32(18, big ? MAX32 : e.size, true); v.setUint32(22, big ? MAX32 : e.size, true);
  v.setUint16(26, e.name.length, true); v.setUint16(28, big ? 20 : 0, true);
  b.set(e.name, 30);
  if (big) { const o = 30 + e.name.length; v.setUint16(o, 1, true); v.setUint16(o + 2, 16, true); v.setBigUint64(o + 4, BigInt(e.size), true); v.setBigUint64(o + 12, BigInt(e.size), true); }
  return b;
}

function centralHeader(e: Entry) {
  const bigSize = e.size >= MAX32, bigOff = e.offset >= MAX32;
  const len = (bigSize ? 16 : 0) + (bigOff ? 8 : 0), extra = len ? len + 4 : 0;
  const b = new Uint8Array(46 + e.name.length + extra), v = new DataView(b.buffer);
  v.setUint32(0, 0x02014b50, true); v.setUint16(4, extra ? 45 : 20, true); v.setUint16(6, extra ? 45 : 20, true); v.setUint16(8, flags(e), true);
  v.setUint32(12, e.date, true); v.setUint32(16, e.crc, true);
  v.setUint32(20, bigSize ? MAX32 : e.size, true); v.setUint32(24, bigSize ? MAX32 : e.size, true);
  v.setUint16(28, e.name.length, true); v.setUint16(30, extra, true);
  v.setUint32(42, bigOff ? MAX32 : e.offset, true);
  b.set(e.name, 46);
  if (extra) {
    let o = 46 + e.name.length;
    v.setUint16(o, 1, true); v.setUint16(o + 2, len, true); o += 4;
    if (bigSize) { v.setBigUint64(o, BigInt(e.size), true); v.setBigUint64(o + 8, BigInt(e.size), true); o += 16; }
    if (bigOff) v.setBigUint64(o, BigInt(e.offset), true);
  }
  return b;
}

function ending(count: number, cdSize: number, cdOff: number) {
  const big = count >= 0xffff || cdSize >= MAX32 || cdOff >= MAX32;
  const b = new Uint8Array(big ? 98 : 22), v = new DataView(b.buffer);
  let o = 0;
  if (big) {
    v.setUint32(0, 0x06064b50, true); v.setBigUint64(4, 44n, true); v.setUint16(12, 45, true); v.setUint16(14, 45, true);
    v.setBigUint64(24, BigInt(count), true); v.setBigUint64(32, BigInt(count), true); v.setBigUint64(40, BigInt(cdSize), true); v.setBigUint64(48, BigInt(cdOff), true);
    v.setUint32(56, 0x07064b50, true); v.setBigUint64(64, BigInt(cdOff + cdSize), true); v.setUint32(72, 1, true);
    o = 76;
  }
  v.setUint32(o, 0x06054b50, true);
  v.setUint16(o + 8, Math.min(count, 0xffff), true); v.setUint16(o + 10, Math.min(count, 0xffff), true);
  v.setUint32(o + 12, Math.min(cdSize, MAX32), true); v.setUint32(o + 16, Math.min(cdOff, MAX32), true);
  return b;
}

// Écrit le zip dans `sink`. Renvoie les fichiers introuvables sur le stockage (ignorés).
export async function writeZip(files: ZipFile[], sink: ZipSink, signal: AbortSignal, onProgress: (p: ZipProgress) => void) {
  const enc = new TextEncoder();
  const entries: Entry[] = [], missing: string[] = [], used = new Set<string>();
  let pos = 0, bytes = 0;
  const put = async (d: Uint8Array) => { await sink.write(pos, d); pos += d.length; };
  // Deux fichiers au même endroit : « nom (2).jpg » (sans tenir compte des majuscules, comme Windows)
  const unique = (path: string) => {
    const m = path.match(/^(.*?)(\.[^./]+)?$/)!;
    let p = path;
    for (let i = 2; used.has(p.toLowerCase()); i++) p = `${m[1]} (${i})${m[2] ?? ""}`;
    used.add(p.toLowerCase());
    return p;
  };

  // Petits fichiers : les suivants se chargent pendant qu'on écrit
  const ready = new Map<number, Promise<Uint8Array[]>>();
  const load = (i: number) => {
    if (i >= files.length || files[i].size > SMALL || ready.has(i)) return;
    const parts: Uint8Array[] = [];
    const p = pull(files[i].url, signal, (d) => { parts.push(d); }).then(() => parts);
    p.catch(() => {}); // l'erreur est traitée quand vient le tour du fichier
    ready.set(i, p);
  };

  for (let i = 0; i < files.length; i++) {
    signal.throwIfAborted();
    for (let j = i; j < i + AHEAD; j++) load(j);
    const f = files[i], start = pos;
    const e: Entry = { name: new Uint8Array(), date: dosDate(f.date), crc: 0, size: 0, offset: start };
    try {
      const small = ready.get(i);
      if (small) {
        const parts = await small;
        ready.delete(i);
        e.name = enc.encode(unique(f.path));
        for (const d of parts) { e.crc = crc32(d, e.crc); e.size += d.length; }
        await put(localHeader(e, false));
        for (const d of parts) await put(d);
        bytes += e.size;
      } else {
        const big = f.size >= MAX32;
        e.name = enc.encode(unique(f.path));
        e.after = sink.seq;
        // En-tête réservé dès les premières données, complété à la fin
        await pull(f.url, signal, async (d) => {
          if (!e.size) await put(localHeader(e, big));
          e.crc = crc32(d, e.crc); e.size += d.length;
          await put(d);
          bytes += d.length; onProgress({ files: i, bytes });
        });
        if (!big && e.size >= MAX32) throw new Error(`Taille inattendue pour ${f.path}.`);
        if (!e.size) e.after = false;
        if (e.after) await put(descriptor(e, big));
        else if (e.size) await sink.write(start, localHeader(e, big)); else await put(localHeader(e, big));
      }
      entries.push(e);
    } catch (err) {
      if (!(err instanceof Gone)) throw err;
      if (e.size) throw new Error(`${f.path} a été supprimé pendant le téléchargement.`);
      missing.push(f.path); ready.delete(i);
    }
    onProgress({ files: i + 1, bytes });
  }

  const cdOff = pos;
  // Répertoire écrit par paquets (des milliers d'entrées)
  let batch: Uint8Array[] = [], len = 0;
  const flush = async () => { const all = new Uint8Array(len); let o = 0; for (const b of batch) { all.set(b, o); o += b.length; } batch = []; len = 0; await put(all); };
  for (const e of entries) { const h = centralHeader(e); batch.push(h); len += h.length; if (len > 1 << 20) await flush(); }
  if (len) await flush();
  await put(ending(entries.length, pos - cdOff, cdOff));
  return missing;
}

// Regroupe les petites écritures (des milliers d'en-têtes) avant de les envoyer au disque
export function buffered(sink: ZipSink, max = 4 * 1024 * 1024): ZipSink & { flush: () => Promise<void> } {
  let parts: Uint8Array[] = [], start = 0, len = 0;
  const flush = async () => {
    if (!len) return;
    const all = new Uint8Array(len); let o = 0;
    for (const p of parts) { all.set(p, o); o += p.length; }
    const at = start; parts = []; len = 0;
    await sink.write(at, all);
  };
  return {
    seq: sink.seq,
    flush,
    async write(pos, data) {
      if (len && pos !== start + len) await flush();
      if (!len) start = pos;
      parts.push(data); len += data.length;
      if (len >= max) await flush();
    },
  };
}
