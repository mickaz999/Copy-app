// Blocs de travail : 50 min de travail + 10 min de pause, placés dans le temps libre
// entre les événements des agendas, pendant les horaires de travail du jour.

export const BLOCK_WORK = 50;
export const BLOCK_STEP = 60; // 50 min de travail + 10 min de pause

export type WorkDay = { on: boolean; start: string; end: string };
// Réserve stream : temps retiré chaque jour, sauf si un live est déjà calé dans l'agenda des streams ce jour-là
export type StreamConfig = { days: number[]; cal: string; overrides: Record<string, number> };
// Demi-journées off posées à la main, date par date (rien de figé)
export type OffKind = "am" | "pm" | "day";
export type OffConfig = { midday: string; target: number; days: Record<string, OffKind>; notes?: Record<string, string>; lunch?: { start: string; min: number } };
export type BlockConfig = { days: WorkDay[]; skipCals: string[]; stream?: StreamConfig; offs?: OffConfig };

export const DAY_NAMES = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

// Par défaut : 9 h – 18 h du lundi au vendredi, repos le week-end
export const DEFAULT_DAYS: WorkDay[] = DAY_NAMES.map((_, i) => ({ on: i < 5, start: "09:00", end: "18:00" }));

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_OFFS: OffConfig = { midday: "13:00", target: 2, days: {}, lunch: { start: "12:00", min: 60 } };
export function normalizeOffs(raw: unknown): OffConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<OffConfig>;
  const days: Record<string, OffKind> = {};
  if (r.days && typeof r.days === "object")
    for (const [k, v] of Object.entries(r.days)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && (v === "am" || v === "pm" || v === "day")) days[k] = v;
  const notes: Record<string, string> = {};
  if (r.notes && typeof r.notes === "object")
    for (const [k, v] of Object.entries(r.notes)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "string" && v.trim()) notes[k] = v.slice(0, 300);
  const target = Number(r.target);
  return { midday: typeof r.midday === "string" && HHMM.test(r.midday) ? r.midday : DEFAULT_OFFS.midday, target: Number.isFinite(target) ? Math.max(0, Math.min(14, Math.round(target))) : 2, days, notes, lunch: { start: typeof r.lunch?.start === "string" && HHMM.test(r.lunch.start) ? r.lunch.start : "12:00", min: Number.isFinite(Number(r.lunch?.min)) ? Math.max(0, Math.min(180, Math.round(Number(r.lunch!.min) / 15) * 15)) : 60 } };
}
// Horaires réels d'un jour : horaires de la semaine, moins la demi-journée off éventuelle
export function workWindow(dayKey: string, cfg: BlockConfig): WorkDay {
  const [y, m, d] = dayKey.split("-").map(Number);
  const base = cfg.days[(new Date(y, m - 1, d).getDay() + 6) % 7] ?? { on: false, start: "09:00", end: "18:00" };
  const off = cfg.offs?.days[dayKey];
  if (!base.on || !off) return base;
  if (off === "day") return { ...base, on: false };
  const mid = cfg.offs!.midday;
  const w = off === "am" ? { ...base, start: mid > base.start ? mid : base.start } : { ...base, end: mid < base.end ? mid : base.end };
  return w.end > w.start ? w : { ...base, on: false };
}
// Nombre de demi-journées off posées dans la semaine (lundi → dimanche) qui contient `dayKey`
export function offsInWeek(dayKey: string, cfg: BlockConfig): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  const mon = new Date(y, m - 1, d - ((new Date(y, m - 1, d).getDay() + 6) % 7));
  let n = 0;
  for (let i = 0; i < 7; i++) { const k = dayKeyOf(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i)); const o = cfg.offs?.days[k]; n += o === "day" ? 2 : o ? 1 : 0; }
  return n;
}

export const DEFAULT_STREAM: StreamConfig = { days: [0, 0, 0, 0, 0, 0, 0], cal: "", overrides: {} };
const minClamp = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(16 * 60, Math.round(n / 30) * 30)) : 0; };
export function normalizeStream(raw: unknown): StreamConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<StreamConfig>;
  const days = DEFAULT_STREAM.days.map((_, i) => minClamp(Array.isArray(r.days) ? r.days[i] : 0));
  const overrides: Record<string, number> = {};
  if (r.overrides && typeof r.overrides === "object")
    for (const [k, v] of Object.entries(r.overrides)) if (/^\d{4}-\d{2}-\d{2}$/.test(k)) overrides[k] = minClamp(v);
  return { days, cal: typeof r.cal === "string" ? r.cal : "", overrides };
}

