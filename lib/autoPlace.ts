import { db } from "@/lib/db";
import { getEvents } from "@/lib/events";
import { TZ } from "@/lib/google";
import { syncTaskBlock } from "@/lib/block";
import { blocksMinutes, findSlot, totalBlocks, type BlockConfig, type BusyEvent } from "@/lib/blocks";
import { GET as getBlockConfig } from "@/app/api/blocks/route";

// Mêmes clés que la page Planning
const SLOTS_PROP = "__slots", AUTO_PROP = "__auto";
const parse = (s: string) => { try { return JSON.parse(s || "{}"); } catch { return {}; } };

// Heure de Paris sous forme "YYYY-MM-DDTHH:MM:SS" (pour caler les calculs, faits en heure "locale", sur Paris)
const wall = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
};
export const parisNow = () => wall(new Date());
const minOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

// À minuit : les tâches du jour oubliées (sans horaire ni créneau) sont placées dans les créneaux libres,
// comme le bouton « Placer ». Une tâche avec un horaire choisi n'est jamais touchée.
// Le serveur tourne en UTC : les horaires sont convertis en heure de Paris présentée comme UTC pour que
// les calculs "heure locale" de lib/blocks tombent juste.
export async function autoPlaceToday(): Promise<number> {
  if (process.env.TZ && process.env.TZ !== "UTC" && process.env.TZ !== "Etc/UTC") return 0; // calcul prévu pour un serveur en UTC
  const k = parisNow().slice(0, 10);
  const cfg = (await (await getBlockConfig()).json()) as BlockConfig;
  const from = new Date(`${k}T00:00:00Z`), to = new Date(from.getTime() + 864e5);
  const tasks = await db.task.findMany({ where: { date: { gte: from, lt: to }, status: { not: "done" } } });
  const single = tasks.filter((t) => !t.endDate || t.endDate.toISOString().slice(0, 10) === k);
  const cands = single.filter((t) => !t.startTime && !Object.keys(parse(t.props)[SLOTS_PROP] ?? {}).length && totalBlocks(t) > 0)
    .sort((a, b) => (a.status === "doing" ? 0 : 1) - (b.status === "doing" ? 0 : 1));
  if (!cands.length) return 0;

  // Événements du jour, en heure de Paris
  const { events } = await getEvents(new Date(from.getTime() - 864e5), new Date(to.getTime() + 864e5), false, true);
  const evs: BusyEvent[] = events.map((e) => (e.allDay ? e : { ...e, start: wall(new Date(e.start)) + "Z", end: wall(new Date(e.end)) + "Z" }));
  // Déjà occupé : tâches à horaire et créneaux calés de tous les projets ce jour-là (+ 10 min de pause)
  const all = await db.task.findMany({ where: { status: { not: "done" }, date: { lt: to } } });
  const busy: [number, number][] = [];
  for (const t of all) {
    const d = t.date!.toISOString().slice(0, 10), e = t.endDate?.toISOString().slice(0, 10) ?? d;
    if (k < d || k > e) continue;
    if (t.startTime && d === k && e === k) busy.push([minOf(t.startTime), (t.endTime ? minOf(t.endTime) : minOf(t.startTime) + 60) + 10]);
    for (const s of (parse(t.props)[SLOTS_PROP]?.[k] ?? []) as { start: string; end: string }[]) busy.push([minOf(s.start), minOf(s.end) + 10]);
  }
  let n = 0;
  for (const t of cands) {
    const slot = findSlot(k, blocksMinutes(totalBlocks(t)), evs, busy, cfg);
    if ("error" in slot) continue;
    busy.push([minOf(slot.start), minOf(slot.end) + 10]);
    await db.task.update({ where: { id: t.id }, data: { startTime: slot.start, endTime: slot.end, props: JSON.stringify({ ...parse(t.props), [AUTO_PROP]: true }) } });
    await syncTaskBlock(t.id).catch(() => {});
    n++;
  }
  return n;
}
