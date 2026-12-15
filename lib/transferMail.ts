import { sendGmail } from "@/lib/google";
import { mailAccount } from "@/lib/notify";
import { clientFor, emailsOf, mailHtml } from "@/lib/clients";
import { transferUrl } from "@/lib/site";
import { TRANSFER_HOURS } from "@/lib/transfers";

// Mail « tes fichiers sont prêts » aux mails connus de la fiche client
export async function notifyTransfer(t: { token: string; title: string; client: string }) {
  const acc = await mailAccount();
  if (!acc || !t.client.trim()) return 0;
  const c = await clientFor(t.client);
  const to = c ? emailsOf(c) : [];
  const title = t.title.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));
  const html = mailHtml("Tes fichiers sont prêts", [`Le projet <b>${title}</b> est disponible au téléchargement.`, `<b>Attention : le lien n'est valable que ${TRANSFER_HOURS} h</b>, les fichiers sont supprimés ensuite. Pense à tout télécharger.`], "Télécharger les fichiers", transferUrl(t));
  for (const e of to) await sendGmail(acc.id, e, `Fichiers à télécharger · ${t.title}`, html);
  return to.length;
}
