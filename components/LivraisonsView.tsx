"use client";
import { useEffect, useState } from "react";
import { ChevronDown, Mic, Check, ChevronLeft, Clapperboard, Copy, ExternalLink, Folder, Link2, MessageSquare, Plus, Trash2, Film, CheckCircle2, Layers, RefreshCw, Star, ListChecks } from "lucide-react";
import { api } from "@/lib/api";
import FramePicker from "@/components/FramePicker";
import { PUBLIC_URL, deliveryUrl } from "@/lib/site";
import ClientPick from "@/components/ClientPick";
import { copyText } from "@/lib/copy";
import VoiceButton from "@/components/VoiceButton";
import VoicePlayer from "@/components/VoicePlayer";
import R2Uploader from "@/components/R2Uploader";
import R2Usage from "@/components/R2Usage";

type Project = { accountId: string; account: string; workspace: string; id: string; name: string; rootFolderId: string };
type Info = { configured: boolean; connected: boolean; projects: Project[]; error?: string };
type Item = { id: string; name: string; type: string; mediaType: string; createdAt: string; version: number };
const when = (iso: string) => iso ? new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
type File = { fileId: string; name: string };
type Comment = { audio?: string; fileName?: string; id: string; version: number; author: string; text: string; time: number | null; resolved: boolean };
type Delivery = { id: string; token: string; title: string; client: string; message: string; networks: string; mode: string; linked: { id: string; title: string; status: string; done: number; total: number }[]; accountId: string; files: string; download: boolean; approvedV: number; approvedAt: string | null; comments: Comment[]; kind: string; approved: string; dlMode: string; downloadedAt?: string | null; feedback: string; validation: boolean; createdAt: string; expiresAt: string | null; storage?: string; drafts?: string; sentAt?: string | null; purgedAt?: string | null; viewers?: { email: string }[]; space?: string; messages?: { id: string; fromMe: boolean; author: string; text: string; audio: string; createdAt: string }[] };
// Fin de validité du lien : 1 mois après la création, sauf prolongation ; supprimé 7 jours après
const expiry = (d: { createdAt: string; expiresAt: string | null }) => new Date(d.expiresAt ?? Date.parse(d.createdAt) + 30 * 864e5);
// Choix : versions d'une même vidéo ou plusieurs vidéos différentes
function KindPicker({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  return (
    <div className="field-line">Ces fichiers sont…
      <div className="seg liv-mode">
        <button type="button" className={value !== "videos" ? "on" : ""} onClick={() => onChange("versions")}>Des versions (V1, V2…)</button>
        <button type="button" className={value === "videos" ? "on" : ""} onClick={() => onChange("videos")}>Des vidéos / photos différentes</button>
      </div>
    </div>
  );
}

const tc = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const NETS = [["reel", "Instagram"], ["tiktok", "TikTok"], ["short", "Shorts"], ["youtube", "YouTube"]];
// Choix des aperçus réseaux proposés au client (aucun = automatique selon le format)
function NetPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="field-line">Aperçus réseaux
      <div className="net-pick">
        {NETS.map(([k, label]) => <button key={k} type="button" className={value.includes(k) ? "on" : ""} onClick={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])}>{label}</button>)}
      </div>
      <span className="muted small">{value.length ? "Le lien s'ouvre directement sur le premier choisi." : "Aucun choisi : automatique (Instagram, TikTok, Shorts en vertical ; YouTube en horizontal)."}</span>
    </div>
  );
}
// Lien d'avis Google montré aux clients sur les pages de livraison
function ReviewSetting() {
  const [url, setUrl] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { api<{ reviewUrl: string }>("livraisons?settings=1").then((r) => setUrl(r.reviewUrl)).catch(() => {}); }, []);
  if (url === null) return null;
  return (
    <section className="settings-card">
      <div className="sc-head"><Star size={18} /> <h3>Avis Google</h3></div>
      <p className="muted small">Affiché sur tes pages de livraison, et mis en avant dès que le client valide une vidéo. Laisse vide pour le cacher.</p>
      <label className="field-line">Lien « laisser un avis »
        <input value={url} onChange={(e) => { setUrl(e.target.value); setSaved(false); }} onBlur={async () => { await api("livraisons", "POST", { action: "review-url", url }); setSaved(true); }} />
      </label>
      {saved && <span className="ok-pill small">Enregistré</span>}
    </section>
  );
}
const errorText = (e: unknown) => { const raw = (e as Error).message; try { return JSON.parse(raw).error ?? raw; } catch { return raw; } };




