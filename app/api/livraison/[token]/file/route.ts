import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { notifyDownload } from "@/lib/deliveryTasks";
import { fileMedia, isExpired } from "@/lib/frameio";
import { saveName } from "@/lib/media";
import { checkItem } from "@/lib/sign";

export const dynamic = "force-dynamic";

// Livraison d'un dossier : lecture d'un fichier (et téléchargement si autorisé)
export async function GET(req: Request, { params }: { params: { token: string } }) {
  const d = await db.delivery.findUnique({ where: { token: params.token } });
  if (d && isExpired(d)) return NextResponse.json({ error: "Ce lien de livraison a expiré. Demande-moi un nouveau lien si besoin.", expired: true }, { status: 410 });
  if (!d || d.kind !== "folder") return NextResponse.json({ error: "Lien invalide." }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  try {
    if (!checkItem(params.token, id, q.get("sig") ?? "")) return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
    const m = await fileMedia(d.accountId, id);
    if (q.get("download") === "1") {
      if (!d.download || !m.original) return NextResponse.json({ error: "Téléchargement non autorisé." }, { status: 403 });
      await notifyDownload(d, "des fichiers du dossier");
      // &url=1 : renvoie l'adresse (pour enregistrer dans Photos sur iPhone)
      if (q.get("url")) return NextResponse.json({ url: m.original, name: saveName(m.name, "", m.mediaType), type: m.mediaType });
      return NextResponse.redirect(m.original);
    }
    const qualities = [
      ...(m.originalPlay || m.hq ? [{ key: "original", label: "Original", url: m.originalPlay || m.hq }] : []),
      ...(m.efficient ? [{ key: "light", label: "Léger", url: m.efficient }] : []),
    ];
    return NextResponse.json({ name: m.name, mediaType: m.mediaType, play: m.play, qualities, thumb: m.thumb, canDownload: d.download && !!m.original });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
