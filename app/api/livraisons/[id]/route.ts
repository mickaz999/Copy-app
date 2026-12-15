import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { expiryOf, LINK_DAYS, nets } from "@/lib/frameio";
import { pullFrameComments, syncCommentResolved } from "@/lib/deliveryTasks";
import { DFile, keysOf } from "@/lib/media";
import { removeKeys } from "@/lib/r2";

export const dynamic = "force-dynamic";

// Modifier : titre, client, versions (ajout d'une V2…), téléchargement ; ou un commentaire (résolu)
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const b = await req.json();
  if (b.commentId) {
    const c = await db.deliveryComment.update({ where: { id: String(b.commentId) }, data: { resolved: !!b.resolved } });
    await syncCommentResolved(c);
    return NextResponse.json(c);
  }
  // Vérifier tout de suite les commentaires Frame.io de cette livraison
  if (b.action === "sync") {
    try { return NextResponse.json({ added: await pullFrameComments(params.id) }); }
    catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
  }
  // Une vidéo précise de la livraison : remplacer le fichier, la renommer ou la retirer (même lien)
  if (b.action === "file") {
    const d = await db.delivery.findUniqueOrThrow({ where: { id: params.id } });
    const files: { fileId: string; name: string }[] = JSON.parse(d.files || "[]");
    const i = Number(b.index);
    if (!Number.isInteger(i) || i < 0 || i >= files.length) return NextResponse.json({ error: "Vidéo introuvable." }, { status: 400 });
    const n = i + 1;
    let approved: number[] = JSON.parse(d.approved || "[]");
    const upd: Record<string, unknown> = {};
    if (b.op === "rename") files[i] = { ...files[i], name: String(b.name ?? "").slice(0, 200) };
    else if (b.op === "replace") {
      if (!b.fileId) return NextResponse.json({ error: "Fichier manquant." }, { status: 400 });
      files[i] = { fileId: String(b.fileId), name: String(b.name ?? files[i].name).slice(0, 200) };
      // Nouveau fichier : sa validation est à refaire
      approved = approved.filter((x) => x !== n);
      if (d.approvedV === n) { upd.approvedV = 0; upd.approvedAt = null; }
    } else if (b.op === "remove") {
      if (files.length < 2) return NextResponse.json({ error: "Il faut garder au moins une vidéo." }, { status: 400 });
      const [out] = files.splice(i, 1);
      if (d.storage === "r2") await removeKeys(keysOf([out as DFile])).catch(() => {});
      // Les numéros des vidéos suivantes reculent d'un cran (retours, validations)
      await db.deliveryComment.deleteMany({ where: { deliveryId: d.id, version: n } });
      await db.deliveryComment.updateMany({ where: { deliveryId: d.id, version: { gt: n } }, data: { version: { decrement: 1 } } });
      approved = approved.filter((x) => x !== n).map((x) => (x > n ? x - 1 : x));
      if (d.approvedV === n) { upd.approvedV = 0; upd.approvedAt = null; } else if (d.approvedV > n) upd.approvedV = d.approvedV - 1;
    } else return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
    return NextResponse.json(await db.delivery.update({ where: { id: d.id }, data: { ...upd, files: JSON.stringify(files), approved: JSON.stringify(approved) } }));
  }
  const data: Record<string, unknown> = {};
  if (typeof b.title === "string") data.title = b.title.slice(0, 200);
  if (typeof b.client === "string") data.client = b.client.slice(0, 200);
  if (typeof b.message === "string") data.message = b.message.slice(0, 2000);
  if (typeof b.download === "boolean") data.download = b.download;
  if (typeof b.validation === "boolean") data.validation = b.validation;
  // Prolonger le lien d'un mois à partir d'aujourd'hui (ou de sa date de fin si elle est plus tard)
  if (b.action === "extend") {
    const cur = await db.delivery.findUniqueOrThrow({ where: { id: params.id } });
    if (cur.purgedAt) return NextResponse.json({ error: "Les fichiers de cette livraison ont déjà été supprimés : crée une nouvelle livraison." }, { status: 400 });
    const end = Math.max(Date.now(), expiryOf(cur).getTime());
    data.expiresAt = new Date(end + LINK_DAYS * 864e5);
  }
  if (["open", "ask", "off"].includes(b.feedback)) data.feedback = b.feedback;
  if (["always", "approved", "never"].includes(b.dlMode)) { data.dlMode = b.dlMode; data.download = b.dlMode !== "never"; }
  if (b.kind === "videos" || b.kind === "versions") data.kind = b.kind;
  if (Array.isArray(b.networks)) data.networks = JSON.stringify(nets(b.networks));
  if (Array.isArray(b.files)) { data.files = JSON.stringify(b.files.map((f: any) => ({ fileId: String(f.fileId), name: String(f.name ?? "") }))); data.approvedAt = null; data.approvedV = 0; }
  return NextResponse.json(await db.delivery.update({ where: { id: params.id }, data }));
}

export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  // R2 : les fichiers partent avec la livraison
  const d = await db.delivery.findUnique({ where: { id: params.id } });
  if (d?.storage === "r2") await removeKeys(keysOf([...JSON.parse(d.files || "[]"), ...JSON.parse(d.drafts || "[]")])).catch(() => {});
  return NextResponse.json(await db.delivery.delete({ where: { id: params.id } }));
}