// Minutes de stream à réserver un jour donné : 0 si un live est déjà calé dans l'agenda des streams
export function streamReserve(dayKey: string, events: BusyEvent[], cfg: BlockConfig): { minutes: number; source: "agenda" | "exception" | "défaut" | "aucun" } {
  const st = cfg.stream;
  if (!st) return { minutes: 0, source: "aucun" };
  if (st.cal) {
    const [y, m, d] = dayKey.split("-").map(Number);
    const a = new Date(y, m - 1, d).getTime(), b = a + 864e5;
    if (events.some((e) => !e.allDay && e.calKey === st.cal && Date.parse(e.start) < b && Date.parse(e.end) > a)) return { minutes: 0, source: "agenda" };
    // Journée entière dans l'agenda des streams (ex. « Day off stream ») : pas de live ce jour-là, rien à réserver
    const key = dayKey;
    if (events.some((e) => e.allDay && e.calKey === st.cal && e.start.slice(0, 10) <= key && (e.end.slice(0, 10) > key || e.start.slice(0, 10) === key))) return { minutes: 0, source: "agenda" };
  }
  if (dayKey in st.overrides) return { minutes: st.overrides[dayKey], source: "exception" };
  const [y, m, d] = dayKey.split("-").map(Number);
  const min = st.days[(new Date(y, m - 1, d).getDay() + 6) % 7] ?? 0;
  return { minutes: min, source: min ? "défaut" : "aucun" };
}

// Nettoie une config reçue (base ou formulaire) : toujours 7 jours valides
export function normalizeDays(raw: unknown): WorkDay[] {
  const arr = Array.isArray(raw) ? raw : [];
  return DEFAULT_DAYS.map((def, i) => {
    const d = (arr[i] ?? {}) as Partial<WorkDay>;
    return {
      on: typeof d.on === "boolean" ? d.on : def.on,
      start: typeof d.start === "string" && HHMM.test(d.start) ? d.start : def.start,
      end: typeof d.end === "string" && HHMM.test(d.end) ? d.end : def.end,
    };
  });
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Nombre de blocs qui tiennent dans un créneau libre (la dernière pause peut tomber sur l'événement suivant)
export const blocksIn = (freeMin: number) => (freeMin < BLOCK_WORK ? 0 : Math.floor((freeMin + BLOCK_STEP - BLOCK_WORK) / BLOCK_STEP));

export type BusyEvent = { start: string; end: string; allDay: boolean; calKey?: string };

// Blocs disponibles un jour donné ("YYYY-MM-DD", heure locale)
// Pause déjeuner : comptée comme un créneau occupé, tous les jours travaillés
export function withLunch(dayKey: string, events: BusyEvent[], cfg: BlockConfig): BusyEvent[] {
  const l = (cfg.offs ?? DEFAULT_OFFS).lunch ?? DEFAULT_OFFS.lunch!;
  if (!l.min) return events;
  const [y, m, d] = dayKey.split("-").map(Number);
  const s = new Date(y, m - 1, d, Number(l.start.slice(0, 2)), Number(l.start.slice(3)));
  return [...events, { start: s.toISOString(), end: new Date(s.getTime() + l.min * 60000).toISOString(), allDay: false }];
}

export function freeBlocks(dayKey: string, rawEvents: BusyEvent[], cfg: BlockConfig): number {
  const events = withLunch(dayKey, rawEvents, cfg);
  const [y, m, d] = dayKey.split("-").map(Number);
  const day = workWindow(dayKey, cfg);
  if (!day?.on) return 0;
  const base = new Date(y, m - 1, d).getTime();
  const from = base + minutes(day.start) * 60000;
  const to = base + minutes(day.end) * 60000;
  if (to <= from) return 0;

  // Créneaux occupés pendant les horaires de travail (les journées entières ne bloquent rien)
  const busy = events
    .filter((e) => !e.allDay && !(e.calKey && cfg.skipCals.includes(e.calKey)))
    .map((e) => [Math.max(from, Date.parse(e.start)), Math.min(to, Date.parse(e.end))] as [number, number])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);

  let total = 0, cur = from;
  for (const [s, e] of busy) {
    if (s > cur) total += blocksIn((s - cur) / 60000);
    cur = Math.max(cur, e);
  }
  if (to > cur) total += blocksIn((to - cur) / 60000);
  // Réserve stream : 1 bloc par heure de live (50 min + 10 min de pause = 1 h)
  const reserve = streamReserve(dayKey, events, cfg).minutes;
  return Math.max(0, total - Math.ceil(reserve / BLOCK_STEP));
}

// Taille d'une tâche en blocs, par quart de bloc (rangée dans ses propriétés, 1 par défaut)
export const BLOCKS_PROP = "__blocks";
export function taskBlocks(props: string | Record<string, unknown> | undefined): number {
  let p: Record<string, unknown> = {};
  if (typeof props === "string") { try { p = JSON.parse(props || "{}"); } catch { p = {}; } } else if (props) p = props;
  const n = Number(p[BLOCKS_PROP]);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 4) / 4 : 1;
}

