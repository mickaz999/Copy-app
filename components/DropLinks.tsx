"use client";
import { useEffect, useState } from "react";
import { ChevronDown, CloudUpload, Copy, Download, ExternalLink, Folder, Link2, Mail, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import FramePicker, { FrameProject } from "@/components/FramePicker";
import { PUBLIC_URL, dropUrl } from "@/lib/site";
import ClientPick from "@/components/ClientPick";
import { copyText } from "@/lib/copy";
import { useZip, ZipState } from "@/lib/useZip";
import type { ZipFile } from "@/lib/zipStream";

type Drop = { storage?: string; space?: string; notes?: { id: string; author: string; text: string; audio: string; createdAt: string }[]; id: string; token: string; title: string; client: string; message: string; folderName: string; active: boolean; createdAt: string; expiresAt: string | null; files: { id: string; fileId?: string; name: string; size: number; author: string; createdAt: string; deletedAt?: string | null }[] };
// Valable 1 semaine après la création, sauf prolongation
const expiry = (d: Drop) => new Date(d.expiresAt ?? Date.parse(d.createdAt) + 7 * 864e5);
const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(".", ",")} Go` : `${Math.max(1, Math.round(n / 1e6))} Mo`);
const errorText = (e: unknown) => { const raw = (e as Error).message; try { return JSON.parse(raw).error ?? raw; } catch { return raw; } };

// Liens de dépôt de rushs vers un dossier Frame.io (créé au besoin)
export default function DropLinks({ projects, r2 = false }: { projects: FrameProject[]; r2?: boolean }) {
  const [list, setList] = useState<Drop[]>([]);
  const [draft, setDraft] = useState<{ storage?: string; title: string; client: string; message: string; accountId: string; folderId: string; folderName: string; newFolder: string; create: boolean } | null>(null);
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState("");
  const { zip, start: startZip, stop: stopZip, clear: clearZip } = useZip();
  const zipping = zip?.s === "run";
  // Un dossier ou beaucoup de fichiers : un seul .zip ; sinon les fichiers directement
  const download = (d: Drop) => (asZip(d) ? startZip(d.id, zipName(d), () => listFiles(d)) : downloadAll(d));
  const load = () => api<Drop[]>("drops").then(setList).catch(() => {});
  useEffect(() => { load(); }, []);
  const direct = (d: Drop) => dropUrl(d);
  const link = (d: Drop) => d.space || direct(d);
  const copy = async (url: string, text: string) => setMsg(await copyText(url) ? { ok: true, text } : { ok: false, text: `Copie impossible, voici le lien : ${url}` });
  // Modifié tout de suite à l'écran, enregistré en arrière-plan
  async function patch(d: Drop, body: Record<string, unknown>, local: Partial<Drop> = {}, ok?: string) {
    if (Object.keys(local).length) setList((l) => l.map((x) => (x.id === d.id ? { ...x, ...local } : x)));
    try { await api(`drops/${d.id}`, "PATCH", body); if (ok) setMsg({ ok: true, text: ok }); }
    catch (e) { setMsg({ ok: false, text: errorText(e) }); }
    load();
  }

  const [notify, setNotify] = useState(true);
  async function tellClient(id: string) {
    try { const r = await api<{ sent: number }>("clients", "POST", { action: "notify", kind: "drop", id }); setMsg({ ok: true, text: r.sent ? `Client prévenu par mail (${r.sent} adresse${r.sent > 1 ? "s" : ""}).` : "Pas de mail connu pour ce client : ajoute-le dans sa fiche pour le prévenir." }); }
    catch (e) { setMsg({ ok: false, text: errorText(e) }); }
  }
  async function create() {
    if (!draft) return;
    setBusy(true);
    try {
      const d = await api<Drop>("drops", "POST", { ...draft, newFolder: draft.create ? draft.newFolder || draft.title : "" });
      const copied = await copyText(link(d));
      setMsg({ ok: true, text: copied ? "Lien de dépôt créé et copié : envoie-le au client." : `Lien de dépôt créé : ${link(d)}` });
      if (notify && draft.client.trim()) await api<{ sent: number }>("clients", "POST", { action: "notify", kind: "drop", id: d.id })
        .then((r) => r.sent && setMsg({ ok: true, text: `Lien de dépôt créé${copied ? " et copié" : ""}, client prévenu par mail (${r.sent} adresse${r.sent > 1 ? "s" : ""}).` }))
        .catch(() => {});
      setDraft(null); load();
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); }
    finally { setBusy(false); }
  }

  return (
    <section>
      <div className="sc-head"><CloudUpload size={18} /> <h3>Liens de dépôt de rushs</h3></div>
      <p className="muted small">{r2
        ? "Le client dépose ses fichiers sur une page à tes couleurs. Tu reçois une notification, une tâche « Dérusher » est créée, et tu les télécharges ici. Gardés 7 jours."
        : "Le client dépose ses fichiers sur une page à tes couleurs ; ils arrivent directement dans un dossier Frame.io. Tu reçois une notification et une tâche « Dérusher » est créée."}</p>
      {msg && <div className={`notice ${msg.ok ? "ok" : "err"}`} onClick={() => setMsg(null)}>{msg.text}</div>}

      {!draft && <div className="row"><button className="primary" onClick={() => setDraft({ storage: r2 ? "r2" : "frame", title: "", client: "", message: "", accountId: "", folderId: "", folderName: "", newFolder: "", create: true })}><Plus size={15} /> Nouveau lien de dépôt</button></div>}
      {draft && (
        <div className="liv-detail">
          <label className="field-line">Projet<input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Rushs mariage Alizé & Thomas" /></label>
          <ClientPick value={draft.client} onChange={(v) => setDraft({ ...draft, client: v })} />
          <label className="field-line">Message (facultatif)<textarea rows={2} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} placeholder="Dépose ici tous les rushs de la journée, merci !" /></label>
          {draft.storage !== "r2" && <>
          <div className="field-line">Destination sur Frame.io
            <div className="row">
              <button onClick={() => setPicking(true)}><Folder size={15} /> {draft.folderId ? draft.folderName : "Choisir un dossier"}</button>
            </div>
          </div>
          {draft.folderId && (
            <>
              <label className="check-line"><input type="checkbox" checked={draft.create} onChange={(e) => setDraft({ ...draft, create: e.target.checked })} /> Créer un nouveau dossier dans « {draft.folderName} »</label>
              {draft.create && <label className="field-line">Nom du nouveau dossier<input value={draft.newFolder} onChange={(e) => setDraft({ ...draft, newFolder: e.target.value })} placeholder={draft.title || "Rushs"} /></label>}
            </>
          )}
          </>}
          <div className="row">
            <button onClick={() => setDraft(null)}>Annuler</button>
            <span style={{ flex: 1 }} />
            <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Prévenir le client par mail</label>
            <button className="primary" disabled={busy || !draft.title.trim() || (draft.storage !== "r2" && !draft.folderId)} onClick={create}>{busy ? "Création…" : "Créer le lien"}</button>
          </div>
        </div>
      )}

      <div className="card-grid">
      {list.filter((d) => expiry(d).getTime() >= Date.now() || (d.storage === "r2" && liveOf(d).length > 0)).map((d) => {
        const live = d.storage === "r2" ? liveOf(d) : d.files;
        const total = live.reduce((n, f) => n + f.size, 0);
        const expired = expiry(d).getTime() < Date.now();
        const isOpen = open === d.id;
        const status = !d.active ? { cls: "off", text: "Fermé" } : expired ? { cls: "off", text: "Expiré" } : live.length ? { cls: "in", text: "Rushs reçus" } : { cls: "wait", text: "En attente" };
        const until = expiry(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
        return (
          <div key={d.id} className={`grid-card drop-card ${isOpen ? "open" : ""}`}>
            <div className="dc-head" onClick={() => setOpen(isOpen ? "" : d.id)}>
              <div className="dc-top">
                <span className={`dc-status ${status.cls}`}>{status.text}</span>
                {d.client && <span className="dc-client">{d.client}</span>}
                <ChevronDown size={18} className={`liv-chev dc-chev ${isOpen ? "on" : ""}`} />
              </div>
              <h4 className="dc-title">{d.title}</h4>
              <div className="dc-meta">
                <span>{live.length ? `${live.length} fichier${live.length > 1 ? "s" : ""} · ${size(total)}` : "Aucun fichier pour l'instant"}</span>
                <span>{expired ? `Expiré le ${until}` : `Jusqu'au ${until}`}</span>
              </div>
              {!isOpen && (
                <div className="dc-foot" onClick={(e) => e.stopPropagation()}>
                  {d.storage === "r2" && live.length > 0
                    ? <button className="primary" disabled={zipping && asZip(d)} onClick={() => download(d)}><Download size={15} /> Télécharger{asZip(d) ? " (.zip)" : ""}</button>
                    : <button onClick={() => copy(link(d), "Lien copié.")}><Copy size={15} /> Copier le lien</button>}
                  {d.storage === "r2" && live.length > 0 && <button className="ghost" title="Copier le lien" onClick={() => copy(link(d), "Lien copié.")}><Copy size={15} /></button>}
                </div>
              )}
            </div>
            {zip?.id === d.id && <ZipBar z={zip} onStop={stopZip} onClose={clearZip} />}
            {isOpen && (
              <div className="dc-body">
                <div className="dc-col">
                  {d.storage === "r2" ? <R2Files d={d} busy={zipping && asZip(d)} onAll={() => download(d)} /> : (
                    <div className="dc-panel">
                      <div className="dc-panel-h"><b className="dc-h">Fichiers reçus</b><span className="muted small"><Folder size={12} /> {d.folderName} (Frame.io)</span></div>
                      {d.files.length ? d.files.slice(0, 8).map((f, i) => <div key={i} className="dc-file"><span>{f.name}</span><span className="muted small">{size(f.size)}</span></div>) : <p className="muted small">Aucun fichier pour l&apos;instant.</p>}
                    </div>
                  )}
                  {(d.notes ?? []).map((n) => (
                    <div key={n.id} className="drop-brief-admin">
                      <b className="dc-h">Brief{n.author ? ` de ${n.author}` : ""}</b>
                      {n.text && <p>{n.text}</p>}
                      {n.audio && <audio controls preload="none" src={`/api/drop/${d.token}/audio?id=${n.id}`} />}
                    </div>
                  ))}
                </div>
                <div className="dc-col dc-side">
                  <div className="dc-panel">
                    <b className="dc-h">Lien de dépôt</b>
                    <button className="primary dc-wide" onClick={() => copy(link(d), d.space ? `Lien de l'espace ${d.client} copié : le dépôt y est, avec tout ce qu'il a en cours.` : "Lien copié.")}><Copy size={15} /> {d.space ? "Copier son espace" : "Copier le lien"}</button>
                    <div className="dc-btns">
                      {d.space && <button onClick={() => copy(direct(d), "Lien direct du dépôt copié.")}><Link2 size={15} /> Direct</button>}
                      <button onClick={() => window.open(link(d), "_blank")}><ExternalLink size={15} /> Voir</button>
                      {d.client && <button onClick={() => tellClient(d.id)}><Mail size={15} /> Prévenir</button>}
                    </div>
                  </div>
                  <div className="dc-panel">
                    <div className="dc-line"><span className={expired ? "neg" : ""}>{expired ? "Expiré le" : "Valable jusqu'au"} {until}</span><button className="dc-link" onClick={() => patch(d, { action: "extend" }, {}, `Lien « ${d.title} » prolongé d'une semaine.`)}>Prolonger</button></div>
                    <label className="dc-line dc-toggle"><span>Dépôt ouvert</span><input type="checkbox" checked={d.active} onChange={(e) => patch(d, { active: e.target.checked }, { active: e.target.checked })} /></label>
                  </div>
                  <button className="ghost neg small dc-del" onClick={async () => { if (!confirm(d.storage === "r2" ? `Supprimer le lien « ${d.title} » ? Les rushs reçus seront effacés (définitif).` : `Supprimer le lien « ${d.title} » ? Les fichiers restent sur Frame.io.`)) return; setList((l) => l.filter((x) => x.id !== d.id)); try { await api(`drops/${d.id}`, "DELETE"); } catch (e) { setMsg({ ok: false, text: errorText(e) }); } load(); }}><Trash2 size={14} /> Supprimer ce lien</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      </div>

      {picking && (
        <FramePicker title="Où arrivent les rushs ?" projects={projects} folderLabel="Choisir ce dossier" allowCreate onClose={() => setPicking(false)}
          onPickFolder={(accountId, f) => { setDraft((d) => d && { ...d, accountId, folderId: f.id, folderName: f.name, create: false }); setPicking(false); }} />
      )}
    </section>
  );
}

