"use client";
import { useRef, useState } from "react";
import { CloudUpload, Film, Image as ImageIcon, Send, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { makePhotoThumb, makeVideoThumb, ratioOf } from "@/lib/photoThumb";
import { again } from "@/lib/again";
import { newUploadState, sendParts } from "@/lib/upload";

type Draft = { fileId: string; name: string; mime?: string; size?: number; light?: string; replace?: number };
type Job = { key: string; name: string; step: string; pct: number; error?: string; warn?: string };
const size = (n = 0) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} Go` : `${Math.max(1, Math.round(n / 1e6))} Mo`);
const errorText = (e: unknown) => { const raw = (e as Error).message; try { return JSON.parse(raw).error ?? raw; } catch { return raw; } };

// Envoi d'un fichier (ou d'une version) vers R2 : renvoie sa clé
export async function upload(id: string, blob: Blob, meta: Record<string, unknown>, onPct: (x: number) => void) {
  const s = await api<{ key: string; uploadId: string; slot: string; urls: { url: string; size: number }[] }>(`livraisons/${id}/r2`, "POST", { action: "start", size: blob.size, type: blob.type, ...meta });
  const st = newUploadState(s.urls, blob.type);
  try {
    const etags = await sendParts(blob, st, (sent) => onPct(sent / blob.size));
    await api(`livraisons/${id}/r2`, "POST", { action: "complete", key: s.key, uploadId: s.uploadId, etags });
  } catch (e) {
    await api(`livraisons/${id}/r2`, "POST", { action: "abort", key: s.key, uploadId: s.uploadId }).catch(() => {});
    throw e;
  }
  return { key: s.key, slot: s.slot };
}

// Livraison hébergée sur R2 : glisser des fichiers → brouillons → « Envoyer » (le client les voit et reçoit un mail)
export default function R2Uploader({ d, replace, onDone, onMsg }: {
  d: { id: string; drafts?: string; files: string; kind: string; client: string; title: string };
  replace?: { index: number; name: string } | null;
  onDone: () => void;
  onMsg: (m: { ok: boolean; text: string }) => void;
}) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const drafts: Draft[] = JSON.parse(d.drafts || "[]");
  const files: { name: string }[] = JSON.parse(d.files || "[]");
  const busy = jobs.some((j) => !j.error && j.step !== "ok");
  const set = (key: string, p: Partial<Job>) => setJobs((l) => l.map((j) => (j.key === key ? { ...j, ...p } : j)));

  async function one(file: File, key: string, rep?: number, manual?: File) {
    // Module vidéo chargé seulement au moment d'un envoi (lourd)
    const { makeLight, makeThumb, probe } = await import("@/lib/lightVersion");
    const mime = file.type || (/\.hei[cf]$/i.test(file.name) ? "image/heic" : /\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4");
    try {
      const p = mime.startsWith("video") || /\.(mov|mp4|m4v)$/i.test(file.name) ? await probe(file) : null;
      set(key, { step: "Envoi de l'original", pct: 0 });
      const main = await upload(d.id, file, { name: file.name, type: mime }, (pct) => set(key, { pct }));
      let light = "", thumb = "", warn = "";
      let lightBlob: Blob | undefined, r = 0;
      const sendThumb = async (t: Blob | null) => { if (!t) return; r = await ratioOf(t); thumb = (await again(() => upload(d.id, t, { role: "thumb", slot: main.slot }, () => {})).catch(() => ({ key: "" }))).key; };
      if (p?.heavy || manual) {
        try {
          set(key, { step: manual ? "Version légère fournie" : "Fabrication de la version légère", pct: 0 });
          const blob = manual ?? await makeLight(file, p!, (pct) => set(key, { pct }));
          set(key, { step: "Envoi de la version légère", pct: 0 });
          light = (await upload(d.id, blob, { role: "light", slot: main.slot }, (pct) => set(key, { pct }))).key;
          lightBlob = blob;
          await sendThumb(await makeThumb(blob, p?.duration ?? 3));
        } catch (e) {
          warn = `Pas de version légère (${(e as Error).message}). Tu peux en exporter une et la glisser avec l'original, nommée « ${file.name.replace(/\.[^.]+$/, "")}_light.mp4 ».`;
        }
      }
      if (p && !thumb && p.playable) {
        await sendThumb(await makeThumb(file, p.duration));
      }
      // Photo : vignette légère pour la galerie (sans elle, le client charge l'original)
      if (mime.startsWith("image")) {
        set(key, { step: "Création de l'aperçu", pct: 1 });
        await sendThumb(await makePhotoThumb(file));
      } else if (!thumb && mime.startsWith("video")) {
        // Deuxième façon : l'image prise par le lecteur vidéo du navigateur
        set(key, { step: "Création de l'aperçu", pct: 1 });
        const url = URL.createObjectURL(lightBlob ?? file);
        await sendThumb(await makeVideoThumb(url).catch(() => null));
        URL.revokeObjectURL(url);
      }
      // Jamais de fichier sans aperçu sans le dire
      if (!thumb && /^(image|video)/.test(mime)) warn = [warn, `Pas d'aperçu pour ce fichier : ton navigateur ne lit pas ce format, ou la connexion a coupé.${/hei[cf]/i.test(mime + file.name) ? " Photo HEIC : envoie-la depuis Safari, ou en JPEG." : ""}`].filter(Boolean).join(" ");
      await api(`livraisons/${d.id}/r2`, "POST", { action: "add", fileId: main.key, name: file.name.replace(/\.[^.]+$/, ""), mime, size: file.size, light, thumb, r, playable: p ? p.playable : true, replace: rep });
      set(key, { step: "ok", pct: 1, warn });
      onDone();
    } catch (e) {
      set(key, { error: errorText(e) });
    }
  }

  async function add(list: FileList | File[]) {
    const all = Array.from(list).filter((f) => f.size > 0);
    // Version légère glissée à la main (« …_light.mp4 ») : rangée avec son original
    const lights = all.filter((f) => /_light\.mp4$/i.test(f.name));
    const mains = all.filter((f) => !lights.includes(f));
    // « clip_light.mp4 » va avec « clip.mov » (ou .mp4) glissé en même temps
    const base = (n: string) => n.replace(/(_light)?\.[^.]+$/i, "").toLowerCase();
    const orphans = lights.filter((l) => !mains.some((m) => base(m.name) === base(l.name)));
    if (orphans.length) onMsg({ ok: false, text: `Version légère sans original : glisse « ${orphans[0].name} » en même temps que la vidéo du même nom.` });
    const fresh = mains.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, step: "En attente", pct: 0 }));
    setJobs((l) => [...l.filter((j) => j.step !== "ok"), ...fresh]);
    // Une vidéo à la fois (la fabrication de la version légère occupe déjà la machine)
    for (const [i, f] of mains.entries()) await one(f, fresh[i].key, replace ? replace.index : undefined, lights.find((l) => base(l.name) === base(f.name)));
  }

  async function send() {
    setSending(true);
    try {
      const r = await api<{ sent: number }>(`livraisons/${d.id}/r2`, "POST", { action: "send" });
      let mail = "";
      if (d.client) {
        try { const m = await api<{ sent: number }>("clients", "POST", { action: "notify", kind: "delivery", id: d.id }); mail = m.sent ? " Client prévenu par mail." : " Pas de mail connu pour ce client : copie-lui le lien."; }
        catch { mail = " Mail au client non envoyé."; }
      }
      setJobs([]);
      onMsg({ ok: true, text: `${r.sent} fichier${r.sent > 1 ? "s" : ""} envoyé${r.sent > 1 ? "s" : ""} au client, même lien.${mail} Fichiers gardés 30 jours.` });
    } catch (e) { onMsg({ ok: false, text: errorText(e) }); }
    setSending(false); onDone();
  }

  // Premier envoi de plusieurs fichiers : affichés comme des fichiers différents (le serveur fait pareil à l'envoi)
  const many = d.kind === "videos" || (!files.length && (drafts.filter((y) => y.replace === undefined).length > 1 || drafts.some((y) => y.mime?.startsWith("image"))));
  const label = (x: Draft) => x.replace !== undefined ? `Remplace ${d.kind === "videos" ? `#${x.replace + 1}` : `V${x.replace + 1}`}` : many ? "Nouveau fichier" : `V${files.length + drafts.filter((y) => y.replace === undefined).indexOf(x) + 1}`;

  return (
    <div className="r2-up">
      <div className={`r2-drop ${over ? "on" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) add(e.dataTransfer.files); }}>
        <CloudUpload size={22} />
        <b>{replace ? `Nouvelle version de « ${replace.name} »` : "Glisse tes vidéos ou photos ici"}</b>
        <span className="muted small">mp4, mov, jpg, png · une version légère est créée pour les vidéos lourdes</span>
        <input ref={input} type="file" multiple={!replace} accept="video/*,image/*,.mov" hidden onChange={(e) => { if (e.target.files?.length) add(e.target.files); e.target.value = ""; }} />
      </div>
      {jobs.map((j) => (
        <div key={j.key} className="r2-job">
          <div className="row"><span className="r2-job-name">{j.name}</span><span className="muted small">{j.error ? "" : j.step === "ok" ? "prêt ✓" : `${j.step} · ${Math.round(j.pct * 100)} %`}</span></div>
          {!j.error && j.step !== "ok" && <div className="r2-bar"><i style={{ width: `${Math.round(j.pct * 100)}%` }} /></div>}
          {j.error && <div className="neg small">{j.error}</div>}
          {j.warn && <div className="muted small">{j.warn}</div>}
        </div>
      ))}
      {drafts.length > 0 && (
        <div className="liv-vblock">
          <b>Prêt à envoyer (le client ne le voit pas encore)</b>
          {drafts.map((x, i) => (
            <div key={x.fileId} className="row liv-item static">
              {x.mime?.startsWith("image") ? <ImageIcon size={15} /> : <Film size={15} />}
              <span className="muted small">{label(x)}</span>
              <span style={{ flex: 1 }}>{x.name}</span>
              <span className="muted small">{size(x.size)}{x.light ? " · + version légère" : ""}</span>
              <button className="ghost neg" title="Retirer" onClick={async () => { await api(`livraisons/${d.id}/r2`, "POST", { action: "unDraft", index: i }).catch((e) => onMsg({ ok: false, text: errorText(e) })); onDone(); }}><Trash2 size={14} /></button>
            </div>
          ))}
          <div className="row">
            <button className="primary" disabled={busy || sending} onClick={send}><Send size={15} /> {sending ? "Envoi…" : busy ? "Envoi des fichiers en cours…" : `Envoyer${d.client ? " et prévenir le client" : ""} (${drafts.length})`}</button>
          </div>
        </div>
      )}
    </div>
  );
}
