"use client";
import { useEffect, useRef } from "react";

// Comme setInterval, mais en pause quand l'onglet est caché (économise le CPU serveur).
// Relance immédiatement fn quand l'onglet redevient visible.
export function useVisibleInterval(fn: () => void, ms: number, deps: unknown[] = []) {
  const cb = useRef(fn);
  cb.current = fn;
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | undefined;
    const start = () => { if (!t) t = setInterval(() => cb.current(), ms); };
    const stop = () => { if (t) { clearInterval(t); t = undefined; } };
    const onVis = () => { if (document.hidden) stop(); else { cb.current(); start(); } };
    cb.current();
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVis);
    return () => { stop(); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, ...deps]);
}
