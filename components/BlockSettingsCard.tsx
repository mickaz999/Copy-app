"use client";
import { useEffect, useRef, useState } from "react";
import { Timer } from "lucide-react";
import { api } from "@/lib/api";
import { DAY_NAMES, DEFAULT_DAYS, DEFAULT_OFFS, DEFAULT_STREAM, freeBlocks, type BlockConfig, type StreamConfig, type WorkDay } from "@/lib/blocks";

// Durées proposées pour le stream (minutes)
export const STREAM_CHOICES = [0, 60, 90, 120, 150, 180, 210, 240, 300, 360, 420, 480];
export const fmtStream = (m: number) => (!m ? "pas de stream" : m % 60 ? `${Math.floor(m / 60)} h 30` : `${m / 60} h`);

type CalItem = { id: string; name: string; color: string };

// Réglages des blocs de travail : horaires par jour + agendas qui comptent
export default function BlockSettingsCard() {
  const [cfg, setCfg] = useState<BlockConfig | null>(null);
  const [cals, setCals] = useState<CalItem[]>([]);
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    api<BlockConfig>("blocks").then(setCfg).catch(() => setCfg({ days: DEFAULT_DAYS, skipCals: [], stream: DEFAULT_STREAM }));
    Promise.all([
      api<CalItem[]>("calendars").catch(() => [] as CalItem[]),
      api<{ accounts: { calendars: (CalItem & { visible: boolean })[] }[] }>("google/calendars").then((r) => r.accounts.flatMap((a) => a.calendars.filter((c) => c.visible))).catch(() => [] as CalItem[]),
    ]).then(([ical, google]) => setCals([...google, ...ical].map((c) => ({ id: c.id, name: c.name, color: c.color }))));
  }, []);

  // Enregistre peu après la dernière modif
  function update(next: BlockConfig) {
    setCfg(next);
    setSaved(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => api("blocks", "POST", next).then(() => setSaved(true)).catch(() => {}), 500);
  }
  const setDay = (i: number, p: Partial<WorkDay>) => cfg && update({ ...cfg, days: cfg.days.map((d, j) => (j === i ? { ...d, ...p } : d)) });
  const toggleCal = (id: string, counts: boolean) =>
    cfg && update({ ...cfg, skipCals: counts ? cfg.skipCals.filter((x) => x !== id) : [...cfg.skipCals, id] });

  const stream: StreamConfig = cfg?.stream ?? DEFAULT_STREAM;
  const setStream = (p: Partial<StreamConfig>) => cfg && update({ ...cfg, stream: { ...stream, ...p } });
  if (!cfg) return null;
  // Blocs d'une journée de ce type sans aucun événement (repère)
  const max = (d: WorkDay, i: number) => {
    const ref = new Date(2026, 0, 5 + i); // 5 janvier 2026 = un lundi
    const key = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}-${String(ref.getDate()).padStart(2, "0")}`;
    return freeBlocks(key, [], { days: cfg.days.map((x, j) => (j === i ? d : { ...x, on: false })), skipCals: [] });
  };

  return (
    <section className="settings-card">
      <div className="sc-head"><Timer size={18} /> <h3>Blocs de travail</h3>{saved && <span className="muted small" style={{ marginLeft: "auto" }}>Enregistré</span>}</div>
      <p className="muted">Chaque jour, le temps libre entre tes événements est découpé en blocs de 50 min de travail + 10 min de pause. Le Planning t&apos;affiche combien de blocs il reste pour tes tâches.</p>

      <div className="blk-days">
        {cfg.days.map((d, i) => (
          <div key={i} className={`blk-day ${d.on ? "" : "off"}`}>
            <label className="blk-switch">
              <input type="checkbox" role="switch" checked={d.on} onChange={(e) => setDay(i, { on: e.target.checked })} />
              <span className="blk-knob" />
              <b>{DAY_NAMES[i]}</b>
            </label>
            {d.on ? (
              <span className="blk-hours">
                <input type="time" value={d.start} onChange={(e) => e.target.value && setDay(i, { start: e.target.value })} aria-label={`Début ${DAY_NAMES[i]}`} />
                <span className="muted">à</span>
                <input type="time" value={d.end} onChange={(e) => e.target.value && setDay(i, { end: e.target.value })} aria-label={`Fin ${DAY_NAMES[i]}`} />
                <span className="muted small blk-max">{max(d, i)} blocs max</span>
              </span>
            ) : <span className="muted small">Repos</span>}
          </div>
        ))}
      </div>

      <h4 className="blk-sub">Pause déjeuner</h4>
      <div className="row">
        <label className="blk-field">À partir de
          <input type="time" value={(cfg?.offs ?? DEFAULT_OFFS).lunch?.start ?? "12:00"} onChange={(e) => cfg && e.target.value && update({ ...cfg, offs: { ...(cfg.offs ?? DEFAULT_OFFS), lunch: { min: 60, ...(cfg.offs ?? DEFAULT_OFFS).lunch, start: e.target.value } } })} />
        </label>
        <label className="blk-field">Durée
          <select value={(cfg?.offs ?? DEFAULT_OFFS).lunch?.min ?? 60} onChange={(e) => cfg && update({ ...cfg, offs: { ...(cfg.offs ?? DEFAULT_OFFS), lunch: { start: "12:00", ...(cfg.offs ?? DEFAULT_OFFS).lunch, min: Number(e.target.value) } } })}>
            {[0, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m ? (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}` : `${m} min`) : "pas de pause"}</option>)}
          </select>
        </label>
      </div>

      <h4 className="blk-sub">Demi-journées off</h4>
      <p className="muted small">Tu les poses jour par jour dans le Planning (clic sur le compteur d&apos;un jour). L&apos;app vérifie avant que ça ne fait rater aucun délai client.</p>
      <div className="row">
        <label className="blk-field">Coupure de la journée
          <input type="time" value={(cfg?.offs ?? DEFAULT_OFFS).midday} onChange={(e) => cfg && e.target.value && update({ ...cfg, offs: { ...(cfg.offs ?? DEFAULT_OFFS), midday: e.target.value } })} />
        </label>
        <label className="blk-field">Objectif par semaine
          <select value={(cfg?.offs ?? DEFAULT_OFFS).target} onChange={(e) => cfg && update({ ...cfg, offs: { ...(cfg.offs ?? DEFAULT_OFFS), target: Number(e.target.value) } })}>
            {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n ? `${n} demi-journée${n > 1 ? "s" : ""}` : "pas d'objectif"}</option>)}
          </select>
        </label>
      </div>

      <h4 className="blk-sub">Stream</h4>
      <p className="muted small">Temps de live retiré de la journée, quelle que soit l&apos;heure (1 h = 1 bloc). Si un live est déjà calé dans l&apos;agenda des streams ce jour-là, c&apos;est le vrai créneau qui compte. Pour un jour précis (pas de stream, stream plus court…), clique sur le compteur du jour dans le Planning.</p>
      <label className="field-line">Agenda des streams
        <select value={stream.cal || "none"} onChange={(e) => setStream({ cal: e.target.value })}>
          <option value="none">Aucun</option>
          {cals.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <div className="blk-days">
        {DAY_NAMES.map((name, i) => (
          <div key={i} className="blk-day">
            <b>{name}</b>
            <select value={stream.days[i]} onChange={(e) => setStream({ days: stream.days.map((v, j) => (j === i ? Number(e.target.value) : v)) })} aria-label={`Stream ${name}`}>
              {STREAM_CHOICES.map((m) => <option key={m} value={m}>{fmtStream(m)}</option>)}
            </select>
          </div>
        ))}
      </div>

      <h4 className="blk-sub">Agendas qui comptent dans les blocs</h4>
      <p className="muted small">Désactivé : les événements de cet agenda ne prennent pas de place sur tes blocs. Les événements sur la journée entière ne comptent jamais.</p>
      {!cals.length && <p className="muted small">Aucun agenda connecté.</p>}
      <div className="blk-cals">
        {cals.map((c) => {
          const counts = !cfg.skipCals.includes(c.id);
          return (
            <label key={c.id} className="blk-switch blk-cal">
              <input type="checkbox" role="switch" checked={counts} onChange={(e) => toggleCal(c.id, e.target.checked)} />
              <span className="blk-knob" />
              <i style={{ background: c.color }} />
              <span className="blk-cal-name">{c.name}</span>
              <span className="muted small">{counts ? "compte" : "ne compte pas"}</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}
