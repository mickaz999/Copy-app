import { dayKeyOf, freeBlocks, workWindow, type BlockConfig, type BusyEvent } from "@/lib/blocks";

// Périodes où tu n'es pas là : journée off, RDV fermés (cadenas), « Vacances » dans un agenda,
// ou journée de travail entièrement prise par des événements.
export type Absence = { start: string; end: string };
type Ev = BusyEvent & { title?: string };

const AWAY = /vacances|cong[ée]|absen[tc]|indispo|pas (dispo|là)|day ?off|\boff\b|repos\b|voyage/i;
const LIVE = /live|stream/i;
export const shiftDay = (k: string, n: number) => { const [y, m, d] = k.split("-").map(Number); return dayKeyOf(new Date(y, m - 1, d + n)); };

export function isAway(k: string, cfg: BlockConfig, events: Ev[], locked: string[]): boolean {
  if (cfg.offs?.days[k] === "day" || locked.includes(k)) return true;
  const counted = events.filter((e) => !(e.calKey && cfg.skipCals.includes(e.calKey)));
  if (counted.some((e) => e.allDay && e.start <= k && (e.end > k || e.start === k) && (!e.calKey || e.calKey !== cfg.stream?.cal) && AWAY.test(e.title ?? "") && !LIVE.test(e.title ?? ""))) return true;
  // Journée travaillée où il ne reste même pas un bloc entre les événements
  const bare: BlockConfig = { ...cfg, stream: undefined };
  return workWindow(k, cfg).on && freeBlocks(k, [], bare) > 0 && freeBlocks(k, counted, bare) === 0;
}

// Absences à partir de `from`. Un week-end coincé entre deux jours d'absence en fait partie.
export function findAbsences(from: string, days: number, cfg: BlockConfig, events: Ev[], locked: string[]): Absence[] {
  const out: Absence[] = [];
  let gap = false; // un jour travaillé et libre sépare de l'absence précédente
  for (let i = 0, k = from; i < days; i++, k = shiftDay(k, 1)) {
    if (isAway(k, cfg, events, locked)) {
      const last = out[out.length - 1];
      if (last && !gap) last.end = k; else out.push({ start: k, end: k });
      gap = false;
    } else if (workWindow(k, cfg).on) gap = true;
  }
  return out;
}
