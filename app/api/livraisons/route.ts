import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { emailsOf, nameKey, spacesFor } from "@/lib/clients";
import { db } from "@/lib/db";
import { nets } from "@/lib/frameio";
import { r2Configured } from "@/lib/r2";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (new URL(req.url).searchParams.get("settings")) {
    const s = await db.notifSettings.upsert({ where: { id: 1 }, create: {}, update: {} });
    return NextResponse.json({ reviewUrl: s.reviewUrl });
  }
  const list = await db.delivery.findMany({ orderBy: { createdAt: "desc" }, include: { comments: { orderBy: { createdAt: "asc" } }, viewers: { orderBy: { createdAt: "asc" } }, messages: { orderBy: { createdAt: "asc" } } } });
  // Tâches « Modifs » liées, avec leur avancement
  // Tâches liées et espaces clients chargés en parallèle (plus de requête par client)
  const [tasks, spaces, clients] = await Promise.all([
    db.task.findMany({ where: { deliveryId: { in: list.map((d) => d.id) } }, select: { id: true, title: true, status: true, subtasks: true, deliveryId: true } }),
    spacesFor(list.map((d) => d.client)),
    db.client.findMany({ select: { nameKey: true, emails: true } }),
  ]);
  // « Vu par » : avec un client, seulement ses mails (les anciens visiteurs venus d'un autre client sont écartés)
  const known = new Map(clients.map((c) => [c.nameKey, emailsOf(c)]));
  const viewersOf = (d: (typeof list)[number]) => d.client.trim() ? d.viewers.filter((v) => known.get(nameKey(d.client))?.includes(v.email)) : d.viewers;
  return NextResponse.json(list.map((d) => ({
    ...d,
    viewers: viewersOf(d),
    space: spaces.get(d.client.trim()) ?? "",
    linked: tasks.filter((t) => t.deliveryId === d.id).map((t) => {
      const subs: { done: boolean }[] = JSON.parse(t.subtasks || "[]");
      return { id: t.id, title: t.title, status: t.status, done: subs.filter((s) => s.done).length, total: subs.length };
    }),
  })));
}

export async function POST(req: Request) {
  const b = await req.json();
  // Lien « laisser un avis Google » montré sur les pages de livraison
  if (b.action === "review-url") {
    const url = String(b.url ?? "").trim();
    if (url && !/^https:\/\//.test(url)) return NextResponse.json({ error: "Lien invalide." }, { status: 400 });
    return NextResponse.json(await db.notifSettings.upsert({ where: { id: 1 }, create: { reviewUrl: url }, update: { reviewUrl: url } }));
  }
  const files = Array.isArray(b.files) ? b.files.map((f: any) => ({ fileId: String(f.fileId), name: String(f.name ?? "") })) : [];
  // Livraison hébergée sur R2 : créée vide, les fichiers s'ajoutent ensuite (brouillons, puis « Envoyer »)
  if (b.storage === "r2") {
    if (!r2Configured()) return NextResponse.json({ error: "R2 n'est pas configuré (variables R2_…)." }, { status: 500 });
    if (!String(b.title ?? "").trim()) return NextResponse.json({ error: "Titre requis." }, { status: 400 });
    return NextResponse.json(await db.delivery.create({
      data: { storage: "r2", accountId: "", token: randomBytes(12).toString("base64url"), title: String(b.title).slice(0, 200), client: String(b.client ?? "").slice(0, 200), message: String(b.message ?? "").slice(0, 2000), files: "[]", mode: "page", kind: b.kind === "videos" ? "videos" : "versions", networks: JSON.stringify(nets(b.networks)) },
    }));
  }
  if (!b.title || !b.accountId || (!files.length && !b.folderId)) return NextResponse.json({ error: "Titre, compte et au moins une vidéo requis." }, { status: 400 });
  return NextResponse.json(await db.delivery.create({
    data: { token: randomBytes(12).toString("base64url"), title: String(b.title).slice(0, 200), client: String(b.client ?? "").slice(0, 200), message: String(b.message ?? "").slice(0, 2000), accountId: String(b.accountId), files: JSON.stringify(files), download: b.download !== false, mode: b.mode === "frame" ? "frame" : "page", kind: b.folderId ? "folder" : b.kind === "videos" ? "videos" : "versions", folderId: String(b.folderId ?? ""), networks: JSON.stringify(nets(b.networks)) },
  }));
}
