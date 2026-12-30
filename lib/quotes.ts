import { db } from "@/lib/db";
import { Discount, InvoiceData, IBAN_HOLDER, Line, Party, totals } from "@/lib/cii";
import { invoicePdf } from "@/lib/invoicePdf";
import { sendGmail } from "@/lib/google";
import { mailAccount } from "@/lib/notify";
import { invoiceSettings, nextNumber } from "@/lib/invoices";
import { docMailHtml } from "@/lib/mailTemplate";

const parse = <T,>(s: string, d: T): T => { try { return JSON.parse(s) as T; } catch { return d; } };
const day = (d: Date) => d.toISOString().slice(0, 10);

// Numéro de devis par année : D-2026-001…
export async function nextQuoteNumber(date = new Date()) {
  const prefix = `D-${date.getFullYear()}-`;
  const last = await db.quote.findFirst({ where: { number: { startsWith: prefix } }, orderBy: { number: "desc" } });
  return prefix + String(last ? Number(last.number.slice(prefix.length)) + 1 : 1).padStart(3, "0");
}

export async function quoteData(id: string): Promise<InvoiceData> {
  const [q, s] = await Promise.all([db.quote.findUniqueOrThrow({ where: { id } }), invoiceSettings()]);
  return {
    quote: true,
    depositPct: q.depositPct,
    number: q.number,
    date: day(q.date),
    dueDate: day(q.validUntil),
    seller: { name: s.name, siren: s.siren, address: s.address, zip: s.zip, city: s.city, email: s.email, vat: s.vat },
    buyer: parse<Party>(q.buyer, {} as Party),
    lines: parse<Line[]>(q.lines, []),
    vatRate: s.vatRate,
    vatNote: s.vatNote,
    iban: s.iban,
    ibanHolder: IBAN_HOLDER,
    note: q.note,
    discount: q.discount ? parse<Discount | undefined>(q.discount, undefined) : undefined,
    logo: s.logo,
  };
}

export async function quotePdf(id: string) {
  const d = await quoteData(id);
  return { data: d, pdf: await invoicePdf(d) };
}

// Envoie le devis au client (PDF par mail) et le passe en « envoyé »
export async function sendQuote(id: string, opts: { email: boolean }) {
  const q = await db.quote.findUniqueOrThrow({ where: { id } });
  if (q.status === "accepted") throw new Error("Ce devis est déjà validé.");
  const d = await quoteData(id);
  if (!d.lines.length || d.lines.some((l) => !l.label || !(l.qty > 0))) throw new Error("Ajoute au moins une prestation.");
  if (!d.buyer.name) throw new Error("Indique le nom du client.");
  let mailed = false;
  if (opts.email && d.buyer.email) {
    const acc = await mailAccount();
    if (!acc) throw new Error("Aucun compte Gmail connecté pour envoyer le devis.");
    const ttc = totals(d).ttc;
    const pct = d.depositPct ?? 0;
    const dep = (ttc * pct) / 100;
    const money = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
    const until = d.dueDate.split("-").reverse().join("/");
    const first = (d.buyer.name ?? "").trim();
    const html = docMailHtml({
      logo: d.logo,
      eyebrow: `Devis ${d.number}`,
      title: "Ton projet vidéo est prêt à démarrer 🎬",
      intro: [
        `Bonjour${first ? ` ${first.replace(/[<>&]/g, "")}` : ""},`,
        "Merci pour ta confiance et pour notre échange ! Comme promis, voici le devis pour ton projet. On a hâte de s'y mettre avec toi.",
      ],
      amountLabel: "Montant du devis",
      amount: money(ttc),
      rows: [
        ...(pct > 0 ? ([[`Acompte à la validation (${pct} %)`, money(dep)], ["Solde à la livraison", money(ttc - dep)]] as [string, string][]) : []),
        ["Valable jusqu'au", until],
        ...(d.vatRate === 0 ? ([["TVA", "non applicable"]] as [string, string][]) : []),
      ],
      steps: {
        title: "Pour lancer le projet",
        items: [
          "Signe le devis avec la mention <b>« Bon pour accord »</b>",
          "Renvoie-le-nous en réponse à ce mail",
          ...(pct > 0 ? [`Règle l'acompte de <b>${pct} % (${money(dep)})</b> : le devis est validé à réception, et on bloque ta date`] : ["On cale ensemble la date et on lance le projet"]),
        ],
      },
      outro: ["Une question, une envie de modifier quelque chose ? Réponds simplement à ce mail, on ajuste ensemble."],
      signature: "Coralie & Mickaël · Maderino Production",
    });
    await sendGmail(acc.id, d.buyer.email, `Devis ${d.number}`, html, false, "", [{ name: `Devis ${d.number}.pdf`, type: "application/pdf", data: await invoicePdf(d) }]);
    mailed = true;
  }
  await db.quote.update({ where: { id }, data: { status: "sent", sentAt: q.sentAt ?? new Date(), error: "" } });
  return { mailed };
}

