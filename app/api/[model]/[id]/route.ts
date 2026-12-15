import { NextResponse } from "next/server";
import { clean, delegate, ModelName } from "@/lib/models";
import { db } from "@/lib/db";
import { addDaysISO, daysBetween, nextDate } from "@/lib/repeat";
import { removeTaskBlock, syncTaskBlock } from "@/lib/block";
import { syncTaskToComments } from "@/lib/deliveryTasks";

type P = { params: { model: string; id: string } };

export async function GET(_: Request, { params }: P) {
  const d = delegate(params.model);
  const item = d && (await d.findUnique({ where: { id: params.id } }));
  return item ? NextResponse.json(item) : NextResponse.json({ error: "not found" }, { status: 404 });
}

export async function PATCH(req: Request, { params }: P) {
  const d = delegate(params.model);
  if (!d) return NextResponse.json({ error: "not found" }, { status: 404 });
  const data = clean(params.model as ModelName, await req.json());
  const item = await d.update({ where: { id: params.id }, data });
  if (params.model === "tasks") {
    // Horaire, date ou titre modifiés : le créneau bloqué dans Google suit
    if (["date", "endDate", "startTime", "endTime", "title"].some((k) => k in data) || item.blockEventId) await syncTaskBlock(item.id).catch(() => {});
    // Tâche « Modifs » d'une livraison : sous-tâches cochées = retours corrigés
    if ("subtasks" in data && item.deliveryId) await syncTaskToComments(item).catch(() => {});
    return NextResponse.json({ ...item, spawned: await spawnNext(item) });
  }
  return NextResponse.json(item);
}

export async function DELETE(_: Request, { params }: P) {
  const d = delegate(params.model);
  if (!d) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (params.model === "tasks") await removeTaskBlock(params.id).catch(() => {});
  await d.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}

// Tâche répétitive terminée : crée la suivante (une seule fois)
async function spawnNext(t: Awaited<ReturnType<typeof db.task.findUniqueOrThrow>>) {
  if (t.status !== "done" || !t.repeat || t.repeatSpawned || !t.date) return false;
  const start = t.date.toISOString().slice(0, 10);
  const next = nextDate(start, t.repeat);
  if (!next || (t.repeatUntil && next > t.repeatUntil.toISOString().slice(0, 10))) return false;
  const span = t.endDate ? daysBetween(start, t.endDate.toISOString()) : 0;
  // Horaire posé par l'app (pas choisi à la main) : la suivante ne le garde pas, seuls ses blocs sont réservés
  // et le placement auto la cale là où il y a de la place. Un horaire forcé à la main est gardé.
  let props: Record<string, unknown> = {};
  try { props = JSON.parse(t.props || "{}"); } catch { props = {}; }
  const keepTime = props.__auto !== true;
  delete props.__auto; delete props.__slots; delete props.__alloc;
  const [created] = await db.$transaction([
    db.task.create({
      data: {
        title: t.title, notes: t.notes, category: t.category, props: JSON.stringify(props), status: "todo",
        // Sous-tâches reprises, toutes décochées, pour la prochaine occurrence
        subtasks: JSON.stringify(JSON.parse(t.subtasks || "[]").map((s: { done: boolean; deliveryId?: string }) => ({ ...s, done: false, deliveryId: undefined }))),
        startTime: keepTime ? t.startTime : "", endTime: keepTime ? t.endTime : "",
        repeat: t.repeat, repeatUntil: t.repeatUntil,
        date: new Date(next), endDate: span > 0 ? new Date(addDaysISO(next, span)) : null,
      },
    }),
    db.task.update({ where: { id: t.id }, data: { repeatSpawned: true } }),
  ]);
  if (created.startTime) await syncTaskBlock(created.id).catch(() => {});
  return true;
}
