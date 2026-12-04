// Vue client « Et si… ? » : on choisit un maillon et l'ampleur de l'arrêt ; on lit les produits menacés,
// les sites touchés, le plan de repli, et on voit la propagation sur le graphe, en 3D ou sur la carte. Simulation pure : la situation réelle n'est jamais modifiée.
import { AnimatePresence, motion } from "framer-motion";
import { Box, ChevronDown, Globe2, Loader2, Rows3 } from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { useStore } from "../../store";
import type { NodeType, SimulationResult } from "../../types";
import { LEVEL_ORDER, LEVEL_STYLE } from "../../theme";
import OntologyGraph, { ShapeLegend } from "../OntologyGraph";
import { ACTION_MOT, Bloc, C, DISPLAY, ETAT, Etat, It, TYPE_MOT, lieu, pluriel, sansCode } from "./lib";

const MapView = lazy(() => import("../MapView"));
const OrbitalGraph = lazy(() => import("../OrbitalGraph"));

type Vue = "graphe2d" | "graphe3d" | "carte";
const VUES: { v: Vue; label: string; Icon: typeof Rows3 }[] = [
  { v: "graphe2d", label: "Graphe", Icon: Rows3 },
  { v: "graphe3d", label: "Graphe 3D", Icon: Box },
  { v: "carte", label: "Carte", Icon: Globe2 },
];

/** La chaîne après la panne simulée (ou telle qu'elle est aujourd'hui) : graphe 2D, orbites 3D ou carte.
 *  Le maillon en panne est sélectionné, sa propagation aval s'illumine ; un clic sur un autre maillon le simule. */