// Facture brouillon supprimée : son devis repasse en « envoyé » pour pouvoir être validé à nouveau ou supprimé
// (le devis signé est gardé). Sans id : répare les devis dont la facture n'existe plus.
export async function releaseQuotes(invoiceId?: string) {
  let gone = invoiceId ? [invoiceId] : [];
  if (!invoiceId) {
    const ids = (await db.quote.findMany({ where: { status: "accepted", invoiceId: { not: "" } }, select: { invoiceId: true } })).map((q) => q.invoiceId);
    if (!ids.length) return;
    const alive = new Set((await db.invoice.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((i) => i.id));
    gone = ids.filter((id) => !alive.has(id));
  }
  if (gone.length) await db.quote.updateMany({ where: { invoiceId: { in: gone }, status: "accepted" }, data: { status: "sent", acceptedAt: null, invoiceId: "" } });
}

// Lignes de la facture créée à la validation. Avec un acompte demandé : facture d'acompte du pourcentage prévu.
// Le libellé suit le format de Factures (« Acompte 50 % - … (total … € HT) »), relu par « Faire le solde ».
function invoiceLines(q: { number: string; lines: string; discount: string; depositPct: number }) {
  const pct = q.depositPct;
  if (!(pct > 0 && pct < 100)) return { kind: "standard", lines: q.lines, discount: q.discount };
  const lines = parse<Line[]>(q.lines, []);
  const { ht } = totals({ lines, vatRate: 0, discount: q.discount ? parse<Discount | undefined>(q.discount, undefined) : undefined });
  const what = lines.length === 1 ? lines[0].label : `Devis ${q.number}`;
  const total = ht.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  // Remise déjà comprise dans le total
  return { kind: "deposit", lines: JSON.stringify([{ label: `Acompte ${pct} % - ${what} (total ${total} HT)`, qty: 1, unitPrice: Math.round(ht * pct) / 100 }]), discount: "" };
}

// Devis validé (signé ou non) → facture brouillon (d'acompte si le devis en demande un)
export async function acceptQuote(id: string, file?: { name: string; type: string; data: Buffer }) {
  const q = await db.quote.findUniqueOrThrow({ where: { id } });
  if (q.status === "accepted" && q.invoiceId && (await db.invoice.count({ where: { id: q.invoiceId } }))) return { invoiceId: q.invoiceId };
  const s = await invoiceSettings();
  const date = new Date();
  const inv = await db.invoice.create({
    data: {
      number: await nextNumber(date, "F"),
      date,
      dueDate: new Date(date.getTime() + s.dueDays * 864e5),
      client: parse<Party>(q.buyer, {} as Party).name ?? "",
      buyer: q.buyer,
      ...invoiceLines(q),
      note: q.note || `Selon devis ${q.number}`,
    },
  });
  await db.quote.update({
    where: { id },
    data: { status: "accepted", acceptedAt: date, invoiceId: inv.id, ...(file ? { signed: new Uint8Array(file.data), signedName: file.name, signedType: file.type } : {}) },
  });
  return { invoiceId: inv.id };
}
