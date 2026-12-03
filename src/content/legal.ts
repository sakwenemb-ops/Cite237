/**
 * Terms of use and privacy policy (DECISIONS 025). Written for Cameroon (Law No. 2024/017 on personal data,
 * Law No. 2010/012 on cybersecurity). ⚠ To be reviewed by a Cameroonian lawyer before launch.
 * {entity} and {email} come from LEGAL_ENTITY / LEGAL_EMAIL on the server.
 */
export type LegalDoc = { title: string; updated: string; intro: string; sections: { h: string; p: string[] }[] };
export const LEGAL_UPDATED = "2026-12-03";

const fr = {
  terms: {
    title: "Conditions d'utilisation",
    updated: "Dernière mise à jour : 3 décembre 2026",
    intro: "Ces conditions s'appliquent à toute personne qui utilise Cite237 (site et application). En créant un compte, vous les acceptez.",
    sections: [
      { h: "1. Ce que fait Cite237", p: [
        "Cite237 est une plateforme d'annonces de logements à louer au Cameroun, exploitée par {entity}. Elle met en relation des chercheurs de logement avec des propriétaires et des agents.",
        "Cite237 n'est pas partie au contrat de location. Cite237 ne reçoit jamais de loyer, de caution ni d'avance : ces sommes se règlent directement entre le locataire et le propriétaire.",
      ] },
      { h: "2. Votre compte", p: [
        "Le compte est lié à un numéro de téléphone camerounais vérifié par SMS. Un compte = une personne. Vous êtes responsable de ce qui est fait depuis votre compte.",
        "Il faut avoir 18 ans ou plus pour créer un compte.",
      ] },
      { h: "3. Publier une annonce", p: [
        "Vous devez être le propriétaire du logement ou avoir son accord écrit pour le proposer. Les informations, le loyer et les photos doivent être exacts et à jour.",
        "Il est interdit d'écrire un numéro de téléphone, un lien WhatsApp ou une adresse e-mail dans le texte ou sur les photos : vos coordonnées sont protégées et partagées par Cite237. Les annonces qui ne respectent pas ces règles peuvent être retenues, refusées ou retirées, et le compte suspendu.",
        "Vous autorisez Cite237 à afficher vos textes et photos sur la plateforme le temps de la publication.",
      ] },
      { h: "4. Prix et paiements", p: [
        "Parcourir les annonces est gratuit. Les services payants (abonnement Contacts, contacts à l'unité, publication d'une annonce, mise à la une, forfaits) sont décrits avec leur prix en FCFA sur la page Tarifs au moment de l'achat.",
        "Les paiements se font par MTN Mobile Money ou Orange Money via notre prestataire de paiement. Aucun abonnement ne se renouvelle automatiquement. Le service acheté est disponible dès la confirmation du paiement ; il n'est donc pas remboursé, sauf si un problème technique de notre part vous a empêché d'en profiter.",
      ] },
      { h: "5. Badges et vérifications", p: [
        "Le badge « Vérifiée » signifie qu'un agent Cite237 a visité le logement à la date indiquée et que les points contrôlés étaient conformes ce jour-là. Le badge « Agent vérifié » signifie que l'identité de l'agent a été contrôlée. Ce ne sont pas des garanties sur l'état futur du logement ni sur le comportement des personnes.",
      ] },
      { h: "6. Prudence", p: [
        "Ne payez jamais de frais de visite. Ne versez jamais de loyer ni de caution avant d'avoir visité le logement, rencontré le propriétaire et signé un contrat. Signalez-nous toute annonce suspecte.",
      ] },
      { h: "7. Ce qui est interdit", p: [
        "Publier une fausse annonce, se faire passer pour quelqu'un d'autre, harceler ou tromper d'autres utilisateurs, collecter les coordonnées à d'autres fins que la location, contourner les protections de la plateforme. Cite237 peut suspendre ou fermer un compte en cas de manquement.",
      ] },
      { h: "8. Responsabilité", p: [
        "Cite237 fait de son mieux pour que le service fonctionne et que les annonces soient fiables, mais ne peut pas garantir l'exactitude de chaque annonce ni l'issue des échanges entre utilisateurs. Dans les limites permises par la loi, la responsabilité de Cite237 est limitée au montant que vous avez payé à Cite237 au cours des 12 derniers mois.",
      ] },
      { h: "9. Fermer votre compte", p: [
        "Vous pouvez supprimer votre compte à tout moment depuis « Mon compte ». Les sommes déjà payées pour des services consommés ne sont pas remboursées.",
      ] },
      { h: "10. Droit applicable et contact", p: [
        "Ces conditions sont soumises au droit camerounais. En cas de litige, une solution amiable sera recherchée en premier ; à défaut, les juridictions de Yaoundé sont compétentes.",
        "Questions et réclamations : {email}.",
      ] },
    ],
  },
  privacy: {
    title: "Politique de confidentialité",
    updated: "Dernière mise à jour : 3 décembre 2026",
    intro: "Cette politique explique quelles données Cite237 utilise, pourquoi, et quels sont vos droits, conformément à la loi n° 2024/017 du 23 décembre 2024 relative à la protection des données à caractère personnel au Cameroun.",
    sections: [
      { h: "1. Responsable", p: ["{entity}, qui exploite Cite237. Contact pour vos données : {email}."] },
      { h: "2. Les données que nous utilisons", p: [
        "Compte : numéro de téléphone, nom, type de compte (chercheur, propriétaire, agent), langue, préférence WhatsApp ou SMS.",
        "Annonces : description du logement, quartier, point de repère, loyer, numéro de contact, photos (les données de localisation des photos sont supprimées).",
        "Agents : photos de la pièce d'identité et selfie, 4 derniers caractères du numéro de la pièce (jamais le numéro complet), nom de l'agence.",
        "Visites et vérifications : rendez-vous, messages envoyés, et pour les vérifications sur place, la position GPS du vérificateur au moment de la visite et ses photos.",
        "Paiements : produit acheté, montant, numéro Mobile Money utilisé, statut. Nous ne voyons jamais votre code secret Mobile Money.",
        "Technique : un seul cookie, nécessaire à la connexion. Pas de publicité, pas de traceurs de tiers. Les journaux d'erreurs ne contiennent pas vos numéros.",
      ] },
      { h: "3. Pourquoi", p: [
        "Faire fonctionner le service (comptes, annonces, contacts, visites, paiements) ; lutter contre la fraude et les fausses annonces ; respecter nos obligations légales et comptables ; vous envoyer les messages liés à vos démarches (codes, confirmations, rappels). Nous ne vendons pas vos données.",
      ] },
      { h: "4. Qui y a accès", p: [
        "Votre numéro de contact n'est montré qu'aux utilisateurs qui ont débloqué votre annonce. Les pièces d'identité ne sont visibles que par vous et l'équipe Cite237.",
        "Prestataires qui nous aident, chacun pour sa partie : paiement Mobile Money (Notch Pay), envoi de SMS, WhatsApp (Meta), hébergement et stockage des photos. Certains peuvent traiter les données hors du Cameroun ; ces transferts se font dans le cadre prévu par la loi.",
      ] },
      { h: "5. Combien de temps", p: [
        "Tant que votre compte est actif. Si vous supprimez votre compte, nous effaçons votre nom, vos annonces, vos photos et vos documents d'identité ; nous gardons seulement les enregistrements de paiement, sans votre numéro complet, pendant la durée légale de conservation des pièces comptables.",
      ] },
      { h: "6. Vos droits", p: [
        "Vous pouvez accéder à vos données, les corriger, vous opposer à certains usages et demander leur effacement. La suppression du compte se fait directement depuis « Mon compte ». Pour toute autre demande : {email}. Vous pouvez aussi saisir l'Autorité de protection des données à caractère personnel.",
      ] },
      { h: "7. Sécurité", p: [
        "Connexion par code SMS, échanges chiffrés (HTTPS), documents d'identité privés, accès de l'équipe limité et journalisé.",
      ] },
      { h: "8. Mineurs", p: ["Cite237 est réservé aux personnes de 18 ans ou plus."] },
      { h: "9. Changements", p: ["Nous vous préviendrons en cas de changement important de cette politique."] },
    ],
  },
} satisfies Record<"terms" | "privacy", LegalDoc>;

