// Page vitrine : ce que fait A.E.G.I.S., sans accès aux données.
// Trame : bandeau nuit avec le globe 3D, grands mots-clés, étapes, démonstration, profils,
// fonctionnalités, confidentialité, appel à l'action. Aplats de la charte. Deux polices seulement, celles du
// titre : sans-serif gras, et l'italique à empattements pour les mots forts, en bleu canard, moutarde ou olive.
// Mouvement sobre : apparitions douces, un fil d'approvisionnement qui se colore au défilement (FilSupplyChain) ;
// tout s'arrête si le système demande moins d'animations (MotionConfig reducedMotion="user" et CSS).
// Les couleurs de fond sont écrites en valeurs directes (bg-[#...]) : la page reste correcte même si la
// configuration Tailwind n'a pas encore été rechargée.
import { MotionConfig, motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "framer-motion";
import {
  ArrowDown, ArrowRight, Banknote, Bell, Briefcase, CloudSun, Cpu, EyeOff, Factory, History, LayoutDashboard,
  Lock, MessageSquareText, Network, Radar, Route, ShieldCheck, type LucideIcon,
} from "lucide-react";
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { AgentBadge } from "../ui";
import type { AgentName } from "../../types";
import DemoDefilante from "./DemoDefilante";
import { useDefilementDoux } from "./defilementDoux";
import FilSupplyChain from "./FilSupplyChain";
import Intro, { introAJouer } from "./Intro";
import PublicShell, { aller } from "./PublicShell";
import { insec } from "./typo";

const Globe = lazy(() => import("./Globe"));       // three.js chargé à part : le texte s'affiche tout de suite

const C = { nuit: "#061417", creme: "#F4F1EA", canard: "#017F8D", canardFonce: "#01545D", olive: "#A2B153", oliveFonce: "#5E6B22", moutarde: "#ECB920", encre: "#0F172A" };

// Fondus entre sections : chaque passage d'une couleur de fond à la suivante se fait sur 280 px et passe par le
// bleu canard de la charte (un dégradé direct entre nuit et crème donne un gris sale au milieu).
// Ordre des fonds : nuit, crème, blanc, canard foncé, crème, blanc, nuit.
const PALIERS: Record<string, string[]> = {
  "nuit>creme": ["#0A3236", "#2F6F73", "#A8C9C6"],
  "creme>blanc": ["#F1F2ED", "#EDF2EF", "#EAF3F2"],
  "blanc>canardFonce": ["#C4E1E3", "#5FA9AF", "#0E6770"],
  "canardFonce>creme": ["#2A7178", "#8DB9B9", "#D6E2DC"],
  "blanc>nuit": ["#BCDDE0", "#3E8C93", "#0B2A2E"],
};
// « blanc » n'est plus un blanc pur : un bleu glacier tiré des points de la planète (#7FD0D6), pour que les
// sections claires reprennent la couleur du globe ; les cartes restent blanches et ressortent dessus.
const FOND: Record<string, string> = { nuit: C.nuit, creme: C.creme, blanc: "#E6F3F4", canardFonce: C.canardFonce };
/** Lueur de la planète, posée en haut à droite des sections glacier (même teinte que les points du globe). */
const LUEUR_PLANETE = "radial-gradient(ellipse 60% 45% at 88% 22%, rgba(127, 208, 214, 0.35), transparent 70%)";
/** Fond d'une section : fondu depuis la couleur précédente en haut et, si demandé, vers la suivante en bas. */
function fondu(couleur: string, avant?: string, apres?: string, h = 280): string {
  const stops: string[] = [];
  if (avant) {
    const p = PALIERS[`${avant}>${couleur}`];
    stops.push(`${FOND[avant]} 0px`, ...p.map((c, k) => `${c} ${((k + 1) * h) / 4}px`), `${FOND[couleur]} ${h}px`);
  } else stops.push(`${FOND[couleur]} 0px`);
  if (apres) {
    const p = PALIERS[`${couleur}>${apres}`];
    stops.push(`${FOND[couleur]} calc(100% - ${h}px)`, ...p.map((c, k) => `${c} calc(100% - ${h - ((k + 1) * h) / 4}px)`), `${FOND[apres]} 100%`);
  } else stops.push(`${FOND[couleur]} 100%`);
  const degrade = `linear-gradient(180deg, ${stops.join(", ")})`;
  return couleur === "blanc" ? `${LUEUR_PLANETE}, ${degrade}` : degrade;
}
const DISPLAY: CSSProperties = { fontFamily: '"Space Grotesk", "Plus Jakarta Sans", system-ui, sans-serif' };
const ITALIQUE: CSSProperties = { fontFamily: '"Instrument Serif", Georgia, "Times New Roman", serif', fontStyle: "italic", fontWeight: 400, letterSpacing: "-0.01em" };

/** Mot en italique à empattements, pour casser le rythme des titres. */
const It = ({ children, color }: { children: ReactNode; color?: string }) => <span style={{ ...ITALIQUE, color }}>{children}</span>;

const apparition = { initial: { opacity: 0, y: 14 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: 0.5, ease: "easeOut" } };

const MOTS: { mot: string; texte: string; couleur: string }[] = [
  { mot: "Détecter", texte: "Presse, météo et marchés, surveillés autour de chaque maillon de votre chaîne.", couleur: C.moutarde },
  { mot: "Comprendre", texte: "Le graphe relie l'incident lointain aux usines et aux produits qu'il menace.", couleur: C.olive },
  { mot: "Anticiper", texte: "Alertes expliquées, sources citées et simulation avant la rupture.", couleur: C.canard },
];

const ETAPES: { titre: string; texte: string; icon: LucideIcon }[] = [
  { titre: "Décrivez votre chaîne", texte: "Sites, fournisseurs clés, ports et produits finis. Une dizaine de minutes, sans intégration informatique.", icon: Factory },
  { titre: "Trois agents surveillent", texte: "Presse internationale, météo et crues, cours des matières et du fret, autour de chaque maillon.", icon: Radar },
  { titre: "Le risque se propage", texte: "Un incident chez un fournisseur de rang 2 remonte jusqu'aux usines et aux produits qui en dépendent.", icon: Network },
  { titre: "Vous agissez à temps", texte: "Alertes priorisées, sources citées, simulation de pannes et solutions de repli.", icon: Bell },
];

// Scénario de démonstration FICTIF (data/replay_scenarios/crisis_pharma_api.json).
const DEMO: { jour: number; texte: string; agents: AgentName[]; maillon: string }[] = [
  { jour: 1, texte: "La Chine soumet à licence l'exportation d'intermédiaires d'antibiotiques ; forte pluie prévue à Hyderabad.", agents: ["media", "weather"], maillon: "Fournisseurs de principe actif" },
  { jour: 2, texte: "La presse annonce un risque d'inondation à Hyderabad ; la prévision s'aggrave.", agents: ["media", "weather"], maillon: "Fournisseur indien" },
  { jour: 3, texte: "Inondations : le fournisseur indien de principe actif arrête sa production.", agents: ["media", "weather"], maillon: "Fournisseur indien" },
  { jour: 4, texte: "Cyberattaque au port d'Anvers : la route d'arrivée du principe actif est bloquée à son tour.", agents: ["media"], maillon: "Port d'Anvers" },
  { jour: 5, texte: "Le prix des principes actifs et le fret Inde-Europe s'envolent.", agents: ["finance"], maillon: "Marchés" },
  { jour: 6, texte: "L'usine de Tours réduit sa production d'antibiotique injectable.", agents: ["media"], maillon: "Usine de Tours" },
];

const PROFILS: { titre: string; texte: string; icon: LucideIcon }[] = [
  { titre: "Supply chain et logistique", texte: "Les sites, ports et routes menacés, avec le stock restant avant rupture.", icon: Route },
  { titre: "Achats", texte: "Les fournisseurs exposés, leurs signaux financiers et les sources de repli.", icon: Briefcase },
  { titre: "Direction et gestion des risques", texte: "Un indice global, son historique et les produits finis en jeu.", icon: LayoutDashboard },
];

const FONCTIONS: { titre: string; texte: string; icon: LucideIcon; couleur: string }[] = [
  { titre: "Tour de contrôle", texte: "Indice de risque global, alertes priorisées et carte des sites.", icon: LayoutDashboard, couleur: C.canard },
  { titre: "Chaîne et simulation", texte: "Graphe de la chaîne et simulation de pannes : que se passe-t-il si ce port ferme ?", icon: Network, couleur: C.olive },
  { titre: "Météo", texte: "Seuils propres à chaque site, crues, tempêtes, prévisions à 16 jours.", icon: CloudSun, couleur: C.canard },
  { titre: "Marchés et fournisseurs", texte: "Matières premières, fret, énergie, santé financière des fournisseurs.", icon: Banknote, couleur: C.canard },
  { titre: "Historique et replay", texte: "Chaque analyse est conservée : on retrouve ce que l'on savait à chaque date.", icon: History, couleur: C.olive },
  { titre: "Copilote", texte: "Posez vos questions en français ; chaque réponse cite ses sources.", icon: MessageSquareText, couleur: C.canard },
];

const CONFIANCE: { titre: string; texte: string; icon: LucideIcon }[] = [
  { titre: "Chaque client chez soi", texte: "Un compte ne voit que sa propre chaîne d'approvisionnement.", icon: Lock },
  { titre: "Fournisseurs pseudonymisés", texte: "Par défaut, leurs noms ne sont pas conservés.", icon: EyeOff },
  { titre: "Intelligence artificielle locale", texte: "Les analyses tournent sur nos serveurs, sans service tiers.", icon: Cpu },
  { titre: "Conforme au RGPD", texte: "Données minimales, export et suppression à tout moment.", icon: ShieldCheck },
];

function Titre({ sur, children, clair = false }: { sur: string; children: ReactNode; clair?: boolean }) {
  return (
    <div>
      <p className={`text-xs font-semibold uppercase tracking-[0.22em] ${clair ? "text-white/80" : "text-[#0F172A]/70"}`}>
        {sur}
      </p>
      <h2 className={`mt-4 text-4xl font-bold leading-[1.02] tracking-tight sm:text-6xl ${clair ? "text-white" : "text-[#0F172A]"}`} style={DISPLAY}>{children}</h2>
    </div>
  );
}

/** Vrai sur un grand écran (≥ 1024 px) : la démonstration défilante y remplace la frise verticale. */
function useGrandEcran(requete = "(min-width: 1024px)") {
  const [grand, setGrand] = useState(() => typeof window !== "undefined" && window.matchMedia(requete).matches);
  useEffect(() => {
    const mq = window.matchMedia(requete);
    const maj = () => setGrand(mq.matches);
    mq.addEventListener("change", maj);
    return () => mq.removeEventListener("change", maj);
  }, [requete]);
  return grand;
}

const CLASSE_FONCTION = "rounded-[24px] border border-[#CBE3E5] bg-white p-7 shadow-[0_8px_24px_rgba(1,84,93,0.06)]";

function ContenuFonction({ f, compact = false }: { f: (typeof FONCTIONS)[number]; compact?: boolean }) {
  return (
    <>
      <span className={`grid place-items-center rounded-2xl ${compact ? "h-10 w-10" : "h-12 w-12"}`} style={{ background: `${f.couleur}22`, color: f.couleur === C.olive ? C.oliveFonce : f.couleur }}><f.icon size={compact ? 18 : 21} /></span>
      <h3 className={`font-bold text-[#0F172A] ${compact ? "mt-3" : "mt-5 text-lg"}`}>{f.titre}</h3>
      <p className={`leading-relaxed text-[#475569] ${compact ? "mt-1 text-sm" : "mt-1.5"}`}>{insec(f.texte)}</p>
    </>
  );
}

/** Carte de fonctionnalité qui sort du fil d'approvisionnement (grand écran) : la rangée du haut glisse
 *  de la ligne vers le haut, celle du bas de la ligne vers le bas. Les cartes vont par paires (même colonne)
 *  et les trois paires sortent l'une après l'autre au fil du défilement. */
function CarteSortante({ f, i, progression, compact }: { f: (typeof FONCTIONS)[number]; i: number; progression: MotionValue<number>; compact: boolean }) {
  const paire = i % 3, enHaut = i < 3;
  // fenêtres de défilement : 0-0,3 · 0,27-0,57 · 0,54-0,84, puis tout reste affiché jusqu'à la fin du blocage
  const debut = paire * 0.27;
  const reste = useTransform(progression, [debut, debut + 0.3], [1, 0], { clamp: true });   // 1 = encore dans la ligne
  // la carte part de la ligne (décalée de toute sa hauteur) et la partie encore « dans » la ligne est masquée
  const y = useTransform(reste, (r) => `${(enHaut ? r : -r) * 100}%`);
  const clipPath = useTransform(reste, (r) => (enHaut ? `inset(0 0 ${r * 100}% 0 round 24px)` : `inset(${r * 100}% 0 0 0 round 24px)`));
  return (
    <motion.div style={{ y, clipPath }} className={compact ? CLASSE_FONCTION.replace("p-7", "p-5") : CLASSE_FONCTION}>
      <ContenuFonction f={f} compact={compact} />
    </motion.div>
  );
}

/** Ligne du fil qui reste à l'écran avec les cartes pendant que la section est figée. Elle reprend exactement
 *  le tracé de FilSupplyChain à cet endroit (mêmes bords gauche / droite, mêmes virages arrondis) : elle
 *  descend de la marge gauche, traverse entre les deux rangées et repart vers le bas à droite. Ses bouts
 *  verticaux vont jusqu'aux bords de la zone figée et recouvrent le fil, donc rien ne dépasse ni ne se
 *  dédouble au moment où la section se libère. */
const RAYON_FIL = 36;
function LigneFigee({ grille }: { grille: RefObject<HTMLDivElement> }) {
  const [geo, setGeo] = useState<{ x: number; haut: number; l: number; h: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const g = grille.current, boite = g?.parentElement, zone = boite?.parentElement, section = boite?.closest("section");
    if (!g || !boite || !zone || !section) return;
    const mesurer = () => {
      const rb = boite.getBoundingClientRect(), rs = section.getBoundingClientRect(), rz = zone.getBoundingClientRect();
      const cartes = Array.from(g.children) as HTMLElement[];
      if (cartes.length < 4) return;
      const L = rs.width, dx = rb.left - rs.left, gx = g.offsetLeft + dx;
      const gauche = Math.max(10, gx - Math.min(48, gx / 2));
      const droite = Math.min(L - 10, gx + g.offsetWidth + Math.min(48, (L - gx - g.offsetWidth) / 2));
      // les cartes ont pour parent de positionnement le conteneur (comme la ligne) : entre les deux rangées
      const c0 = cartes[0], c3 = cartes[3];
      const y = (c0.offsetTop + c0.offsetHeight + c3.offsetTop) / 2;
      const haut = rz.top - rb.top;                                  // haut de la zone figée, relatif au conteneur
      setGeo({ x: gauche - dx, haut, l: droite - gauche, h: rz.height, y: y - haut });
    };
    mesurer();
    const obs = new ResizeObserver(mesurer);
    obs.observe(section);
    return () => obs.disconnect();
  }, [grille]);
  if (!geo) return null;
  const { l, h, y } = geo, r = RAYON_FIL;
  const d = `M0,0 L0,${y - r} Q0,${y} ${r},${y} L${l - r},${y} Q${l},${y} ${l},${y + r} L${l},${h}`;
  return (
    <svg aria-hidden className="pointer-events-none absolute overflow-visible" style={{ left: geo.x, top: geo.haut, width: l, height: h }}>
      <defs>
        <filter id="ligne-figee-halo" x="-50%" y="-200%" width="200%" height="500%">
          <feGaussianBlur stdDeviation="2.2" result="flou" />
          <feMerge><feMergeNode in="flou" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <path d={d} fill="none" stroke={C.canard} strokeWidth={2} />
      <g filter="url(#ligne-figee-halo)">
        {[C.moutarde, C.olive, C.canard].map((c, k) => (
          <motion.circle key={k} cy={y} r={3.2} fill={c}
            initial={{ cx: r }} animate={{ cx: l - r }}
            transition={{ duration: (l - 2 * r) / 110, ease: "linear", repeat: Infinity, delay: (k * (l - 2 * r)) / 110 / 3 }} />
        ))}
      </g>
    </svg>
  );
}

