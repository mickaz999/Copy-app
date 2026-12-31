import { api } from "@/lib/api";
import { again } from "@/lib/again";
import { makePhotoThumb, makeVideoThumb, ratioOf } from "@/lib/photoThumb";
import { upload } from "@/components/R2Uploader";

const ext = (k: string) => (k.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "format inconnu").toUpperCase();

// Fichiers que ce navigateur ne sait pas lire : la création automatique ne les retélécharge pas à chaque visite
const KEY = "liv-apercus-illisibles";
export const unreadable = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch { return new Set(); } };
const remember = (id: string) => { try { localStorage.setItem(KEY, JSON.stringify([...unreadable().add(id)].slice(-2000))); } catch { /* navigation privée */ } };

let running = false;
export const thumbsRunning = () => running;

// Aperçus manquants d'une livraison déjà envoyée : chaque fichier est lu, réduit, puis la vignette envoyée. Les originaux ne changent pas.
export async function makeThumbs(id: string, opt: { onStep: (done: number, total: number) => void; skip?: Set<string>; stop?: () => boolean }) {
  running = true;
  let made = 0, done = 0, net = 0;
  const unread: Record<string, number> = {};
  try {
    const { links: all } = await api<{ links: { fileId: string; url: string; video?: boolean }[] }>(`livraisons/${id}/r2`, "POST", { action: "thumbLinks" });
    const links = all.filter((l) => !opt.skip?.has(l.fileId));
    opt.onStep(0, links.length);
    // Enregistrées par paquets : si la page se ferme, ce qui est fait reste fait
    let ready: { fileId: string; thumb: string; r: number }[] = [];
    const flush = async () => {
      const items = ready; ready = [];
      if (items.length) made += (await again(() => api<{ saved: number }>(`livraisons/${id}/r2`, "POST", { action: "thumbs", items }))).saved;
    };
    // Un fichier à la fois : plusieurs originaux ouverts ensemble dépassent la mémoire d'un téléphone
    for (const l of links) {
      if (opt.stop?.()) break;
      try {
        const t = l.video
          ? await again(() => makeVideoThumb(l.url))
          : await makePhotoThumb(await again(async () => { const r = await fetch(l.url); if (!r.ok) throw new Error("photo"); return r.blob(); }));
        if (t) ready.push({ fileId: l.fileId, r: await ratioOf(t), thumb: (await again(() => upload(id, t, { role: "thumb", slot: l.fileId.slice(0, l.fileId.lastIndexOf("/")) }, () => {}))).key });
        else { unread[ext(l.fileId)] = (unread[ext(l.fileId)] ?? 0) + 1; remember(l.fileId); }
      } catch { net++; /* fichier suivant : celui-ci restera à refaire */ }
      opt.onStep(++done, links.length);
      if (ready.length >= 5) await flush();
    }
    await flush();
    const why = [
      ...Object.entries(unread).map(([f, n]) => `${n} en ${f} que ce navigateur ne lit pas${/^HEI[CF]$/.test(f) ? " (essaie depuis Safari sur iPhone ou Mac)" : ""}`),
      ...(net ? [`${net} non transféré${net > 1 ? "s" : ""} (connexion ou stockage) : relance`] : []),
    ].join(", ");
    return { made, left: links.length - made, why };
  } finally { running = false; }
}

// Vignettes faites avant l'enregistrement du format : on le relève (petites images, 6 à la fois), sans rien renvoyer d'autre
export async function saveSizes(id: string, stop: () => boolean) {
  const { links } = await api<{ links: { fileId: string; url: string }[] }>(`livraisons/${id}/r2`, "POST", { action: "sizeLinks" });
  for (let i = 0; i < links.length && !stop(); i += 60) {
    const pack = links.slice(i, i + 60), items: { fileId: string; r: number }[] = [];
    await Promise.all([0, 1, 2, 3, 4, 5].map(async () => { for (let l = pack.shift(); l; l = pack.shift()) { const r = await ratioOf(l.url); if (r) items.push({ fileId: l.fileId, r }); } }));
    if (items.length) await again(() => api(`livraisons/${id}/r2`, "POST", { action: "thumbs", items }));
  }
}