// Durée totale d'une tâche : la somme de ses sous-tâches si elles ont une durée, sinon la sienne
export const roundQuarter = (n: number) => Math.max(0, Math.round(n * 4) / 4);
export function subsBlocks(subtasks: string | { blocks?: number }[] | undefined): number {
  let subs: { blocks?: number }[] = [];
  if (typeof subtasks === "string") { try { subs = JSON.parse(subtasks || "[]"); } catch { subs = []; } } else if (subtasks) subs = subtasks;
  return roundQuarter(subs.reduce((n, s) => n + (Number(s.blocks) > 0 ? Number(s.blocks) : 0), 0));
}
export function totalBlocks(t: { props?: string; subtasks?: string }): number {
  const fromSubs = subsBlocks(t.subtasks);
  return fromSubs > 0 ? fromSubs : taskBlocks(t.props);
}

// 1.5 -> "1,5"
export const fmtBlocks = (n: number) => String(n).replace(".", ",");

// Durée de travail : 0,25 bloc -> "13 min", 0,5 -> "25 min", 2 blocs -> "1 h 40"
export function workTime(n: number) {
  const min = Math.round(n * 50);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

// ── Estimation de fin d'un projet ──
// Répartition jour par jour d'une tâche calée sur le planning : { "YYYY-MM-DD": blocs }
export const ALLOC_PROP = "__alloc";
export function taskAlloc(props: string | undefined): Record<string, number> | null {
  try {
    const a = JSON.parse(props || "{}")[ALLOC_PROP];
    return a && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, number>) : null;
  } catch { return null; }
}

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKeyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nextDay = (k: string) => { const [y, m, d] = k.split("-").map(Number); return dayKeyOf(new Date(y, m - 1, d + 1)); };
const isWorkDay = (k: string, cfg: BlockConfig) => workWindow(k, cfg).on;

export type Estimate = {
  alloc: Record<string, number>; // blocs pris chaque jour
  first: string | null; last: string | null; // premier / dernier jour de travail sur le projet
  client: string | null; // date à annoncer au client (dernier jour + marge en jours travaillés)
  workDays: number;
  complete: boolean; // false si ça ne tient pas dans l'horizon calculé
};

// Remplit les blocs libres jour après jour à partir de `start`, en laissant la place aux tâches déjà prévues.
// share : part du temps libre consacrée au projet (0,25 à 1). margin : jours travaillés ajoutés pour le client.
export function estimateFinish(opts: {
  total: number; start: string; events: BusyEvent[]; cfg: BlockConfig;
  usedOn: (k: string) => number; share: number; margin: number; horizon?: number;
  items?: number[]; // durées des sous-tâches, dans l'ordre (sinon la tâche entière)
}): Estimate {
  const { total, events, cfg, usedOn, share, margin } = opts;
  const alloc: Record<string, number> = {};
  // Découpage auto : un élément de plus d'un bloc peut être coupé en morceaux d'au moins 1 bloc (reste compris).
  // Un élément de moins d'un bloc est indivisible.
  const queue = (opts.items?.filter((x) => x > 0).length ? opts.items.filter((x) => x > 0) : [total]).map(roundQuarter);
  let left = roundQuarter(queue.reduce((a, b) => a + b, 0)), k = opts.start, first: string | null = null, last: string | null = null;
  for (let i = 0; i < (opts.horizon ?? 180) && left > 0; i++, k = nextDay(k)) {
    let room = Math.floor(Math.max(0, freeBlocks(k, events, cfg) - usedOn(k)) * share * 4) / 4, take = 0;
    while (queue.length && room > 0) {
      const q = queue[0];
      let piece = Math.min(q, room);
      if (piece < q) {
        if (q < 1) break; // indivisible
        if (q - piece < 1) piece = roundQuarter(q - 1); // garder un reste d'au moins 1 bloc
        if (piece < 1) break;
      }
      take += piece; room = roundQuarter(room - piece); queue[0] = roundQuarter(queue[0] - piece);
      if (queue[0] <= 0) queue.shift();
    }
    take = roundQuarter(take);
    if (take <= 0) continue;
    alloc[k] = take;
    left = roundQuarter(left - take);
    first ??= k;
    last = k;
  }
  let client = last;
  if (client) for (let n = 0; n < margin; ) { client = nextDay(client); if (isWorkDay(client, cfg)) n++; }
  return { alloc, first, last, client, workDays: Object.keys(alloc).length, complete: left <= 0 };
}

