// Message écrit dans la page Mails : on ne garde que la mise en forme simple (gras, listes, liens)
const KEEP = new Set(["b", "strong", "i", "em", "u", "ul", "ol", "li", "br", "div", "p", "a"]);

export function cleanHtml(raw: string) {
  const s = raw.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|title)\b[\s\S]*?<\/\1\s*>/gi, "");
  let out = "", at = 0;
  const text = (t: string) => t.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  for (const m of Array.from(s.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/gi))) {
    out += text(s.slice(at, m.index));
    at = m.index! + m[0].length;
    const tag = m[2].toLowerCase();
    if (!KEEP.has(tag)) continue;
    if (m[1]) { out += `</${tag}>`; continue; }
    if (tag !== "a") { out += `<${tag}>`; continue; }
    const href = (m[3].match(/\bhref\s*=\s*"([^"]*)"/i)?.[1] ?? "").trim();
    out += /^(https?:\/\/|mailto:|tel:)/i.test(href) ? `<a href="${text(href)}">` : "<a>";
  }
  return out + text(s.slice(at));
}

export const plainText = (html: string) =>
  html.replace(/<(br|\/div|\/p|\/li)>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

// Adresses mail trouvées dans un texte (« Léa <lea@x.fr>, paul@y.fr »), sans doublon
export const findEmails = (t: string) =>
  Array.from(new Set((t.match(/[^\s@<>,;:"'()\[\]]+@[^\s@<>,;:"'()\[\]]+\.[^\s@<>,;:"'()\[\].]{2,}/g) ?? []).map((e) => e.toLowerCase())));

export const MAX_FILES = 15e6; // au-delà, Gmail refuse (25 Mo une fois encodé) ou l'envoi est trop long
