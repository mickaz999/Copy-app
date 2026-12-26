"use client";
import { useEffect, useRef, useState } from "react";
import { BUSY_EVENT } from "@/lib/api";

// Retour immédiat : une barre fine en haut de l'écran dès qu'un enregistrement part (moins de 0,4 s)
export default function BusyBar() {
  const [on, setOn] = useState(false);
  const n = useRef(0);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const hit = (e: Event) => {
      n.current = Math.max(0, n.current + (e as CustomEvent<number>).detail);
      clearTimeout(t);
      // Rien sous 120 ms (évite un clignotement) ; petite marge à la fin pour que la barre soit vue
      t = setTimeout(() => setOn(n.current > 0), n.current > 0 ? 120 : 250);
    };
    window.addEventListener(BUSY_EVENT, hit);
    return () => { clearTimeout(t); window.removeEventListener(BUSY_EVENT, hit); };
  }, []);
  return <div className={`busy-bar ${on ? "on" : ""}`} role="status" aria-label={on ? "Enregistrement en cours" : undefined}><i /></div>;
}
