// Briques de la vue client : charte de la vitrine (nuit, crème, bleu canard, Space Grotesk, italique à empattements),
// vocabulaire sans jargon (pas de « nœud », « signal corrélé », « propagation »), petits composants partagés.
import { Code2, UserRound } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { LEVEL_STYLE } from "../../theme";
import type { MitigationAction, NodeState, NodeType, RiskLevel } from "../../types";
import type { UiMode } from "../../uiMode";

export const C = {
  nuit: "#061417", creme: "#F4F1EA", canard: "#017F8D", canardFonce: "#01545D", turquoise: "#5FC4CF",
  olive: "#A2B153", oliveFonce: "#5E6B22", moutarde: "#ECB920", encre: "#0F172A", filet: "#E4DDCF",
};

export const DISPLAY: CSSProperties = { fontFamily: '"Space Grotesk", "Plus Jakarta Sans", system-ui, sans-serif' };
export const ITALIQUE: CSSProperties = { fontFamily: '"Instrument Serif", Georgia, serif', fontStyle: "italic", fontWeight: 400, letterSpacing: "-0.01em" };

/** Mot en italique à empattements, comme dans les titres de la vitrine. */
export const It = ({ children, color }: { children: ReactNode; color?: string }) => <span style={{ ...ITALIQUE, color }}>{children}</span>;

// Vocabulaire métier, au singulier et au pluriel.
export const TYPE_MOT: Record<NodeType, [string, string]> = {
  matiere_premiere: ["Matière première", "Matières premières"],
  fournisseur: ["Fournisseur", "Fournisseurs"],
  port: ["Port", "Ports"],
  hub: ["Plateforme logistique", "Plateformes logistiques"],
  usine: ["Site de production", "Sites de production"],
  produit_fini: ["Produit fini", "Produits finis"],
};

/** Nature de la menace, en mots simples. */
export const MENACE: Record<string, string> = {
  climat: "Intempéries",
  marche: "Hausse des prix ou du fret",
  reglementaire: "Réglementation ou sanction",
  financier: "Fragilité financière",
  operations: "Grève ou blocage",
  approvisionnement: "Pénurie",
  cyber: "Cyberattaque",
};

/** Nature d'une action du plan de repli. */
export const ACTION_MOT: Record<MitigationAction["kind"], string> = {
  reallocation: "Solliciter un autre fournisseur",
  route_secours: "Basculer sur une solution de secours",
  stock: "Protéger le stock",
  surveillance: "Suivre de près",
};

export const SOURCE_MOT: Record<string, string> = { media: "Presse", weather: "Météo", finance: "Marchés" };

/** Situation d'un maillon, du plus calme au plus grave. */
export const ETAT: Record<RiskLevel, { mot: string; phrase: string }> = {
  ok: { mot: "Normal", phrase: "Rien à signaler" },
  info: { mot: "À surveiller", phrase: "Quelques signes à surveiller" },
  warning: { mot: "En alerte", phrase: "Perturbation probable" },
  critical: { mot: "Critique", phrase: "Perturbation majeure" },
};

export const lieu = (n?: Pick<NodeState, "place" | "country"> | null) => [n?.place, n?.country].filter(Boolean).join(", ");

export const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/** Retire les codes techniques laissés entre parenthèses par le moteur, ex. « (puces_puissance) ». */
export const sansCode = (t: string) => t.replace(/\s\([a-z0-9]+(?:_[a-z0-9]+)+\)/g, "");

export function dateLongue(iso?: string | null, avecAnnee = true) {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", ...(avecAnnee ? { year: "numeric" } : {}) });
}

/** Pastille d'état : un point de couleur et un mot (jamais la couleur seule). */
export function Etat({ level, petit = false }: { level: RiskLevel; petit?: boolean }) {
  const s = LEVEL_STYLE[level];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold ${petit ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"}`} style={{ background: s.bg, color: s.color }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
      {ETAT[level].mot}
    </span>
  );
}

/** Titre de bloc : petite ligne en capitales, puis titre en Space Grotesk. */
export function Bloc({ sur, titre, action, children, className = "" }: { sur?: string; titre: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-[20px] border bg-white p-5 sm:p-6 ${className}`} style={{ borderColor: C.filet }}>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          {sur && <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-mute">{sur}</p>}
          <h2 className="mt-1 text-xl font-bold tracking-tight text-ink" style={DISPLAY}>{titre}</h2>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Interrupteur Client / Dev, version claire (barre de l'interface dev) ou sombre (barre client). */
export function ModeSwitch({ mode, onChange, sombre = false }: { mode: UiMode; onChange: (m: UiMode) => void; sombre?: boolean }) {
  const options: { v: UiMode; label: string; Icon: typeof Code2; titre: string }[] = [
    { v: "client", label: "Client", Icon: UserRound, titre: "Vue simplifiée : l'essentiel de la situation et quoi faire" },
    { v: "dev", label: "Dev", Icon: Code2, titre: "Interface complète : scénarios, graphes, volets, base de données" },
  ];
  return (
    <div role="group" aria-label="Mode d'affichage" className={`inline-flex shrink-0 rounded-full p-0.5 ${sombre ? "bg-white/10 ring-1 ring-white/15" : "bg-slate-100 ring-1 ring-line"}`}>
      {options.map(({ v, label, Icon, titre }) => {
        const actif = v === mode;
        return (
          <button key={v} type="button" title={titre} aria-pressed={actif} onClick={() => onChange(v)}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition ${
              actif ? (sombre ? "bg-white text-ink" : "bg-white text-ink shadow-sm ring-1 ring-line") : sombre ? "text-white/70 hover:text-white" : "text-ink-mute hover:text-ink-soft"
            }`}>
            <Icon size={13} /> {label}
          </button>
        );
      })}
    </div>
  );
}
