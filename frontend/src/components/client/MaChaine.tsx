// Vue client « Ma chaîne » : graphe (2D ou 3D), carte (plan ou globe) et tableau, comme la vue Chaîne du mode dev,
// sans la simulation (l'écran « Et si… ? » s'en charge), et la liste des maillons par catégorie.
// Clic sur un maillon : sa propagation aval s'illumine ; double-clic ou bouton : sa fiche.
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Box, Globe2, Loader2, Network, Rows3, Table2 } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { productsDownstream } from "../../graphUtils";
import { useStore } from "../../store";
import { LEVEL_ORDER, LEVEL_STYLE } from "../../theme";
import type { NodeType } from "../../types";
import ChainTable from "../ChainTable";
import OntologyGraph, { ShapeLegend } from "../OntologyGraph";
import { Bloc, C, ETAT, Etat, TYPE_MOT, lieu, pluriel } from "./lib";

const MapView = lazy(() => import("../MapView"));
const OrbitalGraph = lazy(() => import("../OrbitalGraph"));

const ORDRE: NodeType[] = ["produit_fini", "usine", "fournisseur", "port", "hub", "matiere_premiere"];
type Onglet = "graphe" | "carte" | "tableau";
const ONGLETS: { v: Onglet; label: string; Icon: typeof Network }[] = [
  { v: "graphe", label: "Graphe", Icon: Network },
  { v: "carte", label: "Carte", Icon: Globe2 },
  { v: "tableau", label: "Tableau", Icon: Table2 },
];
const pastille = (actif: boolean) =>
  `inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold transition ${actif ? "bg-white text-ink shadow-sm" : "text-ink-mute hover:text-ink-soft"}`;

function Chargement() {
  return <div className="grid h-[520px] place-items-center rounded-2xl bg-[#F4F1EA] text-sm text-ink-mute"><Loader2 size={16} className="animate-spin" /></div>;
}

