"use client";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, CheckCircle2, Download, Star, X } from "lucide-react";

// « Tout télécharger » pensé pour le téléphone.
// iPhone / iPad : les fichiers sont préparés puis envoyés ensemble à la feuille de partage → « Enregistrer N vidéos » les met dans Photos.
// Android : téléchargements à la suite (ils arrivent dans la galerie, dossier Téléchargements), avec suivi.
// Ordinateur : téléchargements à la suite (fallback).
// Android et ordinateur : le navigateur ne dit pas quand les fichiers sont arrivés, c'est le client qui le confirme.
// L'avis Google n'est proposé qu'une fois tout enregistré.
// `src(i)` renvoie l'adresse JSON { url, name, type } du fichier i (paramètre url=1 des routes de téléchargement).

type Props = { count: number; src: (i: number) => string; direct: (i: number) => string; fallback: () => void | Promise<void>; label: string; noun: string; reviewUrl?: string };
type Step =
  | { s: "idle" }
  | { s: "intro" }
  | { s: "prep"; i: number; total: number; pct: number }
  | { s: "ready"; files: File[]; next: number; total: number }
  | { s: "android"; i: number; total: number }
  | { s: "launch" }
  | { s: "wait" }
  | { s: "done"; total: number }
  | { s: "err"; msg: string };

// Taille max d'un lot partagé d'un coup (mémoire du téléphone) ; au-delà, on enchaîne les lots
const BATCH_BYTES = 1.2e9;
const BATCH_FILES = 10;

