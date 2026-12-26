"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, Download, Timer, AlertTriangle, Eye, X, FileText, Film, Music, Image as Img, File, Folder, FileArchive, ChevronRight, ArrowLeft } from "lucide-react";
import Logo from "@/components/Logo";
import { tokenOf } from "@/lib/site";
import ZipBar from "@/components/ZipBar";
import { useZip, ZIP_FROM, zipSafe } from "@/lib/useZip";

type F = { name: string; size: number; url: string; view: string };
const ext = (n: string) => n.split(".").pop()!.toLowerCase();
const kind = (n: string) => { const e = ext(n); return ["jpg", "jpeg", "png", "gif", "webp", "avif", "svg"].includes(e) ? "img" : ["mp4", "webm", "mov", "m4v"].includes(e) ? "video" : ["mp3", "wav", "m4a", "ogg", "aac", "flac"].includes(e) ? "audio" : e === "pdf" ? "pdf" : ""; };
const KIcon = ({ n }: { n: string }) => { const k = kind(n); const I = /\.zip$/i.test(n) ? FileArchive : k === "img" ? Img : k === "video" ? Film : k === "audio" ? Music : k === "pdf" ? FileText : File; return <I size={15} />; };
type Z = { name: string; size: number };
// Contenu d'un dossier : sous-dossiers (avec taille totale) et fichiers directs
function listDir<T extends { name: string; size: number }>(items: T[], dir: string) {
  const pre = dir ? dir + "/" : "";
  const dirs = new Map<string, { n: number; size: number }>(); const files: T[] = [];
  for (const it of items) {
    if (!it.name.startsWith(pre)) continue;
    const rest = it.name.slice(pre.length); const i = rest.indexOf("/");
    if (i < 0) files.push(it); else { const k = rest.slice(0, i); const c = dirs.get(k) ?? { n: 0, size: 0 }; c.n++; c.size += it.size; dirs.set(k, c); }
  }
  return { dirs: [...dirs.entries()].sort((a, b) => a[0].localeCompare(b[0])), files: files.sort((a, b) => a.name.localeCompare(b.name)) };
}
const base = (n: string) => n.split("/").pop()!;
type Data = { title: string; client: string; message: string; expiresAt: string; files: F[] };
const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} Go` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.ceil(n / 1e3)} Ko`);

