// Règles de confidentialité (page publique, demandée par Google pour publier la connexion Google de l'app)
export const metadata = { title: "Confidentialité · maderino production" };

export default function Confidentialite() {
  return (
    <main className="content narrow" style={{ maxWidth: 720, margin: "0 auto", padding: "48px 20px", lineHeight: 1.7 }}>
      <div className="eyebrow">maderino production</div>
      <h1 className="title">règles de <span className="accent">confidentialité.</span></h1>

      <p>Cette application est l&apos;outil de gestion interne de maderino production (planning, rendez-vous, livraisons de vidéos, devis et factures). Elle n&apos;est pas destinée au grand public.</p>

      <h3>Données Google</h3>
      <p>Lorsque le compte Google de maderino production est connecté, l&apos;application accède à :</p>
      <ul>
        <li><b>Google Agenda</b> : lire les événements pour afficher le planning et les créneaux libres, créer ou modifier des événements (rendez-vous, créneaux bloqués) ;</li>
        <li><b>Gmail</b> : envoyer les mails de l&apos;application (confirmations, livraisons, devis, factures) depuis l&apos;adresse de maderino production.</li>
      </ul>
      <p>Ces données servent uniquement à faire fonctionner l&apos;application. Elles ne sont ni vendues, ni partagées avec des tiers, ni utilisées à des fins publicitaires. L&apos;utilisation des données reçues des API Google respecte les <a className="link" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">règles d&apos;utilisation des données utilisateur des services API Google</a>, y compris les exigences d&apos;utilisation limitée.</p>

      <h3>Clients</h3>
      <p>Les clients qui prennent rendez-vous, reçoivent une livraison ou un devis fournissent leur nom, leur adresse mail et, le cas échéant, leur téléphone. Ces informations servent uniquement au suivi de leur projet et à la facturation.</p>

      <h3>Conservation et suppression</h3>
      <p>Les données sont conservées le temps nécessaire au suivi des projets et aux obligations comptables. L&apos;accès Google peut être retiré à tout moment depuis la page <a className="link" href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">Sécurité de ton compte Google</a>. Pour toute demande d&apos;accès ou de suppression, écris à maderino production.</p>
    </main>
  );
}
