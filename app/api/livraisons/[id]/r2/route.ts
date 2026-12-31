import { noThumb } from "@/lib/noThumb";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { expiryOf } from "@/lib/frameio";
import { DFile, keysOf } from "@/lib/media";
import { SENT_DAYS, abortUpload, completeUpload, fileUrl, r2Configured, removeKeys, safeName, startUpload } from "@/lib/r2";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Livraison hébergée sur R2 :
//  start / complete / abort : envoi d'un fichier en morceaux (le navigateur envoie directement à R2)
//  add : fichier envoyé → brouillon (le client ne le voit pas encore)
//  thumbLinks / thumbs : photos et vidéos déjà envoyées sans vignette (adresses à lire, puis vignettes à enregistrer)
//  unDraft : retirer un brouillon ; send : montrer les brouillons au client (le mail part ensuite depuis l'app)
const ratio = (v: unknown) => { const n = Number(v); return n > 0.05 && n < 20 ? n : 0; };

export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!r2Configured()) return NextResponse.json({ error: "R2 n'est pas configuré (variables R2_…)." }, { status: 500 });
  const d = await db.delivery.findUnique({ where: { id: params.id } });
  if (!d || d.storage !== "r2") return NextResponse.json({ error: "Livraison introuvable." }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const prefix = `livraisons/${d.id}/`;
  const ownKey = (k: unknown) => typeof k === "string" && k.startsWith(prefix) && !k.includes("..");
  try {
    if (b.action === "start") {
      const size = Number(b.size);
      if (!(size > 0)) return NextResponse.json({ error: "Fichier invalide." }, { status: 400 });
      // Un dossier par fichier envoyé : original, version légère et vignette rangés ensemble
      const slot = `${prefix}${Date.now().toString(36)}`;
      const name = safeName(String(b.name ?? ""));
      const key = b.role === "light" ? `${String(b.slot)}/light.mp4` : b.role === "thumb" ? `${String(b.slot)}/thumb.jpg` : `${slot}/${name}`;
      if (b.role && !ownKey(`${String(b.slot)}/`)) return NextResponse.json({ error: "Envoi refusé." }, { status: 400 });
      return NextResponse.json({ ...(await startUpload(key, String(b.type ?? ""), size)), slot: b.role ? String(b.slot) : slot });
    }
    if (b.action === "complete") {
      if (!ownKey(b.key)) return NextResponse.json({ error: "Envoi refusé." }, { status: 400 });
      await completeUpload(b.key, String(b.uploadId), Array.isArray(b.etags) ? b.etags.map(String) : []);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "abort") {
      if (ownKey(b.key)) await abortUpload(b.key, String(b.uploadId));
      return NextResponse.json({ ok: true });
    }
    if (b.action === "thumbLinks") {
      const files: DFile[] = d.purgedAt ? [] : JSON.parse(d.files || "[]");
      const todo = files.filter((f) => noThumb(f) && ownKey(f.fileId));
      return NextResponse.json({ links: await Promise.all(todo.map(async (f) => ({ fileId: f.fileId, video: !f.mime?.startsWith("image"), url: await fileUrl(f.light || f.fileId) }))) });
    }
    // Vignettes déjà là mais format pas encore enregistré
    if (b.action === "sizeLinks") {
      const files: DFile[] = d.purgedAt ? [] : JSON.parse(d.files || "[]");
      return NextResponse.json({ links: await Promise.all(files.filter((f) => f.thumb && !f.r && ownKey(f.thumb)).map(async (f) => ({ fileId: f.fileId, url: await fileUrl(f.thumb!) }))) });
    }
    if (b.action === "thumbs") {
      const items: { fileId: string; thumb?: string; r?: number }[] = Array.isArray(b.items) ? b.items.filter((x: { fileId?: unknown; thumb?: unknown }) => ownKey(x?.fileId) && (x.thumb === undefined || ownKey(x.thumb))) : [];
      const map = new Map(items.map((x) => [x.fileId, x]));
      // Écrit seulement si la liste n'a pas changé entre-temps (nouvel envoi en parallèle) ; sinon relit et recommence
      for (let i = 0, raw = d.files; i < 4; i++) {
        let saved = 0;
        const files = (JSON.parse(raw || "[]") as DFile[]).map((f) => {
          const x = map.get(f.fileId), r = ratio(x?.r);
          const add = { ...(!f.thumb && x?.thumb ? { thumb: x.thumb } : {}), ...(!f.r && r ? { r } : {}) };
          if (!Object.keys(add).length) return f;
          saved++; return { ...f, ...add };
        });
        if (!saved) return NextResponse.json({ saved });
        const r = await db.delivery.updateMany({ where: { id: d.id, files: raw }, data: { files: JSON.stringify(files) } });
        if (r.count) return NextResponse.json({ saved });
        raw = (await db.delivery.findUnique({ where: { id: d.id }, select: { files: true } }))?.files ?? "[]";
      }
      return NextResponse.json({ error: "Livraison en cours de modification, réessaie." }, { status: 409 });
    }
    const drafts: DFile[] = JSON.parse(d.drafts || "[]");
    if (b.action === "add") {
      if (!ownKey(b.fileId) || (b.light && !ownKey(b.light)) || (b.thumb && !ownKey(b.thumb))) return NextResponse.json({ error: "Fichier invalide." }, { status: 400 });
      const files: DFile[] = JSON.parse(d.files || "[]");
      const replace = Number.isInteger(b.replace) && b.replace >= 0 && b.replace < files.length ? Number(b.replace) : undefined;
      const f: DFile = {
        fileId: b.fileId, name: String(b.name ?? "").slice(0, 200), mime: String(b.mime ?? "").slice(0, 100), size: Number(b.size) || 0,
        ...(b.light ? { light: b.light } : {}), ...(b.thumb ? { thumb: b.thumb } : {}), ...(ratio(b.r) ? { r: ratio(b.r) } : {}), playable: b.playable !== false,
        ...(replace !== undefined ? { replace } : {}),
      };
      // Une seule mise à jour en attente par vidéo : la précédente est remplacée
      const old = replace !== undefined ? drafts.filter((x) => x.replace === replace) : [];
      if (old.length) await removeKeys(keysOf(old)).catch(() => {});
      const next = [...drafts.filter((x) => !old.includes(x)), f];
      return NextResponse.json(await db.delivery.update({ where: { id: d.id }, data: { drafts: JSON.stringify(next) } }));
    }
    if (b.action === "unDraft") {
      const i = Number(b.index);
      if (!drafts[i]) return NextResponse.json({ error: "Brouillon introuvable." }, { status: 400 });
      await removeKeys(keysOf([drafts[i]])).catch(() => {});
      drafts.splice(i, 1);
      return NextResponse.json(await db.delivery.update({ where: { id: d.id }, data: { drafts: JSON.stringify(drafts) } }));
    }
    if (b.action === "send") {
      if (!drafts.length) return NextResponse.json({ error: "Rien à envoyer." }, { status: 400 });
      if (d.purgedAt) return NextResponse.json({ error: "Les fichiers de cette livraison ont été supprimés : crée une nouvelle livraison." }, { status: 400 });
      const files: DFile[] = JSON.parse(d.files || "[]");
      let approved: number[] = JSON.parse(d.approved || "[]");
      const upd: Record<string, unknown> = {};
      // Premier envoi de plusieurs fichiers (ou d'une photo et d'une vidéo) : des fichiers différents, pas V1/V2
      const fresh = drafts.filter((x) => x.replace === undefined);
      if (!files.length && d.kind === "versions" && (fresh.length > 1 || fresh.some((x) => x.mime?.startsWith("image")))) upd.kind = "videos";
      const gone: DFile[] = [];
      for (const { replace, ...f } of drafts) {
        if (replace !== undefined && files[replace]) {
          // Mise à jour d'une vidéo : même numéro, validation à refaire, ancien fichier supprimé
          gone.push(files[replace]);
          files[replace] = f;
          approved = approved.filter((x) => x !== replace + 1);
          if (d.approvedV === replace + 1) { upd.approvedV = 0; upd.approvedAt = null; }
        } else files.push(f);
      }
      // Gardé 30 jours après cet envoi (ou plus si le lien avait déjà été prolongé au-delà)
      const now = Date.now();
      const until = new Date(Math.max(now + SENT_DAYS * 864e5, d.sentAt ? expiryOf(d).getTime() : 0));
      const saved = await db.delivery.update({ where: { id: d.id }, data: { ...upd, files: JSON.stringify(files), drafts: "[]", approved: JSON.stringify(approved), sentAt: new Date(now), expiresAt: until } });
      if (gone.length) await removeKeys(keysOf(gone)).catch(() => {});
      return NextResponse.json({ ...saved, sent: drafts.length });
    }
    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