export default function SaveAll({ count, src, direct, fallback, label, noun, reviewUrl }: Props) {
  const [step, setStep] = useState<Step>({ s: "idle" });
  const stop = useRef(false);
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
  const android = /android/i.test(ua);
  const canShareFiles = () => { try { return !!navigator.canShare?.({ files: [new File([""], "x.mp4", { type: "video/mp4" })] }); } catch { return false; } };

  // Télécharge un fichier en mémoire, avec la progression
  async function grab(i: number, onPct: (p: number) => void) {
    const info = await (await fetch(src(i))).json();
    if (!info.url) throw new Error(info.error || "Fichier indisponible");
    const r = await fetch(info.url);
    if (!r.ok || !r.body) throw new Error("Téléchargement impossible");
    const len = Number(r.headers.get("content-length")) || 0;
    const reader = r.body.getReader();
    const parts: BlobPart[] = [];
    let got = 0;
    for (;;) {
      if (stop.current) throw new Error("stop");
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (len) onPct(got / len);
    }
    const type = info.type || r.headers.get("content-type") || "";
    return new File(parts, info.name || `fichier-${i + 1}`, { type });
  }

  // Prépare le lot qui commence au fichier `from`
  async function prepare(from: number) {
    stop.current = false;
    const files: File[] = [];
    let bytes = 0, i = from;
    try {
      for (; i < count && files.length < BATCH_FILES; i++) {
        setStep({ s: "prep", i, total: count, pct: 0 });
        const f = await grab(i, (pct) => setStep({ s: "prep", i, total: count, pct }));
        files.push(f); bytes += f.size;
        if (bytes >= BATCH_BYTES) { i++; break; }
      }
      if (!navigator.canShare?.({ files })) throw new Error("share");
      setStep({ s: "ready", files, next: i, total: count });
    } catch (e) {
      if ((e as Error).message === "stop") return setStep({ s: "idle" });
      // Partage impossible (fichiers trop lourds…) : téléchargement classique
      setStep({ s: "err", msg: "Ton téléphone n'a pas pu tout préparer d'un coup. Les fichiers vont se télécharger un par un." });
      fallback();
    }
  }

  async function share(files: File[], next: number) {
    try {
      await navigator.share({ files });
      if (next < count) prepare(next); else setStep({ s: "done", total: count });
    } catch (e) {
      // Partage annulé : on laisse le bouton pour réessayer
      if ((e as Error).name !== "AbortError") setStep({ s: "err", msg: "L'enregistrement n'a pas marché. Réessaie, ou télécharge les fichiers un par un." });
    }
  }

  // Android : un téléchargement par fichier, espacés, avec suivi
  async function androidAll() {
    stop.current = false;
    for (let i = 0; i < count; i++) {
      if (stop.current) return setStep({ s: "idle" });
      setStep({ s: "android", i, total: count });
      const f = document.createElement("iframe"); f.style.display = "none"; f.src = direct(i);
      document.body.appendChild(f); setTimeout(() => f.remove(), 120_000);
      await new Promise((ok) => setTimeout(ok, 1800));
    }
    setStep(stop.current ? { s: "idle" } : { s: "wait" });
  }

  // Ordinateur : fermer la fenêtre n'arrête pas les téléchargements
  async function desktopAll() {
    stop.current = false;
    setStep({ s: "launch" });
    await fallback();
    if (!stop.current) setStep({ s: "wait" });
  }

  // Avis déjà ouvert depuis cet appareil : on ne redemande plus
  const askReview = () => { try { return !!reviewUrl && !localStorage.getItem("liv-review-done"); } catch { return !!reviewUrl; } };
  const reviewed = () => { try { localStorage.setItem("liv-review-done", "1"); } catch {} setTimeout(close); };

  function start() {
    if (ios && canShareFiles()) return setStep({ s: "intro" });
    if (android) return androidAll();
    desktopAll();
  }
  const close = () => { stop.current = true; setStep({ s: "idle" }); };

  const many = count > 1;
  const lots = Math.ceil(count / BATCH_FILES); // au moins : les vidéos lourdes font plus de lots
  const e = noun === "fichiers" ? "s" : "es"; // accord : « prêts » / « prêtes »
  // Rendue dans <body> : une carte floutée au-dessus la coincerait sinon
  const sheet = (body: React.ReactNode) => createPortal(
    <div className="save-sheet-bg" onClick={close}>
      <div className="save-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-live="polite">
        <button className="ghost save-x" aria-label="Fermer" onClick={close}><X size={18} /></button>
        {body}
      </div>
    </div>,
    document.body,
  );

  return (
    <>
      <button onClick={start}><Download size={16} /> {label}</button>
      {step.s === "intro" && sheet(<>
        <b>Enregistrer tes {noun} sur ton iPhone</b>
        <ol className="save-steps">
          <li>Tes {noun} se préparent. Garde cette page ouverte.</li>
          <li>Touche <b>« Enregistrer dans Photos »</b>.</li>
          <li>Dans la fenêtre d&apos;Apple, touche <b>« Enregistrer {count} {noun} »</b>{lots > 1 ? " (le nombre change à chaque lot)" : ""}.</li>
        </ol>
        <span className="muted small">{lots > 1 ? `Il y a ${count} ${noun} : ça se fait en ${lots} enregistrements au moins, la suite se prépare toute seule.` : `Un seul enregistrement suffit, sauf si tes ${noun} sont très lourd${e} : la suite se prépare alors toute seule.`}</span>
        <button className="primary save-go" onClick={() => prepare(0)}>C&apos;est parti</button>
      </>)}
      {step.s === "prep" && sheet(<>
        <b>Préparation de tes {noun}…</b>
        <span className="muted">{step.i + 1} sur {step.total}{step.pct ? ` · ${Math.round(step.pct * 100)} %` : ""}</span>
        <div className="save-bar"><i style={{ width: `${((step.i + step.pct) / step.total) * 100}%` }} /></div>
        <span className="muted small">Garde cette page ouverte, ça peut prendre un moment en 4G.</span>
      </>)}
      {step.s === "ready" && sheet(<>
        <CheckCircle2 size={30} className="save-ok" />
        <b>{step.files.length > 1 ? `${step.files.length} ${noun} prêt${e}` : "C'est prêt"}</b>
        <span className="muted">Touche le bouton, puis <b>« Enregistrer {step.files.length > 1 ? `${step.files.length} ${noun}` : noun === "photos" ? "l'image" : "la vidéo"} »</b> : {step.files.length > 1 ? (e === "s" ? "ils arrivent" : "elles arrivent") : "elle arrive"} direct dans ta photothèque.</span>
        <button className="primary save-go" onClick={() => share(step.files, step.next)}><Download size={17} /> Enregistrer dans Photos</button>
        {step.next < step.total && <span className="muted small">Ensuite on prépare la suite ({step.total - step.next} restant{step.total - step.next > 1 ? "s" : ""}).</span>}
      </>)}
      {step.s === "android" && sheet(<>
        <b>Téléchargement de tes {noun}…</b>
        <span className="muted">{step.i + 1} sur {step.total}</span>
        <div className="save-bar"><i style={{ width: `${((step.i + 1) / step.total) * 100}%` }} /></div>
        <span className="muted small">Si ton téléphone demande d&apos;autoriser plusieurs téléchargements, accepte. Tes {noun} arrivent dans ta galerie (dossier Téléchargements).</span>
      </>)}
      {step.s === "launch" && sheet(<>
        <b>Lancement de tes téléchargements…</b>
        <span className="muted">Si ton navigateur demande d&apos;autoriser plusieurs téléchargements, accepte.</span>
      </>)}
      {step.s === "wait" && sheet(<>
        <Download size={30} />
        <b>Tes {count} {noun} arrivent</b>
        <span className="muted">Le téléchargement continue dans ton navigateur. Quand tout est arrivé, touche le bouton.</span>
        <button className="primary save-go" onClick={() => setStep({ s: "done", total: count })}><CheckCircle2 size={17} /> J&apos;ai tout reçu</button>
      </>)}
      {step.s === "done" && sheet(<>
        <CheckCircle2 size={30} className="save-ok" />
        <b>{many ? `Tes ${step.total} ${noun} sont enregistré${e}` : "C'est enregistré"}</b>
        <span className="muted">{android ? "Retrouve-les dans ta galerie." : ios ? "Retrouve-les dans ta photothèque." : "Retrouve-les dans ton dossier Téléchargements."}</span>
        {askReview() ? (
          <div className="save-review">
            <span className="stars">{[0, 1, 2, 3, 4].map((i) => <Star key={i} size={20} fill="currentColor" strokeWidth={0} />)}</span>
            <b>Le résultat te plaît ?</b>
            <span className="muted">Quelques mots sur Google m&apos;aident énormément à faire connaître mon travail. Trente secondes suffisent.</span>
            <a className="save-review-go" href={reviewUrl} target="_blank" rel="noreferrer" onClick={reviewed}>Laisser un avis Google <ArrowUpRight size={17} /></a>
            <button className="ghost" onClick={close}>Plus tard</button>
          </div>
        ) : <button className="primary save-go" onClick={close}>Super</button>}
      </>)}
      {step.s === "err" && sheet(<>
        <b>Petit souci</b>
        <span className="muted">{step.msg}</span>
        <button className="save-go" onClick={close}>OK</button>
      </>)}
    </>
  );
}
