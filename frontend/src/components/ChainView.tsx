// Vue « Chaîne & simulation » : graphe (colonnes 2D ou orbites 3D) / carte (plan 2D ou globe 3D) / tableau /
// simulation de panne (la même que « Et si… ? » de la vue client). Les vues 3D et la carte sont chargées à la demande.
import { AnimatePresence, motion } from "framer-motion";
import { Box, FlaskConical, Globe2, Loader2, Network, Rows3, Table2 } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "../store";
import { LEVEL_ORDER, LEVEL_STYLE } from "../theme";
import ChainTable from "./ChainTable";
import EtSi from "./client/EtSi";
import OntologyGraph, { ShapeLegend } from "./OntologyGraph";
import { Empty, Segmented } from "./ui";

const MapView = lazy(() => import("./MapView"));
const OrbitalGraph = lazy(() => import("./OrbitalGraph"));

type Tab = "graph" | "map" | "table" | "simulation";

function Loading({ label }: { label: string }) {
  return (
    <div className="grid h-[520px] place-items-center rounded-xl bg-slate-50 text-sm text-ink-mute ring-1 ring-line">
      <span className="inline-flex items-center gap-2">
        <Loader2 size={15} className="animate-spin" /> {label}
      </span>
    </div>
  );
}

export default function ChainView() {
  const { state, events, run, whatIfNode, setWhatIfNode, openNode, drawer } = useStore();
  // Re-cliquer sur le nœud déjà sélectionné le désélectionne (bascule) ; clic sec dans le vide ou Échap aussi.
  const toggle = useCallback((id: string) => setWhatIfNode(whatIfNode === id ? null : id), [whatIfNode, setWhatIfNode]);
  const deselect = useCallback(() => setWhatIfNode(null), [setWhatIfNode]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || drawer) return;     // tiroir ouvert : Échap le ferme d'abord, sans toucher au What-If
      deselect();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deselect, drawer]);
  // arrivée depuis « Simuler ce nœud » (conseil du tableau de bord) : directement sur la simulation
  const [tab, setTab] = useState<Tab>(() => (whatIfNode ? "simulation" : "graph"));
  const [graphMode, setGraphMode] = useState<"2d" | "3d">("2d");
  const nodes = useMemo(() => state?.nodes ?? [], [state]);
  const simu = tab === "simulation";

  if (!state) return <Empty>Lancez une analyse pour afficher la chaîne d'approvisionnement.</Empty>;

  return (
    <div>
      {/* simulation : ses propres blocs, posés sur le fond (pas de carte dans la carte) */}
      <section className={simu ? "min-w-0" : "card min-w-0 p-5"}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: "graph", label: "Graphe", icon: Network },
              { value: "map", label: "Carte", icon: Globe2 },
              { value: "table", label: "Tableau", icon: Table2 },
              { value: "simulation", label: "Simulation de panne", icon: FlaskConical },
            ]}
          />
          <div className={`flex flex-wrap items-center gap-3 text-[11px] text-ink-mute ${simu ? "hidden" : ""}`}>
            {LEVEL_ORDER.map((l) => (
              <span key={l} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: LEVEL_STYLE[l].color }} />
                {LEVEL_STYLE[l].label}
              </span>
            ))}
            {tab === "graph" && (
              <Segmented
                value={graphMode}
                onChange={setGraphMode}
                options={[
                  { value: "2d", label: "2D", icon: Rows3 },
                  { value: "3d", label: "3D", icon: Box },
                ]}
              />
            )}
          </div>
        </div>
        <AnimatePresence mode="wait">
          <motion.div key={`${tab}-${graphMode}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
            {tab === "graph" && graphMode === "2d" && (
              <>
                <OntologyGraph nodes={nodes} edges={state.edges} selected={whatIfNode} onSelect={toggle} onDeselect={deselect} onOpen={openNode} />
                <div className="mt-3">
                  <ShapeLegend />
                </div>
              </>
            )}
            {tab === "graph" && graphMode === "3d" && (
              <Suspense fallback={<Loading label="Chargement de la vue orbitale 3D…" />}>
                <OrbitalGraph
                  nodes={nodes}
                  edges={state.edges}
                  signals={events?.signals ?? []}
                  companyName={run?.topology_name || "Entreprise"}
                  selected={whatIfNode}
                  onSelect={toggle}
                  onDeselect={deselect}
                  onOpen={openNode}
                />
              </Suspense>
            )}
            {tab === "map" && (
              <Suspense fallback={<Loading label="Chargement de la carte…" />}>
                <MapView nodes={nodes} edges={state.edges} selected={whatIfNode} onSelect={toggle} onDeselect={deselect} onOpen={openNode} />
              </Suspense>
            )}
            {tab === "table" && <ChainTable nodes={nodes} onOpen={openNode} />}
            {simu && <EtSi depart={whatIfNode} onNoeud={setWhatIfNode} />}
          </motion.div>
        </AnimatePresence>
        {!simu && (
          <p className="mt-3 text-[11px] text-ink-mute">
            Survolez un nœud pour voir son chemin de propagation. Clic : sa propagation aval s'illumine et il est présélectionné dans « Simulation de panne » · re-clic, clic dans le vide ou Échap : désélectionner · double-clic : ouvrir ses preuves.
          </p>
        )}
      </section>
    </div>
  );
}