// agency = page « Suivis agence » (suivis Frame) ; sinon Livraisons (liens maderino)
export function LivraisonsView({ agency }: { agency: boolean }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [list, setList] = useState<Delivery[]>([]);
  const [draft, setDraft] = useState<{ storage?: string; title: string; client: string; message: string; networks: string[]; mode: string; kind: string; accountId: string; files: File[]; folderId?: string; folderName?: string } | null>(null);
  const [picking, setPicking] = useState<"new" | string | null>(null);
  // Mise à jour d'une vidéo précise : choisie sur Frame, en attente jusqu'à « Valider les mises à jour »
  const [replacing, setReplacing] = useState<{ id: string; index: number } | null>(null);
  const [pending, setPending] = useState<Record<string, Record<number, File>>>({});
  const [busyId, setBusyId] = useState("");
  const [open, setOpen] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Hébergement R2 disponible (variables R2_… renseignées) ; vidéo R2 en cours de mise à jour
  const [r2, setR2] = useState(false);
  const [r2Replace, setR2Replace] = useState<{ id: string; index: number; name: string } | null>(null);

  const load = () => api<Delivery[]>("livraisons").then(setList);
  useEffect(() => {
    api<Info>("frameio/projects").then(setInfo).catch((e) => setInfo({ configured: true, connected: true, projects: [], error: errorText(e) }));
    load().catch((e) => setMsg({ ok: false, text: errorText(e) }));
    api<{ configured: boolean }>("r2").then((x) => setR2(x.configured)).catch(() => {});
  }, []);

  // Client renseigné : on envoie son espace (tout ce qu'il a en cours) ; sinon (agence) le lien direct
  const direct = (d: Delivery) => deliveryUrl(d);
  const link = (d: Delivery) => d.space || direct(d);
  const filesOf = (d: Delivery): File[] => JSON.parse(d.files || "[]");
  const copy = async (url: string, text: string) => setMsg(await copyText(url) ? { ok: true, text } : { ok: false, text: `Copie impossible, voici le lien : ${url}` });
  // Réglage modifié : affiché tout de suite, enregistré en arrière-plan, puis liste resynchronisée
  async function patch(d: Delivery, body: Record<string, unknown>, local: Partial<Delivery> = {}, ok?: string) {
    if (Object.keys(local).length) setList((l) => l.map((x) => (x.id === d.id ? { ...x, ...local } : x)));
    try { await api(`livraisons/${d.id}`, "PATCH", body); if (ok) setMsg({ ok: true, text: ok }); }
    catch (e) { setMsg({ ok: false, text: errorText(e) }); }
    load().catch(() => {});
  }
  const resolve = (d: Delivery, c: Comment, resolved: boolean) =>
    patch(d, { commentId: c.id, resolved }, { comments: d.comments.map((x) => (x.id === c.id ? { ...x, resolved } : x)) });

  const [notify, setNotify] = useState(true);
  async function tellClient(id: string) {
    try { const r = await api<{ sent: number }>("clients", "POST", { action: "notify", kind: "delivery", id }); setMsg({ ok: true, text: r.sent ? `Client prévenu par mail (${r.sent} adresse${r.sent > 1 ? "s" : ""}).` : "Pas de mail connu pour ce client : ajoute-le dans sa fiche pour le prévenir." }); }
    catch (e) { setMsg({ ok: false, text: errorText(e) }); }
  }
  async function create() {
    try {
      const d = await api<{ id: string }>("livraisons", "POST", draft);
      // R2 : livraison créée vide, on l'ouvre pour glisser les fichiers (le client est prévenu à « Envoyer »)
      if (draft?.storage === "r2") { setDraft(null); await load(); setOpen(d.id); setMsg({ ok: true, text: "Livraison créée : glisse tes fichiers, puis Envoyer." }); return; }
      const withMail = notify && draft?.mode !== "frame" && !!draft?.client.trim();
      setDraft(null); load();
      if (withMail) {
        try { const r = await api<{ sent: number }>("clients", "POST", { action: "notify", kind: "delivery", id: d.id }); setMsg({ ok: true, text: r.sent ? `Livraison créée, client prévenu par mail (${r.sent} adresse${r.sent > 1 ? "s" : ""}). Elle apparaît sur son espace.` : "Livraison créée : elle apparaît sur l'espace du client." }); }
        catch { setMsg({ ok: true, text: "Livraison créée : elle apparaît sur l'espace du client." }); }
      } else setMsg({ ok: true, text: "Livraison créée : copie le lien et envoie-le au client." });
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); }
  }

  async function applyUpdates(d: Delivery) {
    const ups = pending[d.id] ?? {};
    setBusyId(d.id);
    try {
      for (const [i, f] of Object.entries(ups)) await api(`livraisons/${d.id}`, "PATCH", { action: "file", op: "replace", index: Number(i), fileId: f.fileId, name: f.name });
      setPending((p) => { const n = { ...p }; delete n[d.id]; return n; });
      const count = Object.keys(ups).length;
      let mail = "";
      if (d.client) { try { const r = await api<{ sent: number }>("clients", "POST", { action: "notify", kind: "delivery", id: d.id }); mail = r.sent ? " Client prévenu par mail." : " Pas de mail connu pour ce client."; } catch { mail = " Mail au client non envoyé."; } }
      setMsg({ ok: true, text: `${count} vidéo${count > 1 ? "s" : ""} mise${count > 1 ? "s" : ""} à jour, même lien.${mail}` });
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); }
    setBusyId(""); load().catch(() => {});
  }
  async function fileOp(d: Delivery, index: number, body: Record<string, unknown>, ok: string) {
    try { await api(`livraisons/${d.id}`, "PATCH", { action: "file", index, ...body }); setMsg({ ok: true, text: ok }); }
    catch (e) { setMsg({ ok: false, text: errorText(e) }); }
    load().catch(() => {});
  }

  async function pick(accountId: string, f: File[]) {
    if (replacing) {
      const d = list.find((x) => x.id === replacing.id)!;
      if (d.accountId !== accountId) { setMsg({ ok: false, text: "Choisis une vidéo du même compte Frame.io." }); return; }
      if (f[0]) setPending((p) => ({ ...p, [d.id]: { ...(p[d.id] ?? {}), [replacing.index]: f[0] } }));
      setReplacing(null);
      return;
    }
    // Photos ou plusieurs fichiers d'un coup : par défaut, des fichiers différents (pas des versions)
    if (picking === "new") setDraft((d) => d && { ...d, accountId, files: [...d.files, ...f], kind: d.files.length + f.length > 1 && (f.length > 1 || /\.(jpe?g|png|heic|webp|tiff?)$/i.test(f[0]?.name ?? "")) ? "videos" : d.kind });
    else {
      const d = list.find((x) => x.id === picking)!;
      if (d.accountId !== accountId) { setMsg({ ok: false, text: "Choisis une vidéo du même compte Frame.io." }); return; }
      // Fichiers déjà dans la livraison ignorés : « Tout le dossier » ajoute seulement ce qui manque
      const have = new Set(filesOf(d).map((x) => x.fileId));
      f = f.filter((x) => !have.has(x.fileId));
      if (!f.length) { setMsg({ ok: true, text: "Tous ces fichiers sont déjà dans la livraison." }); setPicking(null); return; }
      try { await api(`livraisons/${d.id}`, "PATCH", { files: [...filesOf(d), ...f] }); }
      catch (e) { setMsg({ ok: false, text: errorText(e) }); setPicking(null); return; }
      setMsg({ ok: true, text: d.kind === "videos" ? `${f.length} fichier${f.length > 1 ? "s" : ""} ajouté${f.length > 1 ? "s" : ""} à « ${d.title} ». Même lien pour le client.` : `V${filesOf(d).length + f.length} ajoutée à « ${d.title} ». Le client la voit avec le même lien.` }); load();
    }
    setPicking(null);
  }

  return (
    <div className="content">
      <div className="eyebrow">{agency ? "agences" : "livraisons"}</div>
      <h1 className="title">tes <span className="accent">{agency ? "suivis agence." : "livraisons."}</span></h1>
      {agency && <p className="muted">Les commentaires laissés sur Frame.io par l&apos;agence arrivent en tâches « Modifs » dans le Planning.</p>}
      {msg && <div className={`notice ${msg.ok ? "ok" : "err"}`} onClick={() => setMsg(null)}>{msg.text}</div>}

      {info && !info.configured && <section className="settings-card warn"><p>Il manque <b>FRAMEIO_CLIENT_ID</b> et <b>FRAMEIO_CLIENT_SECRET</b> dans les variables Vercel.</p></section>}
      {info?.configured && !info.connected && (
        <section className="settings-card">
          <div className="sc-head"><Clapperboard size={18} /> <h3>Frame.io</h3></div>
          <p className="muted">Connecte ton compte Frame.io (connexion Adobe) pour livrer tes vidéos depuis l&apos;app.</p>
          <div className="row"><a href="/api/connect/frameio"><button className="primary"><Link2 size={16} /> Connecter Frame.io</button></a></div>
        </section>
      )}
      {info?.error && <section className="settings-card warn"><p>{info.error}</p><a href="/api/connect/frameio"><button><Link2 size={16} /> Reconnecter Frame.io</button></a></section>}

      {(info?.connected || (r2 && !agency)) && !draft && <div className="row" style={{ marginBottom: 16 }}>
        <button className="primary" onClick={() => setDraft({ storage: r2 && !agency ? "r2" : "frame", title: "", client: "", message: "", networks: [], mode: agency ? "frame" : "page", kind: "versions", accountId: "", files: [] })}><Plus size={16} /> {agency ? "Nouveau suivi agence" : "Nouvelle livraison"}</button></div>}

      {draft && (
        <section className="settings-card">
          <h3>{agency ? "Nouveau suivi agence" : "Nouvelle livraison"}</h3>
          <p className="muted small">{draft.mode === "page"
            ? "Le client reçoit ta page à tes couleurs. Ses retours créent une tâche « Modifs » dans le Planning."
            : "Tu continues à partager le lien Frame.io de l'agence. L'app lit les commentaires laissés sur Frame (toutes les 5 min) et les ajoute à une tâche « Modifs » dans le Planning."}</p>
          <label className="field-line">Titre du projet<input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Clip « Été 2026 »" /></label>
          {draft.mode !== "frame" && <ClientPick value={draft.client} onChange={(v) => setDraft({ ...draft, client: v })} />}
          {draft.mode === "page" && <>
            <label className="field-line">Message au client (facultatif)<textarea rows={2} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} placeholder="Salut ! Voici la V1 du clip, dis-moi ce que tu en penses." /></label>
            <NetPicker value={draft.networks} onChange={(networks) => setDraft({ ...draft, networks })} />
          </>}
          {draft.storage === "r2"
            ? <p className="muted small">Tu ajoutes les fichiers juste après (glisser-déposer). {info?.connected && <button className="ghost small" onClick={() => setDraft({ ...draft, storage: "frame" })}>Livrer depuis Frame.io plutôt</button>}</p>
            : <>
          {r2 && !agency && <p className="muted small"><button className="ghost small" onClick={() => setDraft({ ...draft, storage: "r2", files: [], folderId: undefined })}>Envoyer depuis l&apos;app plutôt (R2)</button></p>}
          <div className="field-line">Vidéo(s)</div>
          {draft.folderId && <div className="liv-item static"><Folder size={15} /> Dossier « {draft.folderName} » (sous-dossiers compris, à jour en direct)</div>}
          {draft.files.map((f, i) => <div key={i} className="liv-item static"><Film size={15} /> {draft.kind === "videos" ? f.name : `V${i + 1} · ${f.name}`}</div>)}
          </>}
          {(draft.files.length > 1 || draft.storage === "r2") && <KindPicker value={draft.kind} onChange={(kind) => setDraft({ ...draft, kind })} />}
          <div className="row">
            {!draft.folderId && draft.storage !== "r2" && <button onClick={() => setPicking("new")}><Plus size={15} /> {draft.files.length ? "Ajouter une version" : "Choisir sur Frame.io"}</button>}
            <span style={{ flex: 1 }} />
            <button onClick={() => setDraft(null)}>Annuler</button>
            {draft.mode !== "frame" && draft.storage !== "r2" && <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Prévenir le client par mail</label>}
            <button className="primary" disabled={!draft.title.trim() || (draft.storage !== "r2" && !draft.files.length && !draft.folderId)} onClick={create}>{draft.mode === "frame" ? "Suivre" : draft.storage === "r2" ? "Créer et ajouter les fichiers" : "Créer le lien"}</button>
          </div>
        </section>
      )}

      <div className="card-grid">
      {list.filter((d) => (agency ? d.mode === "frame" : d.mode !== "frame") && (d.mode === "frame" || expiry(d).getTime() >= Date.now())).map((d) => {
        const files = filesOf(d);
        const todo = d.comments.filter((c) => !c.resolved).length;
        return (
          <section key={d.id} className={`grid-card drop-card liv-card ${open === d.id ? "open" : ""}`}>
            {(() => {
              const drafts = d.storage === "r2" ? JSON.parse(d.drafts || "[]").length : 0;
              const approved: number[] = JSON.parse(d.approved || "[]");
              const expired = d.mode !== "frame" && expiry(d).getTime() < Date.now();
              // Une seule pastille : ce qui compte le plus pour moi en ce moment
              const status = expired ? { cls: "off", text: "Expiré" }
                : drafts ? { cls: "wait", text: `${drafts} à envoyer` }
                : todo ? { cls: "in", text: `${todo} retour${todo > 1 ? "s" : ""} à traiter` }
                : d.downloadedAt ? { cls: "ok", text: "Téléchargée" }
                : d.kind === "videos" && approved.length ? { cls: "ok", text: `${approved.length}/${files.length} validées` }
                : d.approvedV ? { cls: "ok", text: `V${d.approvedV} validée` }
                : d.storage === "r2" && !files.length ? { cls: "wait", text: "Brouillon" }
                : d.mode === "frame" ? { cls: "wait", text: "Suivi Frame" }
                : { cls: "wait", text: "Envoyée" };
              const what = d.storage === "r2" && !files.length ? "Rien d'envoyé pour l'instant" : d.kind === "folder" ? "Dossier Frame.io" : d.kind === "videos" ? `${files.length} fichier${files.length > 1 ? "s" : ""}` : `Version ${files.length}`;
              return (
                <div className="dc-head" onClick={() => setOpen(open === d.id ? "" : d.id)}>
                  <div className="dc-top">
                    <span className={`dc-status ${status.cls}`}>{status.text}</span>
                    {d.client && <span className="dc-client">{d.client}</span>}
                    <ChevronDown size={18} className={`liv-chev dc-chev ${open === d.id ? "on" : ""}`} />
                  </div>
                  <h4 className="dc-title">{d.title}</h4>
                  <div className="dc-meta">
                    <span>{what}</span>
                    <span>{d.comments.length} retour{d.comments.length > 1 ? "s" : ""}</span>
                    {d.mode !== "frame" && <span>{expired ? "Expiré le" : "Jusqu'au"} {expiry(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>}
                  </div>
                  {!!d.viewers?.length && <div className="dc-meta">Vu par {d.viewers.map((x) => x.email).join(", ")}</div>}
                  {open !== d.id && d.mode !== "frame" && (
                    <div className="dc-foot" onClick={(e) => e.stopPropagation()}>
                      {drafts
                        ? <button className="primary" onClick={() => setOpen(d.id)}>Ouvrir pour envoyer</button>
                        : <button onClick={() => copy(link(d), d.space ? `Lien de l'espace ${d.client} copié.` : "Lien copié.")}><Copy size={15} /> Copier le lien</button>}
                      <button className="ghost" title="Voir la page client" onClick={() => window.open(direct(d), "_blank")}><ExternalLink size={15} /></button>
                    </div>
                  )}
                </div>
              );
            })()}
            {open === d.id && <div className="liv-open">
            {d.linked.map((t) => (
              <a key={t.id} className="liv-task" href="/planning">
                <span className="liv-task-t"><ListChecks size={15} /> {t.title}</span>
                <span className="muted small">{t.status === "done" ? "terminée ✓" : t.total ? `${t.done}/${t.total} retours corrigés` : "à faire"}</span>
              </a>
            ))}
            <div className="row liv-actions">
              {d.mode === "frame"
                ? <>
                    <span className="ok-pill">Suivi Frame</span>
                    <button onClick={async () => { try { const r = await api<{ added: number }>(`livraisons/${d.id}`, "PATCH", { action: "sync" }); setMsg({ ok: true, text: r.added ? `${r.added} nouveau(x) retour(s) Frame ajouté(s) au Planning.` : "Aucun nouveau commentaire sur Frame." }); load(); } catch (e) { setMsg({ ok: false, text: errorText(e) }); } }}><RefreshCw size={15} /> Vérifier Frame</button>
                  </>
                : <>
                    <button className="primary" onClick={() => copy(link(d), d.space ? `Lien de l'espace ${d.client} copié : la livraison y est, avec tout ce qu'il a en cours.` : "Lien copié.")}><Copy size={15} /> {d.space ? "Copier son espace" : "Copier le lien"}</button>
                    {d.space && <button onClick={() => copy(direct(d), "Lien direct de la livraison copié.")}><Link2 size={15} /> Lien direct</button>}
                    <button onClick={() => window.open(direct(d), "_blank")}><ExternalLink size={15} /> Voir</button>
                    {d.client && <button onClick={() => tellClient(d.id)}>Prévenir le client</button>}
                  </>}
              {d.kind !== "folder" && d.storage !== "r2" && <button onClick={() => setPicking(d.id)}><Plus size={15} /> Nouvelle version</button>}
              {d.mode !== "frame" && (
                <span className="liv-exp">
                  <span className={`small ${expiry(d).getTime() < Date.now() ? "neg" : "muted"}`}>
                    {expiry(d).getTime() < Date.now()
                      ? `Expiré, supprimé le ${new Date(expiry(d).getTime() + 7 * 864e5).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`
                      : `Valable jusqu'au ${expiry(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`}
                  </span>
                  <button onClick={() => patch(d, { action: "extend" }, {}, `Lien « ${d.title} » prolongé d'un mois.`)}>Prolonger d&apos;un mois</button>
                </span>
              )}
              {d.mode !== "frame" && (
                <label className="field-line liv-dl">Validation
                  <select value={d.validation === false ? "no" : "yes"} onChange={(e) => patch(d, { validation: e.target.value === "yes" }, { validation: e.target.value === "yes" })}>
                    <option value="yes">Requise</option>
                    <option value="no">Pas nécessaire</option>
                  </select>
                </label>
              )}
              {d.mode !== "frame" && (
                <label className="field-line liv-dl">Retours
                  <select value={d.feedback} onChange={(e) => patch(d, { feedback: e.target.value }, { feedback: e.target.value })}>
                    <option value="ask">Sur demande</option>
                    <option value="open">Toujours visibles</option>
                    <option value="off">Désactivés</option>
                  </select>
                </label>
              )}
              {d.mode !== "frame" && (
                <label className="field-line liv-dl">Téléchargement
                  <select value={!d.download ? "never" : d.dlMode} onChange={(e) => patch(d, { dlMode: e.target.value }, { dlMode: e.target.value, download: e.target.value !== "never" })}>
                    <option value="always">Toujours</option>
                    <option value="approved">Après validation</option>
                    <option value="never">Jamais</option>
                  </select>
                </label>
              )}
            </div>
            {d.mode !== "frame" && (
              <ClientPick value={d.client} onChange={(v) => patch(d, { client: v }, { client: v }, v ? `Client « ${v} » ajouté : la livraison apparaît sur son espace.` : "Client retiré.")} />
            )}
            {d.storage === "r2" && (d.purgedAt
              ? <p className="muted small">Fichiers supprimés (30 jours après l&apos;envoi). Crée une nouvelle livraison pour renvoyer.</p>
              : <R2Uploader d={d} replace={r2Replace?.id === d.id ? r2Replace : null} onMsg={setMsg} onDone={() => { load().catch(() => {}); }} />)}
            {r2Replace?.id === d.id && <div className="row"><button className="ghost small" onClick={() => setR2Replace(null)}>Ne plus remplacer « {r2Replace.name} » (ajouter des fichiers)</button></div>}
            {d.mode !== "frame" && <VoiceNote d={d} reload={load} onMsg={setMsg} />}
            </div>}
            {open === d.id && (
              <div className="liv-detail">
                <label className="field-line">Titre<input defaultValue={d.title} onBlur={(e) => { if (e.target.value !== d.title) patch(d, { title: e.target.value }, { title: e.target.value }); }} /></label>
                {files.length > 1 && <KindPicker value={d.kind} onChange={(kind) => patch(d, { kind }, { kind })} />}
                {d.mode !== "frame" && <NetPicker value={JSON.parse(d.networks || "[]")} onChange={(networks) => patch(d, { networks }, { networks: JSON.stringify(networks) })} />}
                <label className="field-line">Message au client<textarea rows={2} defaultValue={d.message} onBlur={(e) => { if (e.target.value !== d.message) patch(d, { message: e.target.value }, { message: e.target.value }); }} /></label>
                {d.kind === "folder" && (
                  <div className="liv-vblock">
                    <b>Retours sur le dossier</b>
                    {d.comments.length === 0 && <p className="muted small">Aucun retour.</p>}
                    {d.comments.map((c) => (
                      <label key={c.id} className={`liv-admin-c ${c.resolved ? "done" : ""}`}>
                        <input type="checkbox" checked={c.resolved} onChange={(e) => resolve(d, c, e.target.checked)} />
                        <span>{c.fileName && <b>{c.fileName} · </b>}{c.time !== null && <b className="liv-tc">{tc(c.time)}</b>} <b>{c.author}</b> : {c.audio ? <audio controls preload="none" src={`/api/livraison/${d.token}/audio?id=${c.id}`} /> : c.text}</span>
                      </label>
                    ))}
                  </div>
                )}
                {d.kind !== "folder" && files.length > 0 && (
                  <div className="liv-vblock">
                    <b>Détail des vidéos</b>
                    <p className="muted small">{d.storage === "r2" ? "Mets à jour une vidéo : glisse la nouvelle version au-dessus, puis Envoyer. Le lien ne change pas." : "Mets à jour une vidéo depuis Frame.io : le lien ne change pas. Valide quand tout est prêt, le client est prévenu."}</p>
                    {files.map((f, i) => {
                      const nf = pending[d.id]?.[i];
                      return (
                        <div key={`${i}-${f.fileId}`} className="row liv-item static">
                          <Film size={15} />
                          <span className="muted small">{d.kind === "videos" ? `#${i + 1}` : `V${i + 1}`}</span>
                          <input defaultValue={f.name} style={{ flex: 1 }} onBlur={(e) => { if (e.target.value !== f.name) fileOp(d, i, { op: "rename", name: e.target.value }, "Nom enregistré."); }} />
                          {nf && <span className="ok-pill small">→ {nf.name}</span>}
                          {nf
                            ? <button className="ghost" onClick={() => setPending((p) => { const m = { ...(p[d.id] ?? {}) }; delete m[i]; return { ...p, [d.id]: m }; })}>Annuler</button>
                            : <button onClick={() => d.storage === "r2" ? setR2Replace({ id: d.id, index: i, name: f.name }) : setReplacing({ id: d.id, index: i })}><RefreshCw size={14} /> Mettre à jour</button>}
                          {files.length > 1 && <button className="ghost neg" title="Retirer" onClick={() => { if (confirm(`Retirer « ${f.name} » de la livraison ? Ses retours seront supprimés.`)) fileOp(d, i, { op: "remove" }, "Vidéo retirée, même lien."); }}><Trash2 size={14} /></button>}
                        </div>
                      );
                    })}
                    {Object.keys(pending[d.id] ?? {}).length > 0 && (
                      <div className="row">
                        <button className="primary" disabled={busyId === d.id} onClick={() => applyUpdates(d)}><Check size={15} /> {busyId === d.id ? "Mise à jour…" : `Valider les mises à jour (${Object.keys(pending[d.id]).length})${d.client ? " et prévenir le client" : ""}`}</button>
                      </div>
                    )}
                  </div>
                )}
                {files.map((f, i) => {
                  const cs = d.comments.filter((c) => c.version === i + 1);
                  return (
                    <div key={i} className="liv-vblock">
                      <b>{d.kind === "videos" ? f.name : `V${i + 1} · ${f.name}`}</b>
                      {cs.length === 0 && <p className="muted small">Aucun retour.</p>}
                      {cs.map((c) => (
                        <label key={c.id} className={`liv-admin-c ${c.resolved ? "done" : ""}`}>
                          <input type="checkbox" checked={c.resolved} onChange={(e) => resolve(d, c, e.target.checked)} />
                          <span>{c.time !== null && <b className="liv-tc">{tc(c.time)}</b>} <b>{c.author}</b> : {c.audio ? <audio controls preload="none" src={`/api/livraison/${d.token}/audio?id=${c.id}`} /> : c.text}</span>
                        </label>
                      ))}
                    </div>
                  );
                })}
                <button className="ghost neg" onClick={async () => { if (!confirm(d.storage === "r2" ? `Supprimer la livraison « ${d.title} » ? Le lien ne marchera plus et ses fichiers seront effacés (définitif).` : `Supprimer la livraison « ${d.title} » ? Le lien ne marchera plus (les vidéos restent sur Frame.io).`)) return; setList((l) => l.filter((x) => x.id !== d.id)); try { await api(`livraisons/${d.id}`, "DELETE"); } catch (e) { setMsg({ ok: false, text: errorText(e) }); } load().catch(() => {}); }}><Trash2 size={15} /> Supprimer la livraison</button>
              </div>
            )}
          </section>
        );
      })}
      </div>
      {(info?.connected || r2) && !list.some((d) => (agency ? d.mode === "frame" : d.mode !== "frame")) && !draft && <p className="muted">{agency ? "Aucun suivi agence pour l'instant." : "Aucune livraison pour l'instant."}</p>}

      {!agency && r2 && <R2Usage />}
      {!agency && <ReviewSetting />}

      {replacing && info && <FramePicker title="Nouvelle version de cette vidéo" projects={info.projects} onPick={pick} onClose={() => setReplacing(null)} />}
      {picking && info && <FramePicker projects={info.projects} onPick={pick} onClose={() => setPicking(null)}
        onPickFolder={picking === "new" ? (accountId, f) => { setDraft((d) => d && { ...d, accountId, files: [], folderId: f.id, folderName: f.name, kind: "folder", mode: "page", title: d.title || f.name }); setPicking(null); } : undefined} />}
    </div>
  );
}