// Page publique : téléchargement d'un projet, lien valable 48 h
export default function Transfer({ params }: { params: { token: string } }) {
  const api = `/api/transfert/${tokenOf(params.token)}`;
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState<F | null>(null);
  const [cur, setCur] = useState<F | null>(null);
  const [dir, setDir] = useState("");
  const [zip, setZip] = useState<{ f: F; entries?: Z[]; err?: string } | null>(null);
  const [zdir, setZdir] = useState("");
  const here = d ? listDir(d.files, dir) : { dirs: [], files: [] };
  const big = cur ?? here.files.find((f) => ["video", "pdf", "audio"].includes(kind(f.name))) ?? null;
  function openZip(f: F) {
    setZip({ f }); setZdir("");
    fetch(`${api}?zip=${encodeURIComponent(f.name)}`).then(async (r) => { const j = await r.json(); setZip({ f, ...(r.ok ? { entries: j.entries } : { err: j.error ?? "Zip illisible." }) }); }).catch(() => setZip({ f, err: "Zip illisible." }));
  }
  const crumbs = (path: string, go: (p: string) => void, root: string) => (
    <div className="tr-crumbs">
      <button className="ghost" onClick={() => go("")}>{root}</button>
      {path && path.split("/").map((seg, i, a) => <span key={i} className="row" style={{ gap: 5 }}><ChevronRight size={13} /><button className="ghost" onClick={() => go(a.slice(0, i + 1).join("/"))}>{seg}</button></span>)}
    </div>
  );
  useEffect(() => { fetch(api).then(async (r) => { const j = await r.json(); if (r.ok) setD(j); else setErr(j.error ?? "Lien invalide."); }).catch(() => setErr("Lien invalide.")); }, [api]);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(i); }, []);
  const [got, setGot] = useState(false);
  const count = () => { setGot(true); return fetch(api, { method: "POST" }).catch(() => {}); };
  // Tout télécharger : un fichier après l'autre (les navigateurs bloquent les rafales)
  async function all() { count(); for (const f of d!.files) { const a = document.createElement("a"); a.href = f.url; a.download = ""; document.body.appendChild(a); a.click(); a.remove(); await new Promise((ok) => setTimeout(ok, 1200)); } }

  // Dossier ou beaucoup de fichiers : un seul .zip (sauf iPhone / iPad : pas assez de mémoire pour le fabriquer)
  const { zip: job, start: startZip, stop: stopZip, clear: clearZip } = useZip();
  const [ios, setIos] = useState(false);
  useEffect(() => { setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)); }, []);
  const asZip = !!d && !ios && (d.files.length >= ZIP_FROM || (d.files.length > 1 && d.files.some((f) => f.name.includes("/"))));
  function allZip() {
    const date = new Date().toISOString();
    startZip("t", zipSafe(d!.title) || "projet", async () => { count(); return d!.files.map((f) => ({ path: f.name, size: f.size, url: f.url, date })); });
  }

  const ms = d ? new Date(d.expiresAt).getTime() - now : 0;
  const leftTxt = ms > 3600e3 ? `${Math.floor(ms / 3600e3)} h ${Math.floor((ms % 3600e3) / 60e3)} min` : `${Math.max(0, Math.ceil(ms / 60e3))} min`;
  return (
    <div className="content narrow" style={{ paddingTop: 34 }}>
      <Logo sub="transfert." />
      {err && <section className="settings-card"><b><AlertTriangle size={16} /> {err}</b></section>}
      {d && (ms <= 0 ? <section className="settings-card"><b>Ce lien a expiré : les fichiers ont été supprimés.</b></section> : <>
        {d.client && <div className="eyebrow">{d.client}</div>}
        <h1 className="title">{d.title}</h1>
        {d.message && <p style={{ whiteSpace: "pre-wrap" }}>{d.message}</p>}
        <section className="settings-card warn"><b><Timer size={16} /> Lien valable encore {leftTxt}</b><span className="small">Après, les fichiers sont supprimés définitivement : télécharge tout maintenant.</span></section>
        <section className="settings-card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>{d.files.length} fichier{d.files.length > 1 ? "s" : ""} · {size(d.files.reduce((n, f) => n + f.size, 0))}</b>
            {d.files.length > 1 && <button className="primary" disabled={job?.s === "run"} onClick={asZip ? allZip : all}><Download size={15} /> Tout télécharger{asZip ? " (.zip)" : ""}</button>}
          </div>
          {job && <ZipBar z={job} onStop={stopZip} onClose={clearZip} />}
          {zip ? (<>
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <button className="ghost" onClick={() => setZip(null)}><ArrowLeft size={15} /> Retour</button>
              <FileArchive size={15} /><b style={{ flex: 1, wordBreak: "break-all" }}>{base(zip.f.name)}</b>
              <a className="primary" href={zip.f.url} onClick={count} download><Download size={15} /> Télécharger le zip</a>
            </div>
            {!zip.entries && !zip.err && <p className="muted small">Lecture du zip…</p>}
            {zip.err && <p className="muted small">{zip.err}</p>}
            {zip.entries && (() => { const z = listDir(zip.entries, zdir); return (<>
              {crumbs(zdir, setZdir, base(zip.f.name))}
              <p className="muted small">{zip.entries.length} fichier{zip.entries.length > 1 ? "s" : ""} dans le zip · aperçu de la liste, télécharge le zip pour les ouvrir.</p>
              {z.dirs.map(([k, c]) => (
                <button key={k} className="row liv-item static tr-dir" onClick={() => setZdir(zdir ? `${zdir}/${k}` : k)}>
                  <Folder size={15} /><span style={{ flex: 1, textAlign: "left", wordBreak: "break-all" }}>{k}</span><span className="muted small">{c.n} · {size(c.size)}</span><ChevronRight size={15} />
                </button>
              ))}
              {z.files.map((f) => (
                <div key={f.name} className="row liv-item static"><KIcon n={f.name} /><span style={{ flex: 1, wordBreak: "break-all" }}>{base(f.name)}</span><span className="muted small">{size(f.size)}</span></div>
              ))}
            </>); })()}
          </>) : (<>
          {big && (
            <div className="tr-big" id="tr-big">
              {kind(big.name) === "video" && <video key={big.view} src={big.view} controls playsInline preload="metadata" />}
              {kind(big.name) === "audio" && <audio key={big.view} src={big.view} controls preload="metadata" />}
              {kind(big.name) === "pdf" && <iframe key={big.view} src={big.view} title={big.name} />}
              {kind(big.name) === "img" && <img src={big.view} alt={big.name} />}
              <div className="muted small" style={{ wordBreak: "break-all" }}>{base(big.name)}</div>
            </div>
          )}
          {(here.dirs.length > 0 || dir) && crumbs(dir, (p) => { setDir(p); setCur(null); }, "Tous les fichiers")}
          {here.files.some((f) => kind(f.name) === "img") && (
            <div className="tr-grid">
              {here.files.filter((f) => kind(f.name) === "img").map((f) => (
                <button key={f.name} className="tr-thumb" onClick={() => setOpen(f)} title={base(f.name)}><img src={f.view} alt={base(f.name)} loading="lazy" /></button>
              ))}
            </div>
          )}
          {here.dirs.map(([k, c]) => (
            <button key={k} className="row liv-item static tr-dir" onClick={() => { setDir(dir ? `${dir}/${k}` : k); setCur(null); }}>
              <Folder size={15} /><span style={{ flex: 1, textAlign: "left", wordBreak: "break-all" }}>{k}</span><span className="muted small">{c.n} fichier{c.n > 1 ? "s" : ""} · {size(c.size)}</span><ChevronRight size={15} />
            </button>
          ))}
          {here.files.map((f) => (
            <div key={f.name} className="row liv-item static">
              <KIcon n={f.name} /><span style={{ flex: 1, wordBreak: "break-all" }}>{base(f.name)}</span><span className="muted small">{size(f.size)}</span>
              {/\.zip$/i.test(f.name) && <button className="ghost" title="Voir le contenu" onClick={() => openZip(f)}><Eye size={15} /></button>}
              {kind(f.name) && <button className="ghost" title="Voir" onClick={() => { if (kind(f.name) === "img") setOpen(f); else { setCur(f); document.getElementById("tr-big")?.scrollIntoView({ behavior: "smooth" }); } }}><Eye size={15} /></button>}
              <a className="ghost" title="Télécharger" href={f.url} onClick={count} download><Download size={15} /></a>
            </div>
          ))}
          </>)}
        </section>
        {got && job?.s !== "run" && <section className="settings-card end-card"><CheckCircle2 size={34} /><b>Ton téléchargement est lancé</b><span className="muted">Vérifie que tous les fichiers sont bien arrivés avant la fin du lien. Merci pour ta confiance.</span></section>}
        <p className="muted small" style={{ textAlign: "center" }}>Maderino Transfert</p>
      </>)}
      {open && (
        <div className="tr-modal" onClick={() => setOpen(null)}>
          <div className="tr-box" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: "space-between", gap: 8 }}>
              <b style={{ wordBreak: "break-all" }}>{base(open.name)}</b>
              <div className="row" style={{ gap: 5 }}>
                <a className="primary" href={open.url} onClick={count} download><Download size={15} /> Télécharger</a>
                <button className="ghost" onClick={() => setOpen(null)} title="Fermer"><X size={16} /></button>
              </div>
            </div>
            {kind(open.name) === "img" && <img src={open.view} alt={open.name} />}
            {kind(open.name) === "video" && <video src={open.view} controls autoPlay playsInline />}
            {kind(open.name) === "audio" && <audio src={open.view} controls autoPlay />}
            {kind(open.name) === "pdf" && <iframe src={open.view} title={open.name} />}
          </div>
        </div>
      )}
    </div>
  );
}
