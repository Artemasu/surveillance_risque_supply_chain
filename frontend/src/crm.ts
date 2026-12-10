// Back-office commercial (comptes équipe) : types et libellés partagés avec src/crm.py.
import type { AgentName } from "./types";

export type Statut = "prospect" | "essai" | "actif" | "suspendu" | "perdu";
export type Offre = "decouverte" | "standard" | "premium" | "sur_mesure";
export type AgentCrm = "medias" | "meteo" | "finance";
export type TypeEchange = "appel" | "rdv" | "email" | "demo" | "note" | "systeme";

export interface ContactCrm { prenom: string; nom: string; email: string; fonction: string; telephone: string }
export interface Identite { societe: string; secteur: string; pays: string; taille: string | null; contact: ContactCrm }
export interface Suivi {
  statut: Statut;
  offre: Offre | null;
  agents: Record<AgentCrm, boolean>;
  montant_annuel: number | null;
  contrat_debut: string | null;
  contrat_fin: string | null;
  origine: string;
  prochaine_action: { date: string | null; texte: string };
  notes: string;
}
export interface ClientCrm extends Identite, Suivi {
  id: string;
  inscrit: boolean;
  cree_le: string | null;
  derniere_connexion: string | null;
  dernier_contact: string | null;
  nb_echanges: number;
  chaine: { maillons: number; liens: number; gabarit: boolean } | null;
  conservation_jusqu_au: string | null;
}
export interface Echange { id: string; date: string; type: TypeEchange; texte: string; auteur: string }
export interface ClientDetail extends ClientCrm {
  journal: Echange[];
  espace?: { consentements: Record<string, unknown> | null; topologie: string | null; scenario: string | null };
}

export const STATUTS: { id: Statut; label: string; aide: string; bg: string; fg: string }[] = [
  { id: "prospect", label: "Prospect", aide: "démarché, sans espace", bg: "#E8F4F5", fg: "#01545D" },
  { id: "essai", label: "Essai", aide: "espace ouvert, essai ou pilote", bg: "#FBF1D0", fg: "#6E5200" },
  { id: "actif", label: "Actif", aide: "sous contrat", bg: "#EEF2DC", fg: "#4A5520" },
  { id: "suspendu", label: "Suspendu", aide: "connexion fermée", bg: "#FFF1F2", fg: "#9F1239" },
  { id: "perdu", label: "Perdu", aide: "refus ou résiliation, connexion fermée", bg: "#F1F5F9", fg: "#475569" },
];
export const statutDe = (s: Statut) => STATUTS.find((x) => x.id === s) ?? STATUTS[0];

export const OFFRES: { id: Offre; label: string }[] = [
  { id: "decouverte", label: "Découverte" },
  { id: "standard", label: "Standard" },
  { id: "premium", label: "Premium" },
  { id: "sur_mesure", label: "Sur mesure" },
];
export const offreLabel = (o: Offre | null) => OFFRES.find((x) => x.id === o)?.label ?? "—";

export const AGENTS_CRM: { id: AgentCrm; agent: AgentName }[] = [
  { id: "medias", agent: "media" },
  { id: "meteo", agent: "weather" },
  { id: "finance", agent: "finance" },
];

export const TYPES_ECHANGE: { id: Exclude<TypeEchange, "systeme">; label: string }[] = [
  { id: "appel", label: "Appel" },
  { id: "rdv", label: "Rendez-vous" },
  { id: "demo", label: "Démo" },
  { id: "email", label: "E-mail" },
  { id: "note", label: "Note" },
];
export const typeEchangeLabel = (t: TypeEchange) => (t === "systeme" ? "Automatique" : TYPES_ECHANGE.find((x) => x.id === t)?.label ?? "Note");

/** Jours avant une date AAAA-MM-JJ (négatif si passée), null si vide. */
export function joursAvant(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const auj = new Date();
  auj.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - auj.getTime()) / 86400000);
}

export const dateCourte = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
};

export const euros = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** « aujourd'hui », « il y a 3 j », « jamais ». */
export function depuis(iso: string | null | undefined): string {
  if (!iso) return "jamais";
  const j = joursAvant(iso);
  if (j == null) return "—";
  return j === 0 ? "aujourd'hui" : j === -1 ? "hier" : `il y a ${-j} j`;
}

export const suiviDe = (c: ClientCrm): Suivi => ({
  statut: c.statut, offre: c.offre, agents: c.agents, montant_annuel: c.montant_annuel, contrat_debut: c.contrat_debut,
  contrat_fin: c.contrat_fin, origine: c.origine, prochaine_action: c.prochaine_action, notes: c.notes,
});
export const identiteDe = (c: ClientCrm): Identite => ({ societe: c.societe, secteur: c.secteur, pays: c.pays, taille: c.taille, contact: c.contact });
export const contactNom = (c: ContactCrm) => [c.prenom, c.nom].filter(Boolean).join(" ");