// Note vocale pour le client (affichée sur sa page de livraison) et ses réponses
function VoiceNote({ d, reload, onMsg }: { d: Delivery; reload: () => void; onMsg: (m: { ok: boolean; text: string }) => void }) {
  const [voice, setVoice] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const msgs = d.messages ?? [];
  const [on, setOn] = useState(false);
  async function send() {
    setBusy(true);
    try { await api(`livraisons/${d.id}/messages`, "POST", { audio: voice || undefined, text }); setVoice(""); setText(""); onMsg({ ok: true, text: "Message envoyé : le client le voit sur sa page, avec un endroit pour te répondre." }); reload(); }
    catch (e) { onMsg({ ok: false, text: errorText(e) }); }
    finally { setBusy(false); }
  }
  // Désactivé par défaut : j'active la note vocale sur la livraison quand j'en ai besoin
  if (!on && !msgs.length) return <div className="row"><button onClick={() => setOn(true)}><Mic size={15} /> Ajouter une note vocale</button></div>;
  return (
    <div className="liv-thread admin">
      {!msgs.length && <div className="row"><b className="small">Note vocale pour le client</b><button className="ghost" onClick={() => { setOn(false); setVoice(""); setText(""); }}>Annuler</button></div>}
      {msgs.map((m) => (
        <div key={m.id} className={`liv-bubble ${m.fromMe ? "me" : "you"}`}>
          <span className="liv-bubble-who">{m.fromMe ? "Toi" : m.author || d.client || "Client"} · {new Date(m.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
            {m.fromMe && <button className="ghost" title="Supprimer" onClick={async () => { await api(`livraisons/${d.id}/messages`, "POST", { delete: m.id }); reload(); }}><Trash2 size={13} /></button>}
          </span>
          {m.audio && <VoicePlayer src={`/api/livraison/${d.token}/msg?id=${m.id}`} />}
          {m.text && <p>{m.text}</p>}
        </div>
      ))}
      <div className="row">
        {voice
          ? <div className="liv-voice-ready"><audio controls src={voice} /><button type="button" className="ghost" onClick={() => setVoice("")}>Supprimer</button></div>
          : <><VoiceButton onDone={setVoice} /><input placeholder={msgs.length ? "Répondre au client…" : "Note vocale ou message pour le client"} value={text} onChange={(e) => setText(e.target.value)} style={{ flex: 1 }} /></>}
        <button className="primary" disabled={busy || (!voice && !text.trim())} onClick={send}>{busy ? "Envoi…" : "Envoyer"}</button>
      </div>
    </div>
  );
}

