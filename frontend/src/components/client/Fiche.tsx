// Fiche d'un maillon, vue client : ce qui se passe, ce que cela menace, les solutions de repli, et les sources.
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Code2, FlaskConical, X } from "lucide-react";
import { useEffect } from "react";
import { alternativesFor, productsDownstream } from "../../graphUtils";
import { useStore } from "../../store";
import { LEVEL_STYLE } from "../../theme";
import { setUiMode } from "../../uiMode";
import { C, DISPLAY, ETAT, Etat, MENACE, SOURCE_MOT, TYPE_MOT, dateLongue, lieu, pluriel } from "./lib";

function Rubrique({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section className="border-t py-5" style={{ borderColor: C.filet }}>
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-mute">{titre}</h3>
      {children}
    </section>
  );
}

export default function Fiche({ nodeId, onClose, onSimuler }: { nodeId: string | null; onClose: () => void; onSimuler: (id: string) => void }) {
  const { state, events, openNode } = useStore();
  const n = nodeId ? state?.nodes.find((x) => x.id === nodeId) : null;

  useEffect(() => {
    const echap = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", echap);
    return () => window.removeEventListener("keydown", echap);
  }, [onClose]);

  const signaux = n ? (events?.signals ?? []).filter((s) => s.node_id === n.id).sort((a, b) => b.contribution - a.contribution) : [];
  const evenements = new Map((events?.events ?? []).map((e) => [e.event.event.id, e]));
  const produits = n && state ? productsDownstream(state.nodes, state.edges, n.id) : [];
  const secours = n && state ? alternativesFor(state.nodes, state.edges, n.id) : [];
  const origine = n && n.path.length > 1 ? state?.nodes.find((x) => x.id === n.path[0]) : null;

  return (
    <AnimatePresence>
      {n && (
        <>
          <motion.div className="fixed inset-0 z-40 bg-[#061417]/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside role="dialog" aria-label={`Fiche ${n.name}`}
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[500px] flex-col bg-white shadow-2xl">
            <header className="px-6 pb-5 pt-6" style={{ background: LEVEL_STYLE[n.level].bg }}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ink-mute">{TYPE_MOT[n.type][0]}{lieu(n) ? ` · ${lieu(n)}` : ""}</p>
                  <h2 className="mt-2 text-2xl font-bold leading-tight tracking-tight text-ink" style={DISPLAY}>{n.name}</h2>
                </div>
                <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/80 text-ink-soft hover:bg-white hover:text-ink" aria-label="Fermer">
                  <X size={18} />
                </button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Etat level={n.level} />
                <span className="text-sm text-ink-soft">{ETAT[n.level].phrase}</span>
              </div>
            </header>

            <div className="scroll-thin flex-1 overflow-y-auto px-6">
              <Rubrique titre="Ce qui se passe">
                {signaux.length === 0 ? (
                  <p className="text-sm leading-relaxed text-ink-soft">
                    {origine
                      ? <>Aucun incident ne vise directement ce maillon. Il est touché par ricochet : <b className="font-semibold text-ink">{origine.name}</b>, en amont, est en difficulté.</>
                      : "Aucun incident ne concerne ce maillon actuellement."}
                  </p>
                ) : (
                  <ul className="space-y-4">
                    {signaux.map((s) => {
                      const titres = s.event_ids.flatMap((id) => evenements.get(id)?.event.media ?? []);
                      return (
                        <li key={s.id}>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-semibold text-ink">{MENACE[s.family] ?? s.family}</span>
                            <span className="text-xs text-ink-mute">
                              {s.first_date && s.last_date && s.first_date !== s.last_date ? `du ${dateLongue(s.first_date, false)} au ${dateLongue(s.last_date, false)}` : dateLongue(s.last_date ?? s.first_date, false)}
                            </span>
                          </div>
                          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{s.label}</p>
                          <p className="mt-1 text-xs text-ink-mute">
                            {s.agents.map((a) => SOURCE_MOT[a]).join(" et ")}
                            {s.corroborated ? " · confirmé par plusieurs sources" : ""}
                            {titres.length > 1 ? ` · ${titres.length} articles` : ""}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Rubrique>

              {n.type !== "produit_fini" && (
                <Rubrique titre="Ce que cela menace">
                  {produits.length === 0 ? <p className="text-sm text-ink-soft">Aucun produit fini ne dépend de ce maillon.</p> : (
                    <ul className="space-y-2">
                      {produits.sort((a, b) => b.risk - a.risk).map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-3 text-sm">
                          <span className="truncate text-ink">{p.name}</span>
                          <Etat level={p.level} petit />
                        </li>
                      ))}
                    </ul>
                  )}
                  {n.stock_days > 0 && (
                    <p className="mt-4 rounded-xl bg-[#F4F1EA] px-4 py-3 text-sm text-ink-soft">
                      <b className="tnum font-semibold text-ink">{pluriel(n.stock_days, "jour", "jours")} de stock</b> pour absorber une interruption.
                    </p>
                  )}
                </Rubrique>
              )}

              {n.type !== "produit_fini" && (
                <Rubrique titre="Solutions de repli">
                  {secours.length === 0 ? (
                    <p className="text-sm text-ink-soft">Aucune solution de secours n'est déclarée pour ce maillon.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm">
                      {secours.map((x) => (
                        <li key={x.id} className="flex items-center justify-between gap-3">
                          <span className="text-ink">{x.name} <span className="text-ink-mute">· {TYPE_MOT[x.type][0].toLowerCase()}</span></span>
                          <Etat level={x.level} petit />
                        </li>
                      ))}
                    </ul>
                  )}
                </Rubrique>
              )}
            </div>

            <footer className="flex flex-wrap gap-2 border-t px-6 py-4" style={{ borderColor: C.filet }}>
              {n.type !== "produit_fini" && (
                <button onClick={() => onSimuler(n.id)} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: C.canard }}>
                  <FlaskConical size={15} /> Et s'il s'arrêtait ? <ArrowRight size={14} />
                </button>
              )}
              <button onClick={() => { onClose(); setUiMode("dev"); openNode(n.id); }}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-line px-4 py-2.5 text-sm font-semibold text-ink-soft hover:bg-slate-50 hover:text-ink"
                title="Ouvre la fiche technique complète en mode dev">
                <Code2 size={15} /> Détail technique
              </button>
            </footer>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
