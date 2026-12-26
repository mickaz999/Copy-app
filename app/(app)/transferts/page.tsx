"use client";
import Logo from "@/components/Logo";
import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, FolderUp, FileArchive, Send, Trash2, Timer } from "lucide-react";
import { api } from "@/lib/api";
import { newUploadState, sendParts } from "@/lib/upload";
import ClientList from "@/components/ClientList";

type T = { id: string; title: string; client: string; url: string; files: { name: string; size: number }[]; expiresAt: string | null; purgedAt: string | null; expired: boolean; downloads: number; createdAt: string; r2: boolean };
type Item = { file: File; path: string };
const size = (n = 0) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} Go` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.ceil(n / 1e3)} Ko`);
const errorText = (e: unknown) => { const raw = (e as Error).message; try { return JSON.parse(raw).error ?? raw; } catch { return raw; } };
const left = (d: string) => { const ms = new Date(d).getTime() - Date.now(); if (ms <= 0) return "expiré"; const h = Math.floor(ms / 3600e3); return h >= 1 ? `${h} h ${Math.floor((ms % 3600e3) / 60e3)} min restantes` : `${Math.ceil(ms / 60e3)} min restantes`; };

// Dossier glissé : on parcourt ses sous-dossiers pour garder l'arborescence
async function readEntry(entry: any, prefix = ""): Promise<Item[]> {
  if (entry.isFile) return [{ file: await new Promise<File>((ok, ko) => entry.file(ok, ko)), path: prefix + entry.name }];
  const reader = entry.createReader();
  const all: any[] = [];
  for (;;) { const batch: any[] = await new Promise((ok, ko) => reader.readEntries(ok, ko)); if (!batch.length) break; all.push(...batch); }
  return (await Promise.all(all.map((e) => readEntry(e, `${prefix}${entry.name}/`)))).flat();
}