export default function MaChaine({ onOpen }: { onOpen: (id: string) => void }) {
  const { state, events, run } = useStore();
  const [onglet, setOnglet] = useState<Onglet>("graphe");
  const [graphe3d, setGraphe3d] = useState(false);
  const vue = onglet === "graphe" ? (graphe3d ? "graphe3d" : "graphe2d") : onglet;
  const [choisi, setChoisi] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<"difficulte" | "tous">("difficulte");
  const noeuds = state?.nodes ?? [];
  const enDifficulte = noeuds.filter((n) => n.level !== "ok").length;
  const groupes = useMemo(() => ORDRE.map((t) => ({
    type: t,
    items: noeuds.filter((n) => n.type === t && (filtre === "tous" || n.level !== "ok"))
      .sort((a, b) => LEVEL_ORDER.indexOf(b.level) - LEVEL_ORDER.indexOf(a.level) || b.risk - a.risk),
  })).filter((g) => g.items.length), [noeuds, filtre]);

  // re-cliquer sur le maillon choisi le désélectionne ; Échap aussi
  const basculer = useCallback((id: string) => setChoisi((c) => (c === id ? null : id)), []);
  const vider = useCallback(() => setChoisi(null), []);
  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setChoisi(null);
    window.addEventListener("keydown", echap);
    return () => window.removeEventListener("keydown", echap);
  }, []);

  if (!state) return null;
  const sel = choisi ? noeuds.find((n) => n.id === choisi) : null;
  const produits = sel ? productsDownstream(noeuds, state.edges, sel.id) : [];

  return (
    <div className={`grid gap-5 ${onglet === "tableau" ? "" : "xl:grid-cols-[minmax(0,1fr)_360px]"}`}>
      <section className="min-w-0 rounded-[20px] border bg-white p-5 sm:p-6" style={{ borderColor: C.filet }}>
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Affichage" className="inline-flex rounded-full bg-[#F4F1EA] p-1 text-sm">
            {ONGLETS.map(({ v, label, Icon }) => (
              <button key={v} role="tab" aria-selected={onglet === v} onClick={() => setOnglet(v)} className={pastille(onglet === v)}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-3 text-xs text-ink-mute">
            {LEVEL_ORDER.map((l) => (
              <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: LEVEL_STYLE[l].color }} />{ETAT[l].mot}</span>
            ))}
            {/* graphe : 2D ou 3D (la carte a son propre choix plan / globe, en haut à droite de la carte) */}
            {onglet === "graphe" && (
              <div className="inline-flex rounded-full bg-[#F4F1EA] p-1 text-sm">
                <button onClick={() => setGraphe3d(false)} aria-pressed={!graphe3d} className={pastille(!graphe3d)}><Rows3 size={14} /> 2D</button>
                <button onClick={() => setGraphe3d(true)} aria-pressed={graphe3d} className={pastille(graphe3d)}><Box size={14} /> 3D</button>
              </div>
            )}
          </div>
        </header>

        <AnimatePresence mode="wait">
          <motion.div key={vue} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden rounded-2xl">
            {vue === "graphe2d" && (
              <>
                <OntologyGraph nodes={noeuds} edges={state.edges} selected={choisi} onSelect={basculer} onDeselect={vider} onOpen={onOpen} />
                <div className="mt-3"><ShapeLegend /></div>
              </>
            )}
            {vue === "graphe3d" && (
              <Suspense fallback={<Chargement />}>
                <OrbitalGraph nodes={noeuds} edges={state.edges} signals={events?.signals ?? []} companyName={run?.topology_name || "Votre entreprise"}
                  selected={choisi} onSelect={basculer} onDeselect={vider} onOpen={onOpen} />
              </Suspense>
            )}
            {vue === "carte" && (
              <Suspense fallback={<Chargement />}>
                <MapView nodes={noeuds} edges={state.edges} selected={choisi} onSelect={basculer} onDeselect={vider} onOpen={onOpen} />
              </Suspense>
            )}
            {vue === "tableau" && <ChainTable nodes={noeuds} onOpen={onOpen} />}
          </motion.div>
        </AnimatePresence>

        {/* bandeau du maillon choisi : ce qu'il alimente, et sa fiche (le tableau ouvre la fiche d'un clic) */}
        {onglet === "tableau" ? (
          <p className="mt-3 text-xs text-ink-mute">Cliquez sur l'en-tête d'une colonne pour trier, sur une ligne pour ouvrir la fiche du maillon. Direct : risque venant des incidents sur le maillon lui-même ; propagé : risque reçu des maillons en amont.</p>
        ) : (
        <div className="mt-4 min-h-[56px] rounded-2xl px-4 py-3" style={{ background: C.creme }}>
          {sel ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-ink">{sel.name} <span className="font-normal text-ink-mute">· {TYPE_MOT[sel.type][0].toLowerCase()}{lieu(sel) ? `, ${lieu(sel)}` : ""}</span></p>
                <p className="text-xs text-ink-soft">
                  {sel.type === "produit_fini" ? "Produit fini" : produits.length ? `En surbrillance : tout ce qui en dépend, jusqu'à ${pluriel(produits.length, "produit fini", "produits finis")}.` : "Aucun produit fini ne dépend de ce maillon."}
                </p>
              </div>
              <Etat level={sel.level} petit />
              <button onClick={() => onOpen(sel.id)} className="inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-sm font-semibold text-white" style={{ background: C.canard }}>
                Ouvrir la fiche <ArrowRight size={14} />
              </button>
            </div>
          ) : (
            <p className="py-1.5 text-sm text-ink-soft">Cliquez sur un maillon pour voir tout ce qui en dépend ; double-cliquez pour ouvrir sa fiche.</p>
          )}
        </div>
        )}
      </section>

      {onglet !== "tableau" && <Bloc sur="Liste" titre={enDifficulte ? `${enDifficulte} maillon${enDifficulte > 1 ? "s" : ""} en difficulté` : "Tout est normal"} className="self-start">
        <div role="tablist" className="mb-4 inline-flex rounded-full bg-[#F4F1EA] p-1 text-sm">
          {([["difficulte", "En difficulté"], ["tous", `Tous (${noeuds.length})`]] as const).map(([v, l]) => (
            <button key={v} role="tab" aria-selected={filtre === v} onClick={() => setFiltre(v)}
              className={`rounded-full px-3.5 py-1.5 font-semibold transition ${filtre === v ? "bg-white text-ink shadow-sm" : "text-ink-mute hover:text-ink-soft"}`}>
              {l}
            </button>
          ))}
        </div>
        {groupes.length === 0 ? (
          <p className="rounded-xl bg-[#F4F1EA] px-4 py-6 text-center text-sm text-ink-soft">Aucun maillon en difficulté.</p>
        ) : (
          <div className="scroll-thin max-h-[620px] space-y-5 overflow-y-auto pr-1">
            {groupes.map((g) => (
              <div key={g.type}>
                <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-mute">{TYPE_MOT[g.type][1]}</h3>
                <ul>
                  {g.items.map((n) => (
                    <li key={n.id}>
                      <button onClick={() => setChoisi(n.id)} onDoubleClick={() => onOpen(n.id)}
                        className={`flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition hover:bg-[#F4F1EA] ${choisi === n.id ? "bg-[#F4F1EA] ring-1 ring-[#017F8D]/30" : ""}`}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">{n.name}</span>
                          {lieu(n) && <span className="block truncate text-xs text-ink-mute">{lieu(n)}</span>}
                        </span>
                        <Etat level={n.level} petit />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Bloc>}
    </div>
  );
}
