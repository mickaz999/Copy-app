// Règles de répétition des tâches, partagées entre le serveur et l'app
export const REPEATS: Record<string, string> = {
  "": "Jamais",
  daily: "Tous les jours",
  every2days: "Tous les 2 jours",
  every3days: "Tous les 3 jours",
  weekdays: "En semaine (lun-ven)",
  weekly: "Chaque semaine",
  biweekly: "Toutes les 2 semaines",
  monthly: "Chaque mois",
};

const addDaysISO = (iso: string, n: number) => {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Prochaine date (YYYY-MM-DD) après `iso` selon la règle
export function nextDate(iso: string, rule: string): string | null {
  switch (rule) {
    case "daily": return addDaysISO(iso, 1);
    case "every2days": return addDaysISO(iso, 2);
    case "every3days": return addDaysISO(iso, 3);
    case "weekly": return addDaysISO(iso, 7);
    case "biweekly": return addDaysISO(iso, 14);
    case "weekdays": {
      let d = addDaysISO(iso, 1);
      while ([0, 6].includes(new Date(d + "T12:00:00Z").getUTCDay())) d = addDaysISO(d, 1);
      return d;
    }
    case "monthly": {
      const [y, m, day] = iso.slice(0, 10).split("-").map(Number);
      // Garde le même jour du mois, ou le dernier jour si le mois est plus court
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
    }
    default: return null;
  }
}

export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);
export { addDaysISO };

// ── Répétition : fenêtre à placer, tâche faite à l'avance ──
// __window : jours entre lesquels la tâche se place librement (gardés quand elle est calée sur un jour précis)
// __advance : tâche avancée à cause d'une absence ; `for` = le jour où elle était prévue (+ son horaire d'origine)
// __skip : occurrences à venir déjà sorties de la série (faites à l'avance)
export const WINDOW_PROP = "__window", ADVANCE_PROP = "__advance", SKIP_PROP = "__skip";
export type RepeatWindow = { start: string; end: string };
export type Advance = { for: string; end?: string; startTime?: string; endTime?: string };
type Dated = { date: string | null; endDate: string | null; props: string; repeat: string; repeatUntil: string | null };

const parseProps = (s: string | undefined): Record<string, any> => { try { return JSON.parse(s || "{}") ?? {}; } catch { return {}; } };
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function windowOf(props: string | undefined): RepeatWindow | null {
  const w = parseProps(props)[WINDOW_PROP];
  return w && isDay(w.start) && isDay(w.end) && w.end >= w.start ? w : null;
}
export function advanceOf(props: string | undefined): Advance | null {
  const a = parseProps(props)[ADVANCE_PROP];
  return a && isDay(a.for) ? a : null;
}
export const skipsOf = (props: string | undefined): string[] => {
  const s = parseProps(props)[SKIP_PROP];
  return Array.isArray(s) ? s.filter(isDay) : [];
};
// Jour d'où repart la série (le jour prévu, pas celui où la tâche a été calée) et durée de chaque occurrence en jours
export function seriesOf(t: Pick<Dated, "date" | "endDate" | "props">): { start: string; span: number } | null {
  const w = windowOf(t.props), a = advanceOf(t.props);
  if (w) return { start: w.start, span: daysBetween(w.start, w.end) };
  if (a) return { start: a.for, span: a.end ? Math.max(0, daysBetween(a.for, a.end)) : 0 };
  if (!t.date) return null;
  return { start: t.date.slice(0, 10), span: t.endDate ? Math.max(0, daysBetween(t.date, t.endDate)) : 0 };
}
// Prochaines occurrences jusqu'à `until` inclus, sans celles déjà faites à l'avance
export function upcoming(t: Dated, until: string, max = 400): string[] {
  const s = seriesOf(t), out: string[] = [];
  if (!s || !t.repeat) return out;
  const stop = t.repeatUntil?.slice(0, 10), skip = new Set(skipsOf(t.props));
  let d = nextDate(s.start, t.repeat);
  for (let i = 0; d && d <= until && i < 400 && out.length < max; i++) {
    if (stop && d > stop) break;
    if (!skip.has(d)) out.push(d);
    d = nextDate(d, t.repeat);
  }
  return out;
}