export default function Transferts() {
  const [list, setList] = useState<T[]>([]);
  const [title, setTitle] = useState("");
  const [client, setClient] = useState("");
  const [message, setMessage] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const load = () => api<T[]>("transferts").then(setList).catch(() => {});
  useEffect(() => { const c = new URLSearchParams(window.location.search).get("client"); if (c) setClient(c); }, []);
  useEffect(() => { load(); const i = setInterval(load, 60_000); return () => clearInterval(i); }, []);
  const total = items.reduce((n, i) => n + i.file.size, 0);

  function pick(files: FileList | null) {
    if (!files) return;
    const add = Array.from(files).filter((f) => f.size > 0).map((f) => ({ file: f, path: (f as any).webkitRelativePath || f.name }));
    setItems((l) => [...l, ...add]);
    if (!title && add[0]) setTitle(add[0].path.split("/")[0].replace(/\.zip$/i, ""));
  }
  async function drop(e: React.DragEvent) {
    e.preventDefault(); setOver(false);
    const entries = Array.from(e.dataTransfer.items).map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    const add = (await Promise.all(entries.map((en) => readEntry(en)))).flat().filter((i) => i.file.size > 0 && !/(^|\/)(\.DS_Store|Thumbs\.db)$/.test(i.path));
    setItems((l) => [...l, ...add]);
    if (!title && add[0]) setTitle(add[0].path.split("/")[0].replace(/\.zip$/i, ""));
  }

  async function send(notify: boolean) {
    if (!items.length) return;
    setBusy(true); setMsg(null); setPct(0);
    try {
      const t = await api<T>("transferts", "POST", { title, client, message });
      let done = 0;
      for (const it of items) {
        const type = it.file.type || "application/octet-stream";
        const s = await api<{ key: string; uploadId: string; urls: { url: string; size: number }[] }>(`transferts/${t.id}`, "POST", { action: "start", name: it.path, type, size: it.file.size });
        try {
          const etags = await sendParts(it.file, newUploadState(s.urls, type), (sent) => setPct((done + sent) / total));
          await api(`transferts/${t.id}`, "POST", { action: "complete", key: s.key, uploadId: s.uploadId, etags, size: it.file.size });
        } catch (e) { await api(`transferts/${t.id}`, "POST", { action: "abort", key: s.key, uploadId: s.uploadId }).catch(() => {}); throw e; }
        done += it.file.size;
      }
      const r = await api<{ mailed: number }>(`transferts/${t.id}`, "POST", { action: "publish", notify });
      navigator.clipboard?.writeText(t.url).catch(() => {});
      setMsg({ ok: true, text: `Transfert en ligne pour 48 h, lien copié.${notify ? (r.mailed ? ` Mail envoyé (${r.mailed}).` : " Pas de mail connu pour ce client.") : ""}` });
      setItems([]); setTitle(""); setMessage("");
    } catch (e) { setMsg({ ok: false, text: `Envoi interrompu : ${errorText(e)}. Le brouillon sera supprimé automatiquement.` }); }
    setBusy(false); load();
  }

  return (
    <div className="content narrow">
      <ClientList />
      <div style={{ margin: "8px 0 13px" }}><Logo sub="transfert." /></div>
      <h1 className="title">envoie tes <span className="accent">projets.</span></h1>
      <p className="muted">Glisse un dossier ou un zip : le client reçoit un lien de téléchargement <b>valable 48 h</b>. À la fin, les fichiers sont supprimés du stockage automatiquement (au plus 5 min après).</p>

      <section className="settings-card">
        <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
          <input style={{ flex: 2 }} placeholder="Nom du projet" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input style={{ flex: 1 }} list="clients" placeholder="Client (fiche)" value={client} onChange={(e) => setClient(e.target.value)} />
        </div>
        <textarea placeholder="Petit mot au client (facultatif)" value={message} onChange={(e) => setMessage(e.target.value)} />
        <div className={`r2-drop ${over ? "on" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
          <FolderUp size={22} />
          <b>Glisse ton dossier projet ou ton zip ici</b>
          <div className="row" style={{ gap: 5 }}>
            <button type="button" className="ghost" onClick={() => dirInput.current?.click()}><FolderUp size={15} /> Choisir un dossier</button>
            <button type="button" className="ghost" onClick={() => fileInput.current?.click()}><FileArchive size={15} /> Choisir des fichiers / zip</button>
          </div>
          <input ref={dirInput} type="file" hidden multiple {...({ webkitdirectory: "", directory: "" } as any)} onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
          <input ref={fileInput} type="file" hidden multiple onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
        </div>
        {items.length > 0 && (
          <div className="muted small">
            <b>{items.length} fichier{items.length > 1 ? "s" : ""} · {size(total)}</b>
            {items.slice(0, 8).map((i) => <div key={i.path}>· {i.path} — {size(i.file.size)}</div>)}
            {items.length > 8 && <div>… et {items.length - 8} autres</div>}
            {!busy && <button className="ghost small" onClick={() => setItems([])}>Vider</button>}
          </div>
        )}
        {busy && <div className="r2-job"><div className="row"><span>Envoi en cours (garde cette page ouverte)</span><span className="muted small">{Math.round(pct * 100)} %</span></div><div className="r2-bar"><i style={{ width: `${Math.round(pct * 100)}%` }} /></div></div>}
        <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
          <button className="primary" disabled={!items.length || busy} onClick={() => send(!!client.trim())}><Send size={15} /> {busy ? "Envoi…" : client.trim() ? "Envoyer et prévenir le client" : "Envoyer et copier le lien"}</button>
          {client.trim() && <button disabled={!items.length || busy} onClick={() => send(false)}>Envoyer sans mail</button>}
        </div>
        {msg && <div className={msg.ok ? "ok small" : "neg small"}>{msg.text}</div>}
      </section>

      {list.map((t) => (
        <section key={t.id} className="settings-card">
          <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <div>
              <b>{t.title}</b>{t.client && <span className="muted"> · {t.client}</span>}
              <div className="muted small">
                {t.files.length} fichier{t.files.length > 1 ? "s" : ""} · {size(t.files.reduce((n, f) => n + f.size, 0))} · {t.downloads} téléchargement{t.downloads > 1 ? "s" : ""} ·{" "}
                {t.purgedAt ? "expiré, fichiers supprimés" : t.expiresAt ? <><Timer size={12} /> {left(t.expiresAt)}</> : "brouillon (envoi non terminé)"}
              </div>
            </div>
            <div className="row" style={{ gap: 5 }}>
              {t.expiresAt && !t.expired && <>
                <button className="ghost" title="Copier le lien" onClick={() => navigator.clipboard?.writeText(t.url)}><Copy size={15} /></button>
                <button className="ghost" title="Ouvrir" onClick={() => window.open(t.url, "_blank")}><ExternalLink size={15} /></button>
              </>}
              <button className="ghost neg" title="Supprimer maintenant" onClick={async () => { if (confirm(`Supprimer « ${t.title} » et ses fichiers maintenant ? Le lien ne marchera plus.`)) { await api(`transferts/${t.id}`, "DELETE"); load(); } }}><Trash2 size={15} /></button>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
