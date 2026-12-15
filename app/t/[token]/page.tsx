"use client";
import { useEffect, useState } from "react";
import { Download, Timer, AlertTriangle } from "lucide-react";
import Logo from "@/components/Logo";
import { tokenOf } from "@/lib/site";

type F = { name: string; size: number; url: string };
type Data = { title: string; client: string; message: string; expiresAt: string; files: F[] };
const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} Go` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.ceil(n / 1e3)} Ko`);

// Page publique : téléchargement d'un projet, lien valable 48 h
export default function Transfer({ params }: { params: { token: string } }) {
  const api = `/api/transfert/${tokenOf(params.token)}`;
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { fetch(api).then(async (r) => { const j = await r.json(); if (r.ok) setD(j); else setErr(j.error ?? "Lien invalide."); }).catch(() => setErr("Lien invalide.")); }, [api]);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(i); }, []);
  const count = () => fetch(api, { method: "POST" }).catch(() => {});
  // Tout télécharger : un fichier après l'autre (les navigateurs bloquent les rafales)
  async function all() { count(); for (const f of d!.files) { const a = document.createElement("a"); a.href = f.url; a.download = ""; document.body.appendChild(a); a.click(); a.remove(); await new Promise((ok) => setTimeout(ok, 1200)); } }

  const ms = d ? new Date(d.expiresAt).getTime() - now : 0;
  const leftTxt = ms > 3600e3 ? `${Math.floor(ms / 3600e3)} h ${Math.floor((ms % 3600e3) / 60e3)} min` : `${Math.max(0, Math.ceil(ms / 60e3))} min`;
  return (
    <div className="content narrow" style={{ paddingTop: 32 }}>
      <Logo />
      {err && <section className="settings-card"><b><AlertTriangle size={16} /> {err}</b></section>}
      {d && (ms <= 0 ? <section className="settings-card"><b>Ce lien a expiré : les fichiers ont été supprimés.</b></section> : <>
        <div className="eyebrow">{d.client || "transfert"}</div>
        <h1 className="title">{d.title}</h1>
        {d.message && <p style={{ whiteSpace: "pre-wrap" }}>{d.message}</p>}
        <section className="settings-card warn"><b><Timer size={16} /> Lien valable encore {leftTxt}</b><span className="small">Après, les fichiers sont supprimés définitivement : télécharge tout maintenant.</span></section>
        <section className="settings-card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>{d.files.length} fichier{d.files.length > 1 ? "s" : ""} · {size(d.files.reduce((n, f) => n + f.size, 0))}</b>
            {d.files.length > 1 && <button className="primary" onClick={all}><Download size={15} /> Tout télécharger</button>}
          </div>
          {d.files.map((f) => (
            <a key={f.name} className="row liv-item static" href={f.url} onClick={count} download>
              <Download size={15} /><span style={{ flex: 1, wordBreak: "break-all" }}>{f.name}</span><span className="muted small">{size(f.size)}</span>
            </a>
          ))}
        </section>
      </>)}
    </div>
  );
}
