// Vue client « Ma chaîne » : le graphe (colonnes 2D ou orbites 3D) et la carte de la vue Chaîne du mode dev,
// sans le panneau de simulation (l'écran « Et si… ? » s'en charge), et la liste des maillons par catégorie.
// Clic sur un maillon : sa propagation aval s'illumine ; double-clic ou bouton : sa fiche.
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Box, Globe2, Loader2, Network, Rows3 } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { productsDownstream } from "../../graphUtils";
import { useStore } from "../../store";
import { LEVEL_ORDER, LEVEL_STYLE } from "../../theme";
import type { NodeType } from "../../types";
import OntologyGraph, { ShapeLegend } from "../OntologyGraph";
import { Bloc, C, ETAT, Etat, TYPE_MOT, lieu, pluriel } from "./lib";

const MapView = lazy(() => import("../MapView"));
const OrbitalGraph = lazy(() => import("../OrbitalGraph"));

const ORDRE: NodeType[] = ["produit_fini", "usine", "fournisseur", "port", "hub", "matiere_premiere"];
type Vue = "graphe2d" | "graphe3d" | "carte";
const VUES: { v: Vue; label: string; Icon: typeof Network }[] = [
  { v: "graphe2d", label: "Graphe", Icon: Rows3 },
  { v: "graphe3d", label: "Graphe 3D", Icon: Box },
  { v: "carte", label: "Carte", Icon: Globe2 },
];

function Chargement() {
  return <div className="grid h-[520px] place-items-center rounded-2xl bg-[#F4F1EA] text-sm text-ink-mute"><Loader2 size={16} className="animate-spin" /></div>;
}

export default function MaChaine({ onOpen }: { onOpen: (id: string) => void }) {
  const { state, events, run } = useStore();
  const [vue, setVue] = useState<Vue>("graphe2d");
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
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="min-w-0 rounded-[20px] border bg-white p-5 sm:p-6" style={{ borderColor: C.filet }}>
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Affichage" className="inline-flex rounded-full bg-[#F4F1EA] p-1 text-sm">
            {VUES.map(({ v, label, Icon }) => (
              <button key={v} role="tab" aria-selected={vue === v} onClick={() => setVue(v)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold transition ${vue === v ? "bg-white text-ink shadow-sm" : "text-ink-mute hover:text-ink-soft"}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-ink-mute">
            {LEVEL_ORDER.map((l) => (
              <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: LEVEL_STYLE[l].color }} />{ETAT[l].mot}</span>
            ))}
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
          </motion.div>
        </AnimatePresence>

        {/* bandeau du maillon choisi : ce qu'il alimente, et sa fiche */}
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
      </section>

      <Bloc sur="Liste" titre={enDifficulte ? `${enDifficulte} maillon${enDifficulte > 1 ? "s" : ""} en difficulté` : "Tout est normal"} className="self-start">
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
      </Bloc>
    </div>
  );
}
