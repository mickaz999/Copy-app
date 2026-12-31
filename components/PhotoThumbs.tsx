"use client";
import { useEffect, useRef, useState } from "react";
import { Images } from "lucide-react";
import { makeThumbs, saveSizes, thumbsRunning, unreadable } from "@/lib/makeThumbs";
import { noThumb } from "@/lib/noThumb";

type F = { fileId: string; mime?: string; thumb?: string; light?: string; playable?: boolean; r?: number };
type D = { id: string; title: string; files: string; storage?: string; purgedAt?: string | null };
type Msg = (m: { ok: boolean; text: string }) => void;
const missing = (d: { files: string }) => (JSON.parse(d.files || "[]") as F[]).filter(noThumb);
const s = (n: number) => (n > 1 ? "s" : "");
const report = (r: { made: number; left: number; why: string }) => `${r.made} aperçu${s(r.made)} créé${s(r.made)}, ${r.left} à refaire${r.why ? ` : ${r.why}` : ""}.`;

function Progress({ title, done, total }: { title: string; done: number; total: number }) {
  return (
    <div className="r2-job">
      <div className="row"><span className="r2-job-name">{title}</span><span className="muted small">{done} sur {total}</span></div>
      <div className="r2-bar"><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      <div className="muted small">Garde cette page ouverte.</div>
    </div>
  );
}

// Page Livraisons ouverte sur ordinateur : les aperçus manquants de toutes les livraisons se créent tout seuls, l'une après l'autre.
// Pas sur téléphone (données mobiles, mémoire) : le bouton de chaque livraison reste là pour ça.
export function AutoThumbs({ list, onDone, onMsg }: { list: D[]; onDone: () => void; onMsg: Msg }) {
  const [run, setRun] = useState<{ title: string; done: number; total: number } | null>(null);
  const started = useRef(false), off = useRef(false);
  useEffect(() => { off.current = false; return () => { off.current = true; }; }, []);
  useEffect(() => {
    if (started.current || !list.length || thumbsRunning() || window.matchMedia("(pointer: coarse)").matches) return;
    started.current = true;
    (async () => {
      const live = list.filter((d) => d.storage === "r2" && !d.purgedAt);
      // Formats d'abord (rapide) : la galerie du client réserve la bonne place à chaque fichier
      for (const d of live) if (!off.current && (JSON.parse(d.files || "[]") as F[]).some((f) => f.thumb && !f.r)) await saveSizes(d.id, () => off.current).catch(() => {});
      const skip = unreadable(), sum = { made: 0, left: 0, why: "" };
      for (const d of live) {
        if (off.current) return;
        if (!missing(d).some((f) => !skip.has(f.fileId))) continue;
        try {
          const r = await makeThumbs(d.id, { skip, stop: () => off.current, onStep: (done, total) => setRun({ title: `Création des aperçus · ${d.title}`, done, total }) });
          sum.made += r.made; sum.left += r.left;
          if (r.why) sum.why += `${sum.why ? " ; " : ""}${d.title} : ${r.why}`;
          if (r.made) onDone();
        } catch { sum.left++; sum.why += `${sum.why ? " ; " : ""}${d.title} : création interrompue`; }
      }
      setRun(null);
      if (!off.current && (sum.made || sum.left)) onMsg(sum.left ? { ok: false, text: report(sum) } : { ok: true, text: `${sum.made} aperçu${s(sum.made)} créé${s(sum.made)} automatiquement.` });
    })();
  }, [list]);
  return run && <Progress {...run} />;
}

// Dans une livraison : fabriquer ses aperçus manquants à la demande
export default function PhotoThumbs({ d, onDone, onMsg }: { d: { id: string; files: string }; onDone: () => void; onMsg: Msg }) {
  const list = missing(d), todo = list.length;
  const videos = list.filter((f) => !f.mime?.startsWith("image")).length, photos = todo - videos;
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);

  async function start() {
    if (thumbsRunning()) return onMsg({ ok: true, text: "La création des aperçus est déjà en cours." });
    try {
      const r = await makeThumbs(d.id, { onStep: (done, total) => setRun({ done, total }) });
      onMsg(r.left ? { ok: false, text: report(r) } : { ok: true, text: "Aperçus créés : la galerie s'ouvre vite, même lien pour le client." });
    } catch { onMsg({ ok: false, text: "Création des aperçus interrompue. Relance : ce qui est déjà fait est gardé." }); }
    setRun(null); onDone();
  }

  if (run) return <Progress title="Création des aperçus…" {...run} />;
  if (!todo) return null;
  return (
    <div className="r2-job">
      <div className="muted small">{[photos && `${photos} photo${s(photos)}`, videos && `${videos} vidéo${s(videos)}`].filter(Boolean).join(" et ")} sans aperçu dans la galerie : c&apos;est plus long à charger et moins clair pour le client.</div>
      <div className="row"><button onClick={start}><Images size={15} /> Créer les aperçus légers</button></div>
    </div>
  );
}
