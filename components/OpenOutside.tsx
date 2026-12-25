"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, Copy } from "lucide-react";
import Logo from "@/components/Logo";
import type { Phone } from "@/lib/inApp";

// Lien vers le vrai navigateur : Safari (« x-safari-https », iOS 17+) ou navigateur par défaut d'Android (« intent »).
// Pas d'adresse de secours dans l'intent : elle rechargerait cette page en boucle dans l'appli.
function outside(phone: Phone) {
  const { href, host, pathname, search, protocol } = window.location;
  return phone === "ios"
    ? `x-safari-${href}`
    : `intent://${host}${pathname}${search}#Intent;scheme=${protocol.slice(0, -1)};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;
}

// Page ouverte dans Instagram & co : sortie automatique, et un bouton si l'appli la bloque
export default function OpenOutside({ phone, children }: { phone: Phone; children: React.ReactNode }) {
  const [stay, setStay] = useState(false);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const to = outside(phone);
    setLink(to);
    const ios = Number(navigator.userAgent.match(/OS (\d+)_/)?.[1] ?? 0);
    if (phone === "android" || ios >= 17) window.location.href = to;
  }, [phone]);

  async function copy() {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); }
    catch { window.prompt("Copie ce lien :", window.location.href); }
  }
  function here() {
    document.cookie = "inapp-ok=1; path=/; max-age=600; samesite=lax";
    setStay(true);
  }

  if (stay) return <>{children}</>;
  const nav = phone === "ios" ? "Safari" : "ton navigateur";
  return (
    <div className="rdv liv-dark-solo"><div className="rdv-card out-card">
      <Logo />
      <h1>Ouvre la page dans {nav}</h1>
      <p className="muted">Les vidéos et les téléchargements marchent mal depuis cette appli.</p>
      <a className="out-btn" href={link || undefined}>Ouvrir dans {nav} <ArrowUpRight size={18} /></a>
      <p className="muted small">Rien ne se passe ? Touche le menu ••• en haut de l&apos;écran, puis « Ouvrir dans le navigateur ». Tu peux aussi copier le lien et le coller dans {nav}.</p>
      <button className="ghost" onClick={copy}><Copy size={16} /> {copied ? "Lien copié" : "Copier le lien"}</button>
      <button className="ghost out-stay" onClick={here}>Continuer ici quand même</button>
    </div></div>
  );
}
