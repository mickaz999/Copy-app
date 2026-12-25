"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, Copy, MoreHorizontal } from "lucide-react";
import Logo from "@/components/Logo";
import type { Exit, Phone } from "@/lib/inApp";

// Lien vers le vrai navigateur : Instagram / Threads sur iPhone (« handoff », voir lib/inApp.ts), sinon Safari (« x-safari-https », iOS 17+) ou navigateur par défaut d'Android (« intent »).
// Pas d'adresse de secours dans l'intent : elle rechargerait cette page en boucle dans l'appli.
function outside(phone: Phone) {
  const { href, host, pathname, search, protocol } = window.location;
  return phone === "ios"
    ? `x-safari-${href}`
    : `intent://${host}${pathname}${search}#Intent;scheme=${protocol.slice(0, -1)};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;
}

// Page ouverte dans Instagram & co : sortie automatique, et un bouton si l'appli la bloque
export default function OpenOutside({ phone, handoff, children }: Exit & { children: React.ReactNode }) {
  const [stay, setStay] = useState(false);
  const [link, setLink] = useState(handoff);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (handoff) return; // sortie lancée par la balise meta plus bas
    const to = outside(phone);
    setLink(to);
    const ios = Number(navigator.userAgent.match(/OS (\d+)_/)?.[1] ?? 0);
    if (phone === "android" || ios >= 17) window.location.href = to;
  }, [phone, handoff]);

  async function copy() {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); }
    catch { window.prompt("Copie ce lien :", window.location.href); }
  }
  function here() {
    document.cookie = "inapp-ok=1; path=/; max-age=600; samesite=lax";
    setStay(true);
  }

  if (stay) return <>{children}</>;
  return (
    <div className="rdv liv-dark-solo"><div className="rdv-card out-card">
      {/* Instagram ignore une sortie lancée par script : il faut cette balise, lue au chargement */}
      {handoff && <meta httpEquiv="refresh" content={`0;url=${handoff}`} />}
      <Logo />
      <h1>Ouvre la page dans ton navigateur</h1>
      <p className="muted">Les vidéos et les téléchargements marchent mal depuis cette appli.</p>
      <a className="out-btn" href={link || undefined}>Ouvrir dans mon navigateur <ArrowUpRight size={18} /></a>
      <div className="out-steps">
        <b>Le bouton ne fait rien ?</b>
        <ol>
          <li>Touche <MoreHorizontal size={18} aria-label="les trois points" /> en haut à droite de l&apos;écran.</li>
          <li>Choisis l&apos;option pour ouvrir dans le navigateur.</li>
        </ol>
      </div>
      <button className="ghost" onClick={copy}><Copy size={16} /> {copied ? "Lien copié" : "Copier le lien"}</button>
      <button className="ghost out-stay" onClick={here}>Continuer ici quand même</button>
    </div></div>
  );
}
