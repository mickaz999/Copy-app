import { cookies, headers } from "next/headers";
import { PUBLIC_URL } from "@/lib/site";

// Navigateurs intégrés des réseaux (Instagram, Facebook, Messenger, Threads, TikTok, Snapchat…), reconnus à leur signature.
// WhatsApp et Telegram ne se signalent pas toujours : impossible de les reconnaître à coup sûr.
const APPS = /Instagram|Barcelona|FBAN|FBAV|FB_IAB|Snapchat|TikTok|musical_ly|BytedanceWebview|trill_|LinkedInApp|Pinterest\/|Twitter for|TwitterAndroid|WhatsApp\/|Line\/|MicroMessenger/i;
export type Phone = "ios" | "android";
export type Exit = { phone: Phone; handoff: string };

// Instagram et Threads sur iPhone bloquent « x-safari-https » : on passe par leur propre lien de sortie (non documenté).
// L'appli demande une confirmation, puis ouvre le navigateur. `path` = adresse de la page, ex. /l/<jeton>
export function inAppExit(path: string): Exit | null {
  const phone = inAppPhone();
  if (!phone) return null;
  const ua = headers().get("user-agent") ?? "";
  const scheme = phone !== "ios" ? "" : /Barcelona/i.test(ua) ? "barcelona" : /Instagram/i.test(ua) ? "instagram" : "";
  return { phone, handoff: scheme && `${scheme}://extbrowser/?url=${encodeURIComponent(PUBLIC_URL + path)}` };
}

// Téléphone à faire sortir vers son vrai navigateur, ou null si la page peut s'afficher normalement
function inAppPhone(): Phone | null {
  if (cookies().get("inapp-ok")) return null;
  const ua = headers().get("user-agent") ?? "";
  if (/android/i.test(ua)) return APPS.test(ua) || /; wv\)/.test(ua) ? "android" : null;
  if (/iphone|ipad|ipod/i.test(ua)) return APPS.test(ua) ? "ios" : null;
  return null;
}
