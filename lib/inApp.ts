import { cookies, headers } from "next/headers";

// Navigateurs intégrés des réseaux (Instagram, Facebook, Messenger, Threads, TikTok, Snapchat…), reconnus à leur signature.
// WhatsApp et Telegram ne se signalent pas toujours : impossible de les reconnaître à coup sûr.
const APPS = /Instagram|Barcelona|FBAN|FBAV|FB_IAB|Snapchat|TikTok|musical_ly|BytedanceWebview|trill_|LinkedInApp|Pinterest\/|Twitter for|TwitterAndroid|WhatsApp\/|Line\/|MicroMessenger/i;
export type Phone = "ios" | "android";

// Téléphone à faire sortir vers son vrai navigateur, ou null si la page peut s'afficher normalement
export function inAppPhone(): Phone | null {
  if (cookies().get("inapp-ok")) return null;
  const ua = headers().get("user-agent") ?? "";
  if (/android/i.test(ua)) return APPS.test(ua) || /; wv\)/.test(ua) ? "android" : null;
  if (/iphone|ipad|ipod/i.test(ua)) return APPS.test(ua) ? "ios" : null;
  return null;
}