// ── Délais d'un projet calé avec « Estimer la fin » ──
export const DEADLINE_PROP = "__deadline";
export type Deadline = { plan: string; client: string; share: number };
export function taskDeadline(props: string | undefined): Deadline | null {
  try { const d = JSON.parse(props || "{}")[DEADLINE_PROP]; return d && typeof d.plan === "string" && typeof d.client === "string" ? { plan: d.plan, client: d.client, share: Number(d.share) || 1 } : null; } catch { return null; }
}
// ok : fini avant ta fin prévue · marge : après, mais avant le délai client · retard : délai client dépassé
export type ProjectState = "ok" | "marge" | "retard";
export const projectState = (last: string | null, d: Deadline): ProjectState => (!last || last > d.client ? "retard" : last > d.plan ? "marge" : "ok");
// Jours de sécurité restants (jours travaillés entre la nouvelle fin et le délai client)
export function marginLeft(last: string, client: string, cfg: BlockConfig): number {
  let n = 0; for (let k = nextDay(last); k <= client; k = nextDay(k)) if (isWorkDay(k, cfg)) n++; return n;
}

// ── Placer une tâche dans sa journée ──
// Durée réelle de n blocs : 50 min de travail par bloc, 10 min de pause entre deux blocs (pas après le dernier)
export const blocksMinutes = (n: number) => (n <= 0 ? 0 : Math.round(n * BLOCK_WORK + (Math.ceil(n) - 1) * (BLOCK_STEP - BLOCK_WORK)));
const toHHMM = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

// Premier créneau libre du jour pour une tâche de `minutes`, à partir du début des horaires de travail.
// busy : créneaux déjà pris en minutes depuis minuit (événements, tâches à horaire). La réserve stream sans horaire
// est gardée en fin de journée. notBefore : pour aujourd'hui, pas de créneau dans le passé.
export function findSlot(dayKey: string, minutes: number, rawEvents: BusyEvent[], taskBusy: [number, number][], cfg: BlockConfig, notBefore = 0):
  { start: string; end: string } | { error: string } {
  const [y, m, d] = dayKey.split("-").map(Number);
  const events = withLunch(dayKey, rawEvents, cfg);
  const day = workWindow(dayKey, cfg);
  if (!day.on) return { error: "Ce jour est off ou en repos dans tes horaires de travail." };
  let from = Math.max(Number(day.start.slice(0, 2)) * 60 + Number(day.start.slice(3)), Math.ceil(notBefore / 5) * 5);
  let to = Number(day.end.slice(0, 2)) * 60 + Number(day.end.slice(3));
  to -= streamReserve(dayKey, events, cfg).minutes; // le live non calé se garde pour la fin de journée
  const base = new Date(y, m - 1, d).getTime();
  const busy = [
    ...events
      // Tous les événements bloquent le placement, même ceux des agendas qui « ne comptent pas » dans les blocs :
      // on ne pose jamais une tâche par-dessus un RDV.
      .filter((e) => !e.allDay)
      .map((e) => [(Date.parse(e.start) - base) / 60000, (Date.parse(e.end) - base) / 60000] as [number, number]),
    ...taskBusy,
  ].filter(([s, e]) => e > from && s < to).sort((a, b) => a[0] - b[0]);
  for (const [s, e] of busy) {
    if (s - from >= minutes) break;
    from = Math.max(from, Math.ceil(e / 5) * 5);
  }
  if (to - from < minutes) return { error: "Plus de créneau libre assez long ce jour-là." };
  // Garde-fou : le créneau trouvé ne doit toucher aucun créneau occupé
  if (busy.some(([s, e]) => s < from + minutes && e > from)) return { error: "Plus de créneau libre assez long ce jour-là." };
  return { start: toHHMM(from), end: toHHMM(from + minutes) };
}

// Prochains créneaux libres pour une tâche de `minutes`, jour après jour à partir de `fromDay`.
// Jamais par-dessus un RDV ou une tâche déjà placée ; au plus `perDay` propositions par jour.
export function nextFreeSlots(opts: {
  fromDay: string; minutes: number; events: BusyEvent[]; cfg: BlockConfig;
  taskBusy: (dayKey: string) => [number, number][]; notBefore: (dayKey: string) => number;
  count?: number; perDay?: number; horizon?: number;
}): { day: string; start: string; end: string }[] {
  const out: { day: string; start: string; end: string }[] = [];
  const { minutes: min, count = 6, perDay = 2, horizon = 30 } = opts;
  if (min <= 0) return out;
  let k = opts.fromDay;
  for (let i = 0; i < horizon && out.length < count; i++, k = nextDay(k)) {
    const busy = [...opts.taskBusy(k)];
    for (let n = 0; n < perDay && out.length < count; n++) {
      const s = findSlot(k, min, opts.events, busy, opts.cfg, opts.notBefore(k));
      if ("error" in s) break;
      out.push({ day: k, ...s });
      busy.push([Number(s.start.slice(0, 2)) * 60 + Number(s.start.slice(3)), Number(s.end.slice(0, 2)) * 60 + Number(s.end.slice(3)) + 10]);
    }
  }
  return out;
}