export default function Landing() {
  const reduit = useReducedMotion();
  const defilante = useGrandEcran() && !reduit;
  // Fonctionnalités figées (comme la démonstration) : la section reste à l'écran et le défilement sert à faire
  // sortir les cartes du fil ; la page reprend quand les six sont affichées. Écran assez haut seulement.
  // Écran moins haut (portable, zoom Windows à 125 %, fenêtre réduite) : version compacte pour que tout tienne
  const figee = useGrandEcran("(min-width: 1024px) and (min-height: 600px)") && !reduit;
  const compact = useGrandEcran("(max-height: 879px)");
  const sectionFonctions = useRef<HTMLElement>(null);
  const grilleFonctions = useRef<HTMLDivElement>(null);
  const { scrollYProgress: sortieFonctions } = useScroll({ target: sectionFonctions, offset: ["start 64px", "end end"] });
  // Intro (première visite de l'onglet) : écran noir, globe et chaîne qui s'allument, logo, puis glissement en place
  const [intro, setIntro] = useState(introAJouer);
  const [introSortie, setIntroSortie] = useState(false);
  const [globePret, setGlobePret] = useState(false);
  const horlogeIntro = useRef(0);
  const introJouee = useRef(intro);
  const boiteGlobe = useRef<HTMLDivElement>(null);
  const texteVisible = !intro || introSortie;
  // défilement adouci (souris et pavé tactile), à l'arrêt pendant l'intro
  useDefilementDoux(!reduit, intro);
  return (
    <MotionConfig reducedMotion="user">
      <PublicShell sombre>
        {intro && <Intro globe={boiteGlobe} horloge={horlogeIntro} globePret={globePret} onSortie={() => setIntroSortie(true)} onFin={() => setIntro(false)} />}
        {/* Bandeau : nuit, globe 3D, grand titre */}
        <section className="relative overflow-hidden text-white" style={{ background: C.nuit }}>
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 72% 50%, rgba(1,127,141,0.35), transparent 55%), radial-gradient(ellipse at 10% 100%, rgba(236,185,32,0.10), transparent 45%)" }} />
          <div ref={boiteGlobe} className="pointer-events-none absolute -right-48 top-1/2 h-[620px] w-[620px] -translate-y-1/2 opacity-50 sm:-right-24 lg:-right-10 lg:h-[760px] lg:w-[760px] lg:opacity-100">
            <Suspense fallback={null}>
              <Globe className="h-full w-full" intro={introJouee.current ? horlogeIntro : undefined} onPret={() => setGlobePret(true)} />
            </Suspense>
          </div>
          <div className="relative mx-auto flex min-h-[min(92vh,860px)] max-w-6xl flex-col justify-center px-4 pb-20 pt-12 sm:px-6">
            <motion.div initial={{ opacity: 0, y: 16 }} animate={texteVisible ? { opacity: 1, y: 0 } : { opacity: 0, y: 16 }}
              transition={{ duration: 0.9, delay: intro ? 0.5 : 0, ease: [0.22, 1, 0.36, 1] }} className="max-w-2xl">
              <p className="inline-flex items-center gap-3 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-white/75 backdrop-blur">
                <span className="flex gap-1.5">{[C.moutarde, C.olive, "#5FC4CF"].map((c) => <span key={c} className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />)}</span>
                Médias · Météo · Marchés
              </p>
              <h1 className="mt-7 text-[3.25rem] font-bold leading-[0.95] tracking-[-0.03em] sm:text-7xl lg:text-[4.6rem]" style={DISPLAY}>
                {/* deux phrases, deux niveaux : le constat en retrait, la promesse en pleine lumière ;
                    un seul mot d'accent (turquoise, la moutarde reste réservée au bouton d'action) */}
                <span className="block text-[0.56em] leading-[1.1] tracking-[-0.02em] text-white/75">Vos fournisseurs sont{"\u00A0"}ailleurs.</span>
                <span className="mt-4 block">Leurs risques, <It color="#5FC4CF">sous vos{"\u00A0"}yeux.</It></span>
              </h1>
              <p className="mt-7 max-w-lg text-lg font-semibold leading-relaxed text-white sm:text-xl">
                {insec("Anticipez les ruptures d'approvisionnement.")}
                <span className="mt-2 block text-base font-normal text-white/75 sm:text-lg">
                  {insec("A.E.G.I.S. surveille l'actualité, la météo et les marchés autour de chacun de vos fournisseurs, et vous alerte avant que la rupture n'atteigne vos produits.")}
                </span>
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <button className="group inline-flex min-h-[48px] items-center gap-2 rounded-full px-6 py-3.5 text-base font-bold text-[#0F172A] shadow-[0_8px_30px_rgba(236,185,32,0.25)] transition hover:-translate-y-0.5" style={{ background: C.moutarde }} onClick={() => aller("#/inscription")}>
                  Créer mon espace <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
                </button>
                <a href="#demonstration" className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-white/35 px-6 py-3.5 text-base font-semibold text-white transition hover:bg-white/10">
                  Voir la démonstration <ArrowDown size={18} />
                </a>
              </div>
              <p className="mt-4 text-sm text-white/75">{insec("Une dizaine de minutes pour décrire votre chaîne, sans intégration informatique.")}</p>
              <div className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/75">
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-white" /> Sites et usines</span>
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#FB923C]" /> Fournisseur touché</span>
                <span className="flex items-center gap-2">
                  {[C.moutarde, C.olive, "#5FC4CF"].map((c) => <span key={c} className="h-2 w-2 rounded-full" style={{ background: c }} />)}
                  Signaux en route
                </span>
              </div>
            </motion.div>
          </div>
          <a href="#mots" className="absolute bottom-7 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-white/75 hover:text-white sm:flex" aria-label="Descendre">
            Découvrir <ArrowDown size={16} />
          </a>
        </section>

        {/* Mots-clés et étapes, reliés par le fil d'approvisionnement */}
        <FilSupplyChain>
        {/* Grands mots-clés */}
        <section id="mots" style={{ background: fondu("creme", "nuit") }}>
          <div className="relative mx-auto max-w-6xl px-4 pt-80 pb-44 sm:px-6 lg:pb-64">
            {/* une affirmation courte, puis son explication plus petite et plus légère : deux niveaux au lieu d'un bloc */}
            <div data-fil="phrase" className="max-w-3xl">
              <p className="text-3xl font-semibold leading-tight tracking-tight text-[#0F172A] sm:text-4xl" style={DISPLAY}>
                {insec("Une rupture ne commence jamais chez vous.")}
              </p>
              <p className="mt-4 text-xl leading-relaxed text-[#475569] sm:text-2xl">
                Elle commence <It color={C.canard}>à l'autre bout du{"\u00A0"}monde</It>{insec(", dans un article, une prévision, un cours qui décroche.")}
              </p>
            </div>
            <div data-fil="mots" className="mt-20 grid gap-12 md:grid-cols-3">
              {MOTS.map((m, i) => (
                <motion.div key={m.mot} data-fil-mot {...apparition} transition={{ duration: 0.5, delay: i * 0.08 }} className="border-t-2 pt-6" style={{ borderColor: m.couleur }}>
                  <span className="text-sm font-bold text-[#0F172A]/65">0{i + 1}</span>
                  <h3 className="mt-2 text-4xl font-bold tracking-tight text-[#0F172A] lg:text-5xl" style={DISPLAY}>{m.mot}</h3>
                  <p className="mt-3 max-w-xs leading-relaxed text-[#475569]">{insec(m.texte)}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Étapes */}
        <section id="fonctionnement" className="scroll-mt-20" style={{ background: fondu("blanc", "creme", "canardFonce") }}>
          <div className="relative mx-auto max-w-6xl px-4 pt-80 pb-80 sm:px-6">
            <Titre sur="Fonctionnement">De votre chaîne <It color={C.canard}>à l'alerte</It>,<br className="hidden sm:block" /> en quatre étapes.</Titre>
            <ol data-fil="etapes" className="mt-16 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
              {ETAPES.map((e, i) => (
                <motion.li key={e.titre} {...apparition} transition={{ duration: 0.5, delay: i * 0.06 }}
                  className="group relative flex flex-col overflow-hidden rounded-[28px] border border-[#CBE3E5] bg-white p-7 shadow-[0_8px_24px_rgba(1,84,93,0.06)] transition duration-300 hover:-translate-y-1 hover:border-transparent hover:shadow-[0_20px_50px_rgba(1,84,93,0.12)]">
                  <span className="text-6xl font-bold leading-none" style={{ ...DISPLAY, color: C.canard }}>{String(i + 1).padStart(2, "0")}</span>
                  <span data-fil-icone className="mt-8 grid h-11 w-11 place-items-center rounded-full text-white" style={{ background: C.canard }}><e.icon size={18} /></span>
                  <h3 className="mt-5 text-lg font-bold text-[#0F172A]">{e.titre}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#475569]">{insec(e.texte)}</p>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        </FilSupplyChain>

        {/* Démonstration : fiches défilantes sur grand écran, frise verticale sinon */}
        {defilante ? <DemoDefilante jours={DEMO} fond={C.canardFonce} /> : (
        <section id="demonstration" className="relative scroll-mt-20 overflow-hidden text-white" style={{ background: C.canardFonce }}>
          <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full opacity-30 blur-3xl" style={{ background: C.canard }} />
          <div className="relative mx-auto max-w-6xl px-4 py-44 sm:px-6 lg:py-64">
            <div className="grid gap-8 lg:grid-cols-2 lg:items-end">
              <Titre sur="Démonstration" clair>Une crise <It color={C.moutarde}>en cascade</It>, jour après jour.</Titre>
              <p className="text-lg leading-relaxed text-white/75">
                Un laboratoire fabrique un antibiotique injectable à Tours. Ses principes actifs viennent d'Inde et de Chine et arrivent par Anvers. Voici ce que voient les trois agents.
              </p>
            </div>
            {/* Frise : une ligne par jour, lecture de haut en bas, sans cartes */}
            <ol className="relative mt-16 border-b border-white/15">
              {DEMO.map((d, i) => (
                <motion.li key={d.jour} {...apparition} transition={{ duration: 0.45, delay: Math.min(i, 3) * 0.05 }}
                  className="group grid gap-4 border-t border-white/15 py-7 transition-colors duration-300 hover:bg-white/[0.04] sm:grid-cols-[120px_1fr] lg:grid-cols-[140px_1fr_260px] lg:items-center">
                  <div className="flex items-center gap-4">
                    <span className="text-5xl font-bold leading-none" style={{ ...DISPLAY, color: { media: C.moutarde, weather: C.olive, finance: "#5FC4CF" }[d.agents[0]] }}>J{d.jour}</span>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/80">{d.maillon}</p>
                    <p className="mt-2 text-lg leading-relaxed text-white">{insec(d.texte)}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 lg:justify-end">{d.agents.map((a) => <AgentBadge key={a} agent={a} />)}</div>
                </motion.li>
              ))}
            </ol>
            <p className="mt-10 max-w-3xl text-lg leading-relaxed text-white/85">
              Chaque signal est rattaché au bon maillon : le fournisseur de Hyderabad, le port d'Anvers, puis l'usine de Tours qu'ils approvisionnent. Le risque se propage dans le graphe <It color={C.moutarde}>jusqu'au produit fini</It>, avec les sources de chaque alerte.
            </p>
            <p className="mt-3 text-sm text-white/75">Scénario fictif écrit pour la démonstration : ni les articles, ni les mesures, ni les entreprises ne sont réels.</p>
          </div>
        </section>
        )}

        {/* Profils, fonctionnalités, confidentialité et appel à l'action, reliés par la suite du fil */}
        <FilSupplyChain parcours="bas">
        {/* Profils */}
        <section style={{ background: fondu("creme", "canardFonce") }}>
          <div className="relative mx-auto grid max-w-6xl gap-14 px-4 pt-80 pb-44 sm:px-6 lg:pb-64 lg:grid-cols-[0.9fr_1.1fr]">
            <Titre sur="Pour qui">Une lecture <It color={C.oliveFonce}>pour chaque</It> métier.</Titre>
            {/* séparateurs raccourcis : ils commencent après les pastilles, pour ne pas croiser le fil qui les relie */}
            <div data-fil="profils">
              {PROFILS.map((p, i) => (
                <motion.div key={p.titre} {...apparition} className="group relative flex items-center gap-5 py-7">
                  {i === 0 && <span aria-hidden className="absolute left-[68px] right-0 top-0 h-px bg-[#0F172A]/10" />}
                  <span aria-hidden className="absolute bottom-0 left-[68px] right-0 h-px bg-[#0F172A]/10" />
                  <span data-fil-station className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#0F172A] text-white transition group-hover:bg-[#017F8D]"><p.icon size={19} /></span>
                  <div>
                    <h3 className="text-xl font-bold text-[#0F172A]" style={DISPLAY}>{p.titre}</h3>
                    <p className="text-[#475569]">{insec(p.texte)}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Fonctionnalités */}
        {/* Grand écran : section figée le temps que les cartes sortent du fil par paires (haut / bas), sur environ
            1,6 écran de défilement ; ailleurs, simple apparition */}
        <section id="fonctionnalites" ref={sectionFonctions} data-fil={figee ? "fonctions-figee" : undefined}
          className={`scroll-mt-20 ${figee ? "h-[calc(260vh-4rem+16rem)] pb-64" : ""}`} style={{ background: fondu("blanc", "creme") }}>
          <div className={figee ? "sticky top-16 flex h-[calc(100vh-4rem)] items-center" : ""}>
          <div className={`relative mx-auto w-full max-w-6xl px-4 sm:px-6 ${figee ? (compact ? "py-3 [&_h2]:text-[2.4rem] [&_h2]:leading-[1.05]" : "py-6") : "pt-80 pb-44 lg:pb-64"}`}>
            <Titre sur="Fonctionnalités">Tout ce qu'il faut <It color={C.canard}>pour voir venir.</It></Titre>
            {figee && <LigneFigee grille={grilleFonctions} />}
            <div ref={grilleFonctions} data-fil="fonctions" className={`${figee ? (compact ? "mt-6" : "mt-10") : "mt-14"} grid gap-5 sm:grid-cols-2 lg:grid-cols-3`}>
              {FONCTIONS.map((f, i) => figee ? (
                <CarteSortante key={f.titre} f={f} i={i} progression={sortieFonctions} compact={compact} />
              ) : (
                <motion.div key={f.titre} {...apparition} transition={{ duration: 0.45, delay: (i % 3) * 0.06 }}
                  className={`${CLASSE_FONCTION} transition duration-300 hover:-translate-y-1 hover:shadow-[0_20px_50px_rgba(15,23,42,0.08)]`}>
                  <ContenuFonction f={f} />
                </motion.div>
              ))}
            </div>
            <div className={`${figee ? "mt-6" : "mt-8"} flex flex-wrap gap-2 ${figee && compact ? "hidden" : ""}`}><AgentBadge agent="media" /><AgentBadge agent="weather" /><AgentBadge agent="finance" /></div>
          </div>
          </div>
        </section>

        {/* Confidentialité : retour dans la nuit, qui se prolonge jusqu'à l'appel à l'action. Cartes identiques et sobres :
            un filet clair, une ombre douce, une apparition simple (pas d'effet néon ni de rebond). */}
        <section id="confidentialite" className="scroll-mt-20 text-white" style={{ background: fondu("nuit", "blanc") }}>
          <div className="relative mx-auto max-w-6xl px-4 pt-80 pb-44 sm:px-6 lg:pb-64">
            <Titre sur="Confidentialité" clair>Votre chaîne reste <It color="#5FC4CF">la vôtre.</It></Titre>
            <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {CONFIANCE.map((c, i) => (
                <motion.div key={c.titre} {...apparition} transition={{ duration: 0.5, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                  className="h-full rounded-[24px] border border-white/15 bg-white/[0.04] p-6 shadow-[0_18px_40px_rgba(0,0,0,0.25)] transition duration-300 hover:-translate-y-1 hover:border-[#5FC4CF]/50">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-[#5FC4CF]/15 text-[#5FC4CF]"><c.icon size={20} /></span>
                  <h3 className="mt-5 text-lg font-bold" style={DISPLAY}>{c.titre}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-white/80">{insec(c.texte)}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Appel à l'action : retour dans la nuit du globe ; le fil d'approvisionnement vient s'y brancher */}
        {/* section non positionnée (fond en dégradés CSS) : le fil, dessiné dessous, reste visible par-dessus son fond */}
        <section className="text-white" style={{ background: `radial-gradient(ellipse at 75% 50%, rgba(1,127,141,0.32), transparent 55%), radial-gradient(ellipse at 0% 0%, rgba(162,177,83,0.10), transparent 40%), ${C.nuit}` }}>
          <div className="relative mx-auto grid max-w-6xl items-center gap-6 px-4 pb-6 pt-44 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:pb-4 lg:pt-64">
            <motion.div {...apparition}>
              <h2 className="text-5xl font-bold leading-[0.95] tracking-tight sm:text-7xl" style={DISPLAY}>
                Une chaîne <span className="block"><It color={C.moutarde}>à surveiller ?</It></span>
              </h2>
              <p className="mt-6 max-w-lg text-lg leading-relaxed text-white/80">
                {insec("Créez votre espace en une dizaine de minutes. Vos données s'exportent ou se suppriment à tout moment.")}
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <button className="group inline-flex min-h-[48px] items-center gap-2 rounded-full px-6 py-3.5 text-base font-bold text-[#0F172A] shadow-[0_8px_30px_rgba(236,185,32,0.25)] transition hover:-translate-y-0.5" style={{ background: C.moutarde }} onClick={() => aller("#/inscription")}>
                  Créer mon espace <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
                </button>
                <button className="min-h-[48px] rounded-full border border-white/35 px-6 py-3.5 text-base font-semibold text-white transition hover:bg-white/10" onClick={() => aller("#/connexion")}>Me connecter</button>
              </div>
            </motion.div>
            {/* le globe revient : le fil s'y branche (data-fil="arrivee", sur le bord droit de la Terre) */}
            <motion.div initial={{ opacity: 0, scale: 0.85 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
              data-fil="arrivee" data-fil-arrivee-x="0.86" className="pointer-events-none relative mx-auto aspect-square w-full max-w-[520px]">
              <Suspense fallback={null}><Globe className="h-full w-full" /></Suspense>
            </motion.div>
          </div>
        </section>
        </FilSupplyChain>
      </PublicShell>
    </MotionConfig>
  );
}