function VueSimulee({ res, noeud, onChoix }: { res: SimulationResult; noeud: string; onChoix: (id: string) => void }) {
  const { state, events, run } = useStore();
  const [vue, setVue] = useState<Vue>("graphe2d");
  const [apres, setApres] = useState(true);
  const impacted = useMemo(() => new Map(res.impacts.map((i) => [i.node_id, i.delta])), [res]);
  if (!state) return null;
  const noeuds = apres ? res.nodes : state.nodes;
  const pastilles = (options: [string, string][], valeur: string, choix: (v: string) => void) => (
    <div className="inline-flex rounded-full bg-[#F4F1EA] p-1 text-sm">
      {options.map(([v, l]) => (
        <button key={v} onClick={() => choix(v)} aria-pressed={valeur === v}
          className={`rounded-full px-3.5 py-1.5 font-semibold transition ${valeur === v ? "bg-white text-ink shadow-sm" : "text-ink-mute hover:text-ink-soft"}`}>{l}</button>
      ))}
    </div>
  );
  const chargement = <div className="grid h-[520px] place-items-center rounded-2xl bg-[#F4F1EA] text-ink-mute"><Loader2 size={16} className="animate-spin" /></div>;
  return (
    <Bloc sur="Sur la chaîne" titre="Comment la panne se propage"
      action={
        <div className="flex flex-wrap items-center gap-2">
          {pastilles([["apres", "Après la panne"], ["avant", "Aujourd'hui"]], apres ? "apres" : "avant", (v) => setApres(v === "apres"))}
          <div className="inline-flex rounded-full bg-[#F4F1EA] p-1 text-sm">
            {VUES.map(({ v, label, Icon }) => (
              <button key={v} onClick={() => setVue(v)} aria-pressed={vue === v}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold transition ${vue === v ? "bg-white text-ink shadow-sm" : "text-ink-mute hover:text-ink-soft"}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>
        </div>
      }>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-mute">
        {LEVEL_ORDER.map((l) => (
          <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: LEVEL_STYLE[l].color }} />{ETAT[l].mot}</span>
        ))}
        <span>· En surbrillance : tout ce qui dépend du maillon en panne{apres && vue === "graphe2d" ? " · anneau : risque en hausse" : ""}</span>
      </div>
      <div className="overflow-hidden rounded-2xl">
        {vue === "graphe2d" && (
          <>
            <OntologyGraph nodes={noeuds} edges={state.edges} selected={noeud} onSelect={onChoix} onOpen={onChoix} onDeselect={() => undefined}
              impacted={apres ? impacted : undefined} />
            <div className="mt-3"><ShapeLegend /></div>
          </>
        )}
        {vue === "graphe3d" && (
          <Suspense fallback={chargement}>
            <OrbitalGraph nodes={noeuds} edges={state.edges} signals={events?.signals ?? []} companyName={run?.topology_name || "Votre entreprise"}
              selected={noeud} onSelect={onChoix} onOpen={onChoix} onDeselect={() => undefined} />
          </Suspense>
        )}
        {vue === "carte" && (
          <Suspense fallback={chargement}>
            <MapView nodes={noeuds} edges={state.edges} selected={noeud} onSelect={onChoix} onOpen={onChoix} onDeselect={() => undefined} />
          </Suspense>
        )}
      </div>
      <p className="mt-3 text-xs text-ink-mute">Cliquez sur un autre maillon pour simuler sa panne à la place.</p>
    </Bloc>
  );
}

const AMPLEURS = [
  { v: 0.4, verbe: "ralentit", mot: "Ralentissement", detail: "Livraisons retardées, volumes réduits" },
  { v: 0.7, verbe: "s'arrête en partie", mot: "Arrêt partiel", detail: "Une grande partie de l'activité à l'arrêt" },
  { v: 1, verbe: "s'arrête", mot: "Arrêt complet", detail: "Plus rien ne sort pendant plusieurs semaines" },
];


const CHOIX: NodeType[] = ["fournisseur", "port", "hub", "usine", "matiere_premiere"];

export default function EtSi({ depart, onNoeud }: { depart: string | null; onNoeud?: (id: string | null) => void }) {
  const { state } = useStore();
  const [noeud, setNoeudLocal] = useState<string>(depart ?? "");
  // le maillon choisi est aussi remonté au parent : on le retrouve en revenant sur l'onglet
  const setNoeud = (id: string) => {
    setNoeudLocal(id);
    onNoeud?.(id || null);
  };
  const [ampleur, setAmpleur] = useState(1);
  const [res, setRes] = useState<SimulationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (depart) setNoeudLocal(depart);
  }, [depart]);

  useEffect(() => {
    if (!noeud) {
      setRes(null);
      return;
    }
    let annule = false;
    setBusy(true);
    setErr(null);
    api.simulate(noeud, ampleur)
      .then((r) => !annule && setRes(r))
      .catch((e) => !annule && setErr((e as Error).message))
      .finally(() => !annule && setBusy(false));
    return () => {
      annule = true;
    };
  }, [noeud, ampleur]);

  const groupes = useMemo(() => CHOIX.map((t) => ({ t, items: (state?.nodes ?? []).filter((n) => n.type === t).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.items.length), [state]);
  const choisi = state?.nodes.find((n) => n.id === noeud);
  const amp = AMPLEURS.find((a) => a.v === ampleur)!;
  const touches = (res?.impacts ?? []).filter((i) => i.delta > 0.02 && i.node_id !== noeud && i.type !== "produit_fini").slice(0, 6);
  const menaces = (res?.threatened_products ?? []).filter((p) => p.level !== "ok");

  return (
    <div className="space-y-5">
    <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
      <Bloc sur="Simulation" titre="Et si un maillon s'arrêtait ?" className="self-start">
        <p className="-mt-1 mb-5 text-sm leading-relaxed text-ink-soft">Testez la solidité de votre chaîne. Rien n'est modifié : la situation réelle reste intacte.</p>
        <label className="block">
          <span className="text-sm font-semibold text-ink">1. Quel maillon ?</span>
          <div className="relative mt-2">
            <select className="select rounded-xl py-2.5" value={noeud} onChange={(e) => setNoeud(e.target.value)}>
              <option value="">Choisir un fournisseur, un port, un site…</option>
              {groupes.map((g) => (
                <optgroup key={g.t} label={TYPE_MOT[g.t][1]}>
                  {g.items.map((n) => <option key={n.id} value={n.id}>{n.name}{n.country ? ` (${n.country})` : ""}</option>)}
                </optgroup>
              ))}
            </select>
            <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-mute" />
          </div>
        </label>
        <fieldset className="mt-6">
          <legend className="text-sm font-semibold text-ink">2. Quelle ampleur ?</legend>
          <div className="mt-2 space-y-2">
            {AMPLEURS.map((a) => (
              <label key={a.v} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition ${ampleur === a.v ? "border-[#017F8D] bg-[#EEF7F8]" : "border-line hover:bg-slate-50"}`}>
                <input type="radio" name="ampleur" className="mt-1 accent-[#017F8D]" checked={ampleur === a.v} onChange={() => setAmpleur(a.v)} />
                <span>
                  <span className="block text-sm font-semibold text-ink">{a.mot}</span>
                  <span className="block text-xs text-ink-mute">{a.detail}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </Bloc>

      <div className="min-w-0">
        {!choisi ? (
          <div className="grid h-full min-h-[320px] place-items-center rounded-[20px] border border-dashed p-10 text-center" style={{ borderColor: "#D6CDBB" }}>
            <div className="max-w-sm">
              <p className="text-2xl font-bold tracking-tight text-ink" style={DISPLAY}>Choisissez un maillon <It color={C.canard}>à mettre à l'épreuve.</It></p>
              <p className="mt-3 text-sm text-ink-soft">Vous verrez les produits qui seraient menacés et les solutions de repli disponibles.</p>
            </div>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div key={`${noeud}-${ampleur}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-5">
              <section className="rounded-[20px] p-6 text-white" style={{ background: C.canardFonce }}>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">{amp.mot} · {TYPE_MOT[choisi.type][0]}{lieu(choisi) ? ` · ${lieu(choisi)}` : ""}</p>
                <p className="mt-3 text-2xl font-bold leading-snug tracking-tight sm:text-3xl" style={DISPLAY}>
                  {busy && !res ? <Loader2 className="animate-spin" /> : menaces.length
                    ? <>Si {choisi.name} {amp.verbe}, <It color={C.moutarde}>{pluriel(menaces.length, "produit fini", "produits finis")}</It> {menaces.length > 1 ? "seraient menacés" : "serait menacé"}.</>
                    : <>Si {choisi.name} {amp.verbe}, vos produits finis <It color={C.turquoise}>restent protégés.</It></>}
                </p>
                {err && <p className="mt-3 rounded-lg bg-white/10 px-3 py-2 text-sm">{err}</p>}
              </section>

              {res && (
                <div className="grid gap-5 xl:grid-cols-2">
                  <Bloc sur="Conséquences" titre="Ce qui serait touché">
                    {menaces.length === 0 && touches.length === 0 ? (
                      <p className="text-sm text-ink-soft">L'impact reste contenu : les stocks et les solutions de secours suffisent.</p>
                    ) : (
                      <div className="space-y-5">
                        {menaces.length > 0 && (
                          <div>
                            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-mute">Produits finis</h3>
                            <ul className="space-y-2">
                              {menaces.map((p) => (
                                <li key={p.node_id} className="flex items-center justify-between gap-3 text-sm"><span className="truncate font-medium text-ink">{p.name}</span><Etat level={p.level} petit /></li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {touches.length > 0 && (
                          <div>
                            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-mute">Autres maillons</h3>
                            <ul className="space-y-2">
                              {touches.map((i) => (
                                <li key={i.node_id} className="flex items-center justify-between gap-3 text-sm">
                                  <span className="min-w-0 truncate text-ink">{i.name} <span className="text-ink-mute">· {TYPE_MOT[i.type][0].toLowerCase()}</span></span>
                                  <Etat level={i.level} petit />
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </Bloc>
                  <Bloc sur="Plan de repli" titre="Ce que vous pourriez faire">
                    {res.mitigation.actions.length === 0 ? (
                      <p className="text-sm text-ink-soft">Aucune solution de repli n'est déclarée. C'est un point faible à traiter : identifiez un fournisseur ou un itinéraire alternatif.</p>
                    ) : (
                      <ol className="space-y-3">
                        {res.mitigation.actions.slice(0, 5).map((a, k) => (
                          <li key={k} className="flex gap-3 text-sm">
                            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: C.canard }}>{k + 1}</span>
                            <span>
                              <span className="block font-semibold text-ink">{ACTION_MOT[a.kind]}</span>
                              <span className="block leading-relaxed text-ink-soft">{sansCode(a.description)}</span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </Bloc>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </div>
    {res && choisi && res.node_id === noeud && (
      <VueSimulee res={res} noeud={noeud} onChoix={(id) => {
        // un produit fini n'est pas un maillon que l'on met en panne : il ne figure pas dans la liste
        if (id !== noeud && state?.nodes.find((n) => n.id === id)?.type !== "produit_fini") setNoeud(id);
      }} />
    )}
    </div>
  );
}
