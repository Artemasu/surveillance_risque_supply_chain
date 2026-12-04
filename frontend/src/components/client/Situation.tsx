// Vue client « Situation » : en une page, l'état de la chaîne, ce qui est menacé, ce qui se passe et quoi faire.
import { motion } from "framer-motion";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus, PackageCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { productsDownstream } from "../../graphUtils";
import { useStore } from "../../store";
import { LEVEL_STYLE, fmt1, indexLevel } from "../../theme";
import type { CorrelatedSignal, MitigationAction, RiskLevel } from "../../types";
import RiskChart from "../RiskChart";
import { ACTION_MOT, Bloc, C, DISPLAY, ETAT, Etat, It, MENACE, SOURCE_MOT, TYPE_MOT, dateLongue, lieu, pluriel, sansCode } from "./lib";

const PHRASE: Record<RiskLevel, [string, string]> = {
  ok: ["Votre chaîne est", "sereine."],
  info: ["Quelques points", "à surveiller."],
  warning: ["Votre chaîne est", "sous tension."],
  critical: ["Votre chaîne est", "menacée."],
};


/** Échelle en quatre plages (mêmes seuils que le moteur : 15 / 35 / 60), avec un repère sur l'indice. */
function Echelle({ indice, sombre = false }: { indice: number; sombre?: boolean }) {
  const plages: { de: number; a: number; level: RiskLevel }[] = [
    { de: 0, a: 15, level: "ok" }, { de: 15, a: 35, level: "info" }, { de: 35, a: 60, level: "warning" }, { de: 60, a: 100, level: "critical" },
  ];
  const actif = indexLevel(indice);
  const pos = Math.max(0, Math.min(100, indice));
  return (
    <div className="w-full">
      <div className="relative">
        <div className="flex h-2.5 gap-[3px] overflow-hidden rounded-full">
          {plages.map((p) => (
            <div key={p.level} style={{ width: `${p.a - p.de}%`, background: LEVEL_STYLE[p.level].color, opacity: p.level === actif ? 1 : 0.22 }} />
          ))}
        </div>
        <motion.div initial={{ left: "0%" }} animate={{ left: `${pos}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          className={`absolute -top-1.5 h-[22px] w-[3px] -translate-x-1/2 rounded-full ${sombre ? "bg-white ring-2 ring-[#061417]" : "bg-ink ring-2 ring-white"}`} />
      </div>
      <div className={`mt-2 flex text-[11px] font-medium ${sombre ? "text-white/55" : "text-ink-mute"}`}>
        {plages.map((p) => (
          <span key={p.level} style={{ width: `${p.a - p.de}%`, color: p.level === actif ? LEVEL_STYLE[p.level].color : undefined }} className={`truncate ${p.level === actif ? "font-bold" : ""}`}>
            {ETAT[p.level].mot}
          </span>
        ))}
      </div>
    </div>
  );
}

function Entete({ onOpen }: { onOpen: (id: string) => void }) {
  const { run, state, alerts } = useStore();
  if (!run || !state) return null;
  const idx = state.global_risk_index;
  const lvl = indexLevel(idx);
  const prev = run.timeline.length >= 2 ? run.timeline[run.timeline.length - 2].global_risk_index : null;
  const delta = prev === null ? null : idx - prev;
  const produits = state.nodes.filter((n) => n.type === "produit_fini" && (n.level === "warning" || n.level === "critical"));
  const maillons = alerts.filter((a) => a.node_type !== "produit_fini" && (a.level === "warning" || a.level === "critical"));
  const [debut, fin] = PHRASE[lvl];
  const top = [...maillons].sort((a, b) => b.priority - a.priority)[0];

  return (
    <section className="relative overflow-hidden rounded-[24px] p-6 text-white sm:p-8" style={{ background: C.nuit }}>
      <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 85% 30%, rgba(1,127,141,0.45), transparent 60%)" }} />
      <div className="relative grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70">Situation au {dateLongue(run.as_of)}</p>
          <h1 className="mt-4 text-4xl font-bold leading-[1.02] tracking-[-0.02em] sm:text-5xl" style={DISPLAY}>
            {debut} <It color={lvl === "ok" ? C.turquoise : lvl === "info" ? "#F2CD55" : lvl === "warning" ? "#FDBA74" : "#FDA4AF"}>{fin}</It>
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-white/80">
            {produits.length === 0 && maillons.length === 0
              ? "Aucune perturbation sérieuse n'est détectée autour de vos fournisseurs, ports et sites."
              : <>
                  {produits.length > 0 && <><b className="text-white">{pluriel(produits.length, "produit fini menacé", "produits finis menacés")}</b>{maillons.length ? ", " : "."}</>}
                  {maillons.length > 0 && <><b className="text-white">{pluriel(maillons.length, "maillon", "maillons")}</b> de la chaîne en alerte.</>}
                  {top && <> Le plus urgent : <button onClick={() => onOpen(top.node_id)} className="font-semibold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">{top.node_name}</button>.</>}
                </>}
          </p>
        </div>
        <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-white/70">Niveau de risque global</p>
              <p className="mt-1 flex items-baseline gap-1.5">
                <span className="tnum text-5xl font-bold tracking-tight" style={DISPLAY}>{Math.round(idx)}</span>
                <span className="text-sm text-white/60">sur 100</span>
              </p>
            </div>
            {delta !== null && (
              <span className="tnum inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-white/85">
                {Math.abs(delta) < 0.5 ? <Minus size={13} /> : delta > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                {Math.abs(delta) < 0.5 ? "stable depuis la veille" : `${delta > 0 ? "+" : "−"}${fmt1(Math.abs(delta))} depuis la veille`}
              </span>
            )}
          </div>
          <div className="mt-5">
            <Echelle indice={idx} sombre />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Familles de menace d'un maillon, à partir de ses signaux. */
function menaces(signals: CorrelatedSignal[]) {
  return [...new Set(signals.sort((a, b) => b.contribution - a.contribution).map((s) => MENACE[s.family] ?? s.family))];
}

function Priorites({ onOpen }: { onOpen: (id: string) => void }) {
  const { alerts, state, events } = useStore();
  const items = useMemo(() => alerts.filter((a) => a.node_type !== "produit_fini").sort((a, b) => b.priority - a.priority), [alerts]);
  const [tout, setTout] = useState(false);
  if (!state) return null;
  const parNoeud = new Map(state.nodes.map((n) => [n.id, n]));
  const signaux = events?.signals ?? [];
  const visibles = tout ? items : items.slice(0, 5);

  return (
    <Bloc sur="Ce qui se passe" titre="À traiter en priorité"
      action={items.length > 5 ? <button onClick={() => setTout(!tout)} className="text-sm font-semibold text-[#01545D] hover:underline">{tout ? "Réduire" : `Voir les ${items.length}`}</button> : undefined}>
      {items.length === 0 ? (
        <p className="rounded-xl bg-[#F4F1EA] px-4 py-6 text-center text-sm text-ink-soft">Aucun fournisseur, port ou site n'est en difficulté aujourd'hui.</p>
      ) : (
        <ol className="divide-y" style={{ borderColor: C.filet }}>
          {visibles.map((a, i) => {
            const n = parNoeud.get(a.node_id);
            const sig = signaux.filter((s) => s.node_id === a.node_id);
            const m = menaces(sig);
            const produits = productsDownstream(state.nodes, state.edges, a.node_id);
            const ricochet = sig.length === 0 && a.path_names.length > 1;
            return (
              <li key={a.id} className="border-[#E4DDCF]">
                <button onClick={() => onOpen(a.node_id)} className="group grid w-full grid-cols-[28px_1fr_auto] items-start gap-3 py-4 text-left first:pt-0">
                  <span className="tnum pt-0.5 text-sm font-bold text-ink-mute" style={DISPLAY}>{String(i + 1).padStart(2, "0")}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink group-hover:text-[#01545D]">{a.node_name}</span>
                    <span className="block text-xs text-ink-mute">{TYPE_MOT[a.node_type][0]}{lieu(n) ? ` · ${lieu(n)}` : ""}</span>
                    <span className="mt-2 block text-sm text-ink-soft">
                      {ricochet ? <>Touché par ricochet : difficulté en amont chez <b className="font-semibold text-ink">{a.path_names[0]}</b>.</> : m.join(" · ")}
                    </span>
                    <span className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-mute">
                      {produits.length > 0 && <span>Alimente {pluriel(produits.length, "produit", "produits")}</span>}
                      {n && n.stock_days > 0 && <span className="tnum">{n.stock_days} jours de stock</span>}
                      {sig.length > 0 && <span>Sources : {[...new Set(sig.flatMap((s) => s.agents))].map((g) => SOURCE_MOT[g]).join(", ")}</span>}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-2">
                    <Etat level={a.level} petit />
                    <ArrowRight size={15} className="text-ink-mute transition group-hover:translate-x-0.5 group-hover:text-ink" />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </Bloc>
  );
}

function Produits({ onOpen }: { onOpen: (id: string) => void }) {
  const { state } = useStore();
  if (!state) return null;
  const produits = state.nodes.filter((n) => n.type === "produit_fini").sort((a, b) => b.risk - a.risk);
  const nom = (id: string) => state.nodes.find((n) => n.id === id)?.name ?? id;
  return (
    <Bloc sur="Vos produits" titre="Produits finis">
      {produits.length === 0 ? <p className="text-sm text-ink-mute">Aucun produit fini déclaré.</p> : (
        <ul className="space-y-2">
          {produits.map((p) => (
            <li key={p.id}>
              <button onClick={() => onOpen(p.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-[#F4F1EA]">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full" style={{ background: LEVEL_STYLE[p.level].bg, color: LEVEL_STYLE[p.level].color }}>
                  <PackageCheck size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{p.name}</span>
                  <span className="block truncate text-xs text-ink-mute">
                    {p.level === "ok" ? "Production assurée" : p.path.length > 1 ? `Cause : ${nom(p.path[0])}` : ETAT[p.level].phrase}
                  </span>
                </span>
                <Etat level={p.level} petit />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Bloc>
  );
}

/** Plan d'action : solutions de repli calculées par le moteur pour le maillon le plus urgent. */
function PlanAction({ onOpen }: { onOpen: (id: string) => void }) {
  const { alerts, run } = useStore();
  const top = useMemo(() => alerts.filter((a) => a.node_type !== "produit_fini" && a.level !== "ok").sort((a, b) => b.priority - a.priority)[0], [alerts]);
  const [actions, setActions] = useState<MitigationAction[] | null>(null);
  useEffect(() => {
    setActions(null);
    if (!top) return;
    let annule = false;
    api.simulate(top.node_id, Math.max(0.5, top.risk))
      .then((r) => !annule && setActions(r.mitigation.actions))
      .catch(() => !annule && setActions([]));
    return () => {
      annule = true;
    };
  }, [top?.node_id, top?.risk, run?.as_of]);

  if (!top) return null;
  const utiles = (actions ?? []).filter((a) => a.kind !== "surveillance").slice(0, 4);
  return (
    <Bloc sur="Que faire" titre={<>Plan d'action pour <span className="text-[#01545D]">{top.node_name}</span></>}>
      {actions === null ? (
        <div className="space-y-2">{[0, 1, 2].map((k) => <div key={k} className="h-14 animate-pulse rounded-xl bg-[#F4F1EA]" />)}</div>
      ) : utiles.length === 0 ? (
        <p className="text-sm text-ink-soft">Aucune solution de repli n'est déclarée pour ce maillon. Identifiez un fournisseur ou un itinéraire alternatif.</p>
      ) : (
        <ol className="space-y-2.5">
          {utiles.map((a, k) => (
            <li key={k} className="flex gap-3 rounded-xl border px-3.5 py-3" style={{ borderColor: C.filet }}>
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: C.canard }}>{k + 1}</span>
              <span className="min-w-0 text-sm">
                <span className="block font-semibold text-ink">{ACTION_MOT[a.kind]}</span>
                <span className="mt-0.5 block leading-relaxed text-ink-soft">{sansCode(a.description)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <button onClick={() => onOpen(top.node_id)} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-[#01545D] hover:underline">
        Comprendre la situation <ArrowRight size={14} />
      </button>
    </Bloc>
  );
}

function Sources() {
  const { run, scenarios } = useStore();
  if (!run) return null;
  const notice = run.mode === "replay" && !run.fictional ? scenarios.find((s) => s.id === run.scenario)?.notice : undefined;
  const lignes = (["media", "weather", "finance"] as const).map((k) => ({ k, a: run.agents[k] }));
  const manque = lignes.filter((l) => l.a && l.a.status !== "success");
  return (
    <Bloc sur="Ce que nous surveillons" titre={pluriel(run.n_events, "information analysée", "informations analysées")}>
      <ul className="space-y-2 text-sm">
        {lignes.map(({ k, a }) => {
          const ok = a && a.status === "success";
          return (
            <li key={k} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-ink-soft">
                <span className="h-2 w-2 rounded-full" style={{ background: k === "media" ? C.moutarde : k === "weather" ? C.olive : C.canard }} />
                {SOURCE_MOT[k]}
              </span>
              <span className={`tnum text-xs ${ok ? "text-ink-mute" : "font-semibold text-orange-700"}`}>
                {!a ? "—" : ok ? pluriel(a.count, "élément", "éléments") : "indisponible"}
              </span>
            </li>
          );
        })}
      </ul>
      {manque.length > 0 && (
        <p className="mt-3 rounded-lg bg-orange-50 px-3 py-2 text-xs text-orange-900">
          Une source n'a pas répondu : le résultat est incomplet, ce n'est pas une absence de risque.
        </p>
      )}
      {run.mode === "replay" && run.range_start && (
        <p className="mt-3 text-xs text-ink-mute">Replay de vos collectes réelles du {dateLongue(run.range_start, false)} au {dateLongue(run.range_end, false)} : chaque jour avec ce qui avait été publié ce jour-là.</p>
      )}
      {run.fictional && <p className="mt-3 text-xs text-ink-mute">Scénario fictif écrit pour la démonstration : articles, mesures et entreprises sont inventés.</p>}
      {notice && <p className="mt-3 text-xs text-ink-mute">{notice}</p>}
    </Bloc>
  );
}

export default function Situation({ onOpen }: { onOpen: (id: string) => void }) {
  const { run } = useStore();
  return (
    <div className="space-y-5">
      <Entete onOpen={onOpen} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Priorites onOpen={onOpen} />
          <Bloc sur="Tendance" titre="Évolution du risque"
            action={run?.mode === "replay" ? <span className="text-xs text-ink-mute">Chaque jour, avec ce qui était connu ce jour-là</span> : undefined}>
            <RiskChart points={run?.timeline ?? []} />
          </Bloc>
        </div>
        <div className="space-y-5">
          <PlanAction onOpen={onOpen} />
          <Produits onOpen={onOpen} />
          <Sources />
        </div>
      </div>
    </div>
  );
}
