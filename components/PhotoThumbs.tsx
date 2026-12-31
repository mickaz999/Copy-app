"use client";
import { useRef, useState } from "react";
import { Images } from "lucide-react";
import { api } from "@/lib/api";
import { makePhotoThumb } from "@/lib/photoThumb";
import { upload } from "@/components/R2Uploader";

type F = { fileId: string; mime?: string; thumb?: string };

// Livraison déjà envoyée dont les photos n'ont pas de vignette : le client charge les originaux, c'est long.
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
// Coupure passagère : trois essais avant d'abandonner la photo
async function again<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) try { return await f(); } catch (e) { if (i === 3) throw e; await wait(1500 * i); }
}
const ext = (k: string) => (k.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "format inconnu").toUpperCase();

// Un clic les fabrique ici (photo lue, réduite, vignette envoyée). Les originaux ne changent pas.
export default function PhotoThumbs({ d, onDone, onMsg }: { d: { id: string; files: string }; onDone: () => void; onMsg: (m: { ok: boolean; text: string }) => void }) {
  const todo = (JSON.parse(d.files || "[]") as F[]).filter((f) => f.mime?.startsWith("image") && !f.thumb).length;
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const busy = useRef(false);

  async function start() {
    if (busy.current) return;
    busy.current = true;
    let made = 0, done = 0, net = 0;
    const unread: Record<string, number> = {}; // photos que ce navigateur ne lit pas, par format
    try {
      const { links } = await api<{ links: { fileId: string; url: string }[] }>(`livraisons/${d.id}/r2`, "POST", { action: "thumbLinks" });
      setRun({ done: 0, total: links.length });
      const queue = [...links];
      let ready: { fileId: string; thumb: string }[] = [];
      // Enregistrées par paquets, une écriture à la fois : si la page se ferme, ce qui est fait reste fait
      let chain = Promise.resolve();
      const flush = () => {
        const items = ready; ready = [];
        if (items.length) chain = chain.then(async () => { made += (await api<{ saved: number }>(`livraisons/${d.id}/r2`, "POST", { action: "thumbs", items })).saved; });
        return chain;
      };
      // Une photo à la fois : plusieurs originaux ouverts ensemble dépassent la mémoire d'un téléphone
      for (const l of queue) {
        try {
          const blob = await again(async () => { const r = await fetch(l.url); if (!r.ok) throw new Error("photo"); return r.blob(); });
          const t = await makePhotoThumb(blob);
          if (t) ready.push({ fileId: l.fileId, thumb: (await again(() => upload(d.id, t, { role: "thumb", slot: l.fileId.slice(0, l.fileId.lastIndexOf("/")) }, () => {}))).key });
          else unread[ext(l.fileId)] = (unread[ext(l.fileId)] ?? 0) + 1;
        } catch { net++; /* photo suivante : elle restera à refaire */ }
        setRun({ done: ++done, total: links.length });
        if (ready.length >= 5) await flush();
      }
      await flush();
      const left = links.length - made;
      const why = [
        ...Object.entries(unread).map(([f, n]) => `${n} en ${f} que ce navigateur ne lit pas${/^HEI[CF]$/.test(f) ? " (essaie depuis Safari sur iPhone ou Mac)" : ""}`),
        ...(net ? [`${net} non transférée${net > 1 ? "s" : ""} (connexion ou stockage) : relance`] : []),
      ].join(", ");
      onMsg(left ? { ok: false, text: `${made} aperçu${made > 1 ? "s" : ""} créé${made > 1 ? "s" : ""}, ${left} à refaire${why ? ` : ${why}` : ""}.` } : { ok: true, text: "Aperçus créés : la galerie s'ouvre vite, même lien pour le client." });
    } catch { onMsg({ ok: false, text: "Création des aperçus interrompue. Relance : ce qui est déjà fait est gardé." }); }
    busy.current = false; setRun(null); onDone();
  }

  if (!todo && !run) return null;
  return (
    <div className="r2-job">
      {run ? <>
        <div className="row"><span className="r2-job-name">Création des aperçus…</span><span className="muted small">{run.done} sur {run.total}</span></div>
        <div className="r2-bar"><i style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} /></div>
        <div className="muted small">Garde cette page ouverte.</div>
      </> : <>
        <div className="muted small">{todo} photo{todo > 1 ? "s s'affichent" : " s'affiche"} en pleine qualité dans la galerie : c&apos;est long à charger pour le client.</div>
        <div className="row"><button onClick={start}><Images size={15} /> Créer les aperçus légers</button></div>
      </>}
    </div>
  );
}
