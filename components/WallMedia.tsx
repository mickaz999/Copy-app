"use client";
import { memo, useEffect, useRef, useState } from "react";
import { CheckCircle2, ImageOff, Play } from "lucide-react";
import { makePhotoThumb, makeVideoThumb } from "@/lib/photoThumb";

// Téléphone / tablette : peu de mémoire, la page plante si elle affiche plusieurs originaux ou vidéos à la fois
export const isPhone = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
// Fichiers sans aperçu léger (photo ou vidéo) : image fabriquée sur l'appareil, une seule à la fois
let queue: Promise<unknown> = Promise.resolve();
const shrink = (src: string, video: boolean, signal: AbortSignal) => {
  const job = queue.then(async () => {
    if (signal.aborted) return null;
    if (video) { const b = await makeVideoThumb(src, 8000, signal); if (!b) throw new Error("vidéo"); return URL.createObjectURL(b); }
    const r = await fetch(src, { signal });
    if (!r.ok) throw new Error("photo");
    const b = await makePhotoThumb(await r.blob());
    if (!b) throw new Error("photo");
    return URL.createObjectURL(b);
  });
  queue = job.catch(() => {});
  return job;
};

const SLOW = 10_000;
export type WallState = "load" | "slow" | "ok" | "err";

// Vignette de la galerie : chargée à l'approche de l'écran, avec un état visible (en cours, lent, en échec)
export default function WallMedia({ src: origin, video, heavy = false, paused = false, onSmall, onSize, onState }: { src: string; video: boolean; heavy?: boolean; paused?: boolean; onSmall?: (url: string) => void; onSize: (w: number, h: number) => void; onState: (s: WallState) => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const [light] = useState(() => heavy && isPhone()); // aperçu à fabriquer avant affichage
  const [small, setSmall] = useState("");
  const src = light ? small : origin;
  const [seen, setNear] = useState(false);
  // Fichier ouvert en grand : les vignettes pas encore arrivées s'arrêtent, toute la connexion va à ce qu'on regarde
  const near = seen && !paused;
  const [state, setState] = useState<WallState>(origin ? "load" : "ok"); // rien à charger (vidéo illisible dans le navigateur)
  const [tries, setTries] = useState(0);
  const tell = useRef(onState); tell.current = onState;

  useEffect(() => {
    // Téléphone : l'image est retirée dès qu'on s'en éloigne, sinon une galerie de 500 fichiers remplit la mémoire
    const phone = isPhone();
    let seen = false;
    const o = new IntersectionObserver((e) => {
      const on = e[e.length - 1].isIntersecting;
      if (on) { seen = true; setNear(true); if (!phone) o.disconnect(); } else if (seen) { seen = false; setNear(false); }
    }, { rootMargin: "600px 0px" });
    if (box.current) o.observe(box.current);
    return () => o.disconnect();
  }, []);
  // Vignette retirée pendant son chargement : elle ne compte plus dans « Les aperçus se chargent… »
  const told = useRef(false);
  useEffect(() => { if (near || told.current) { told.current = near; tell.current(near ? state : "ok"); } }, [near, state]);
  useEffect(() => {
    if (!near || !light || small || !origin) return;
    let on = true;
    const ctl = new AbortController();
    shrink(origin, video, ctl.signal).then((u) => { if (!u) return; if (!on) { URL.revokeObjectURL(u); return; } setSmall(u); onSmall?.(u); }).catch(() => on && setState(video ? "ok" : "err")); // vidéo : le nom et le bouton lecture suffisent
    return () => { on = false; ctl.abort(); };
  }, [near, light]);
  useEffect(() => {
    if (!near || state !== "load") return;
    // Vidéo sans image d'aperçu : certains téléphones ne la chargent qu'à la lecture, on n'attend pas sans fin
    const t = setTimeout(() => setState(video ? "ok" : "slow"), SLOW);
    return () => clearTimeout(t);
  }, [near, state, video]);
  // Coupure réseau : deux nouveaux essais avant d'afficher l'échec
  const retry = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(retry.current), []);
  const fail = () => { if (tries < 2) retry.current = setTimeout(() => setTries((n) => n + 1), 1500 * (tries + 1)); else setState("err"); };

  return (
    <span ref={box} className={`wm ${state}`}>
      {(near || (seen && state === "ok")) && src && state !== "err" && (video && !light
        ? <video key={tries} src={`${src}#t=1`} muted playsInline preload="metadata" tabIndex={-1} onError={fail} onLoadedMetadata={(e) => { onSize(e.currentTarget.videoWidth, e.currentTarget.videoHeight); setState("ok"); }} />
        : <img key={tries} src={src} alt="" onError={fail} onLoad={(e) => { onSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight); setState("ok"); }} />)}
      {(state === "load" || state === "slow") && <i className="wm-spin" />}
      {state === "err" && <span className="wm-err"><ImageOff size={20} /> Aperçu indisponible</span>}
    </span>
  );
}

type TileFile = { v: number; play: string; thumb: string; name: string; mediaType: string };
export type TileFns = { open: (v: number) => void; small: (v: number, url: string) => void; size: (v: number, w: number, h: number) => void; state: (v: number, s: WallState) => void };

// Une case de la galerie. Mémorisée : lire une vidéo ou passer à la suivante ne redessine pas les 500 autres
export const WallTile = memo(function WallTile({ x, ratio, ok, todo, paused, label, fns }: { x: TileFile; ratio: number; ok: boolean; todo: number; paused: boolean; label: string; fns: TileFns }) {
  const img = x.mediaType.startsWith("image");
  // Vrai aperçu léger, ou vide : une photo envoyée sans aperçu reçoit l'original à la place
  const mini = img && x.thumb === x.play ? "" : x.thumb;
  return (
    <button className="ghost liv-wcard" aria-label={label} style={{ ["--r" as string]: ratio }} onClick={() => fns.open(x.v)}>
      <WallMedia src={mini || x.play} video={!x.thumb && !img} heavy={!mini} paused={paused} onSmall={(u) => fns.small(x.v, u)} onSize={(w, h) => fns.size(x.v, w, h)} onState={(s) => fns.state(x.v, s)} />
      <span className="liv-wshade" />
      {ok && <span className="liv-wok"><CheckCircle2 size={14} /> Validée</span>}
      {todo > 0 && <span className="liv-gtodo">{todo} retour{todo > 1 ? "s" : ""}</span>}
      {!img && <span className="liv-wplay"><Play size={22} fill="#fff" strokeWidth={0} /></span>}
      {!img && !x.thumb && <span className="liv-wtitle">{x.name || label}</span>}
    </button>
  );
});

// Photo ouverte en grand : l'aperçu tout de suite, puis la pleine qualité par-dessus
export function FullPhoto({ src, thumb }: { src: string; thumb: string }) {
  const [st, setSt] = useState<"load" | "ok" | "err">("load");
  const light = !!thumb && thumb !== src;
  return (
    <span className={`fp ${light ? "" : "bare"} ${st}`}>
      {light && st !== "ok" && <img src={thumb} alt="" draggable={false} onContextMenu={(e) => e.preventDefault()} />}
      {st !== "err" && <img className={st === "ok" ? "" : "fp-wait"} src={src} alt="" draggable={false} onContextMenu={(e) => e.preventDefault()} onLoad={() => setSt("ok")} onError={() => setSt("err")} />}
      {st !== "ok" && <span className="fp-tag" role="status">{st === "load" ? <><i className="wm-spin" /> Chargement en pleine qualité…</> : "Pleine qualité indisponible. Vérifie ta connexion, puis rouvre la photo."}</span>}
    </span>
  );
}