const en = {
  terms: {
    title: "Terms of use",
    updated: "Last updated: 3 December 2026",
    intro: "These terms apply to everyone who uses Cite237 (website and app). By creating an account, you accept them.",
    sections: [
      { h: "1. What Cite237 does", p: [
        "Cite237 is a platform for homes to rent in Cameroon, operated by {entity}. It connects house hunters with landlords and agents.",
        "Cite237 is not a party to the rental contract. Cite237 never receives rent, deposits or advances: these are paid directly between tenant and landlord.",
      ] },
      { h: "2. Your account", p: [
        "Your account is linked to a Cameroonian phone number verified by SMS. One account = one person. You are responsible for what is done from your account.",
        "You must be 18 or older to create an account.",
      ] },
      { h: "3. Publishing a listing", p: [
        "You must own the home or have the owner's written consent to offer it. Information, rent and photos must be accurate and up to date.",
        "Phone numbers, WhatsApp links and email addresses are not allowed in the text or on photos: your contact details are protected and shared by Cite237. Listings that break these rules may be held, refused or removed, and the account suspended.",
        "You allow Cite237 to display your texts and photos on the platform while the listing is published.",
      ] },
      { h: "4. Prices and payments", p: [
        "Browsing listings is free. Paid services (Contacts subscription, single contacts, publishing a listing, featuring, plans) are described with their price in FCFA on the Pricing page at the time of purchase.",
        "Payments are made by MTN Mobile Money or Orange Money through our payment provider. Nothing renews automatically. The service you buy is available as soon as the payment is confirmed, so it is not refunded unless a technical problem on our side stopped you from using it.",
      ] },
      { h: "5. Badges and checks", p: [
        "The \"Verified\" badge means a Cite237 agent visited the home on the date shown and the points checked were in order that day. The \"Verified agent\" badge means the agent's identity was checked. They are not guarantees about the home's future condition or anyone's behaviour.",
      ] },
      { h: "6. Be careful", p: [
        "Never pay a viewing fee. Never pay rent or a deposit before visiting the home, meeting the landlord and signing a contract. Report any suspicious listing to us.",
      ] },
      { h: "7. Not allowed", p: [
        "Posting fake listings, pretending to be someone else, harassing or deceiving other users, collecting contact details for anything other than renting, getting around the platform's protections. Cite237 may suspend or close an account that breaks these rules.",
      ] },
      { h: "8. Liability", p: [
        "Cite237 does its best to keep the service running and listings reliable, but cannot guarantee every listing or the outcome of dealings between users. To the extent allowed by law, Cite237's liability is limited to what you paid Cite237 in the last 12 months.",
      ] },
      { h: "9. Closing your account", p: [
        "You can delete your account at any time from \"My account\". Amounts already paid for services used are not refunded.",
      ] },
      { h: "10. Law and contact", p: [
        "These terms are governed by Cameroonian law. Disputes will first be settled amicably if possible; otherwise the courts of Yaoundé have jurisdiction.",
        "Questions and complaints: {email}.",
      ] },
    ],
  },
  privacy: {
    title: "Privacy policy",
    updated: "Last updated: 3 December 2026",
    intro: "This policy explains which data Cite237 uses, why, and your rights, under Law No. 2024/017 of 23 December 2024 on the protection of personal data in Cameroon.",
    sections: [
      { h: "1. Who is responsible", p: ["{entity}, which operates Cite237. Contact about your data: {email}."] },
      { h: "2. The data we use", p: [
        "Account: phone number, name, account type (house hunter, landlord, agent), language, WhatsApp or SMS preference.",
        "Listings: description, neighbourhood, landmark, rent, contact number, photos (photo location data is removed).",
        "Agents: photos of the ID document and a selfie, last 4 characters of the ID number (never the full number), agency name.",
        "Visits and checks: appointments, messages sent, and for on-site checks, the verifier's GPS position at the time of the visit and their photos.",
        "Payments: product, amount, Mobile Money number used, status. We never see your Mobile Money PIN.",
        "Technical: a single cookie, needed to stay logged in. No advertising, no third-party trackers. Error logs don't contain your phone numbers.",
      ] },
      { h: "3. Why", p: [
        "To run the service (accounts, listings, contacts, visits, payments); to fight fraud and fake listings; to meet legal and accounting obligations; to send you messages about what you're doing (codes, confirmations, reminders). We don't sell your data.",
      ] },
      { h: "4. Who can see it", p: [
        "Your contact number is only shown to users who unlocked your listing. ID documents are only visible to you and the Cite237 team.",
        "Providers who help us, each for their part: Mobile Money payments (Notch Pay), SMS delivery, WhatsApp (Meta), hosting and photo storage. Some may process data outside Cameroon; such transfers follow the framework set by law.",
      ] },
      { h: "5. How long", p: [
        "As long as your account is active. If you delete your account, we erase your name, listings, photos and ID documents; we only keep payment records, without your full number, for the legal retention period for accounting records.",
      ] },
      { h: "6. Your rights", p: [
        "You can access your data, correct it, object to some uses and ask for it to be erased. You can delete your account directly from \"My account\". For anything else: {email}. You can also complain to the Personal Data Protection Authority.",
      ] },
      { h: "7. Security", p: [
        "SMS code login, encrypted connections (HTTPS), private ID documents, team access limited and logged.",
      ] },
      { h: "8. Minors", p: ["Cite237 is for people aged 18 or older."] },
      { h: "9. Changes", p: ["We'll tell you about any important change to this policy."] },
    ],
  },
} satisfies Record<"terms" | "privacy", LegalDoc>;

export function legalDoc(locale: "fr" | "en", which: "terms" | "privacy"): LegalDoc {
  const entity = process.env.LEGAL_ENTITY?.trim() || (locale === "en" ? "[company name and registration number to be completed]" : "[raison sociale et RCCM à compléter]");
  const email = process.env.LEGAL_EMAIL?.trim() || (locale === "en" ? "[contact email to be completed]" : "[e-mail de contact à compléter]");
  const doc = (locale === "en" ? en : fr)[which];
  const fill = (s: string) => s.replaceAll("{entity}", entity).replaceAll("{email}", email);
  return { ...doc, intro: fill(doc.intro), sections: doc.sections.map((s) => ({ h: s.h, p: s.p.map(fill) })) };
}