// Rushs reçus sur R2 : téléchargement fichier par fichier ou tout d'un coup
const liveOf = (d: Drop) => d.files.filter((f) => !f.deletedAt);
const fileUrl = (d: Drop, f: Drop["files"][number]) => `/api/drops/${d.id}?file=${f.id}`;
// Tous les rushs encore là, un téléchargement toutes les 1,5 s (les navigateurs bloquent les rafales)
async function downloadAll(d: Drop) {
  for (const f of liveOf(d)) {
    const a = document.createElement("a");
    a.href = fileUrl(d, f); a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}

const ZIP_FROM = 6;
// Fichier rangé dans un sous-dossier : sa clé est rushs/<projet>/<sous-dossier>/<fichier>
const asZip = (d: Drop) => { const l = liveOf(d); return l.length >= ZIP_FROM || (l.length > 1 && l.some((f) => (f.fileId ?? "").split("/").length > 3)); };
const zipName = (d: Drop) => `${d.client.trim() ? `${d.client.trim()} - ` : ""}${d.title}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/[. ]+$/, "").slice(0, 120) || "rushs";
async function listFiles(d: Drop) {
  const all: ZipFile[] = [];
  for (let after = ""; ;) {
    const r = await api<{ files: ZipFile[]; next: string }>(`drops/${d.id}?list=1${after ? `&after=${after}` : ""}`);
    all.push(...r.files);
    if (!r.next) return all;
    after = r.next;
  }
}

function ZipBar({ z, onStop, onClose }: { z: ZipState; onStop: () => void; onClose: () => void }) {
  if (z.s !== "run") return <div className={`notice ${z.s === "ok" ? "ok" : "err"}`} role="status" onClick={onClose}>{z.text}</div>;
  const pct = z.size ? Math.min(100, Math.round((z.bytes / z.size) * 100)) : 0;
  return (
    <div className="r2-job">
      <div className="row"><span>{z.total ? `Zip en cours : ${z.files} / ${z.total} fichiers · ${size(z.bytes)} sur ${size(z.size)}` : "Préparation du zip…"}</span><button className="ghost small" onClick={onStop}>Annuler</button></div>
      <div className="r2-bar"><i style={{ width: `${pct}%` }} /></div>
      <span className="muted small">Garde cette page ouverte jusqu&apos;à la fin.</span>
    </div>
  );
}

function R2Files({ d, busy, onAll }: { d: Drop; busy: boolean; onAll: () => void }) {
  const live = liveOf(d);
  const url = (f: Drop["files"][number]) => fileUrl(d, f);
  const total = live.reduce((n, f) => n + f.size, 0);
  return (
    <div className="dc-panel">
      <div className="dc-panel-h">
        <b className="dc-h">Rushs reçus</b>
        {live.length > 0 && <button className="primary" disabled={busy} onClick={onAll}><Download size={15} /> Tout télécharger{asZip(d) ? " (.zip)" : ""} <span className="dc-sub">{size(total)}</span></button>}
      </div>
      {!d.files.length && <p className="muted small">Aucun rush pour l&apos;instant. Tu seras prévenu dès que le client dépose.</p>}
      {d.files.map((f) => (
        <div key={f.id} className={`dc-file ${f.deletedAt ? "gone" : ""}`}>
          <span className="dc-fname">{f.name}</span>
          <span className="dc-fmeta">{size(f.size)}{f.author ? ` · déposé par ${f.author}` : ""}</span>
          {f.deletedAt ? <span className="muted small">supprimé</span> : <a className="dc-dl" href={url(f)} title="Télécharger"><Download size={15} /></a>}
        </div>
      ))}
      {live.length > 1 && !asZip(d) && <p className="muted small">Si le navigateur le demande, autorise les téléchargements multiples.</p>}
    </div>
  );
}
