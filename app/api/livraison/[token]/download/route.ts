import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { notifyDownload } from "@/lib/deliveryTasks";
import { canDownload, isExpired } from "@/lib/frameio";
import { DFile, mediaOf, saveName } from "@/lib/media";

export const dynamic = "force-dynamic";

// ?v=2 : lien de téléchargement Frame.io frais (ceux de Frame expirent), puis redirection
export async function GET(req: Request, { params }: { params: { token: string } }) {
  const d = await db.delivery.findUnique({ where: { token: params.token } });
  if (d && isExpired(d)) return NextResponse.json({ error: "Ce lien de livraison a expiré. Demande-moi un nouveau lien si besoin.", expired: true }, { status: 410 });
  const n = Number(new URL(req.url).searchParams.get("v"));
  if (!d || !canDownload(d, n)) return NextResponse.json({ error: "Téléchargement non autorisé : valide d'abord cette version." }, { status: 403 });
  const files: DFile[] = JSON.parse(d.files || "[]");
  const f = files[n - 1];
  if (!f) return NextResponse.json({ error: "Fichier introuvable." }, { status: 404 });
  try {
    const m = await mediaOf(d, f);
    if (!m.original) throw new Error("pas de lien");
    // ?url=1 : renvoie l'adresse (pour enregistrer dans Photos sur iPhone)
    if (new URL(req.url).searchParams.get("url")) { await notifyDownload(d, files.length > 1 ? "ses fichiers" : "sa vidéo"); return NextResponse.json({ url: m.original, name: saveName(m.name, d.storage === "r2" ? f.fileId : "", m.mediaType), type: m.mediaType }); }
    await notifyDownload(d, files.length > 1 ? "ses fichiers" : "sa vidéo");
    return NextResponse.redirect(m.original);
  } catch {
    return NextResponse.json({ error: "Frame.io ne répond pas, réessaie dans un instant." }, { status: 502 });
  }
}
