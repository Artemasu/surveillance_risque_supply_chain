// Bandeau du replay, commun à la vue client et à l'interface dev : historique réel sur une plage de dates (dates,
// raccourcis 7 j / 30 j / Tout, curseur daté) ou scénario de démonstration, et retour au direct.
import { ChevronDown, Loader2, Radio } from "lucide-react";
import { useEffect, useState } from "react";
import { dataApi, type ArchiveBounds } from "../../api_data";
import { aujourdhui, decalerJour, joursEntre, useStore } from "../../store";
import { C, dateLongue } from "./lib";

/** Curseur des jours du replay, graduations cliquables (dates de l'historique, ou J1… pour un scénario). */
function CurseurJours({ total, libelle }: { total: number; libelle: (j: number) => string }) {
  const st = useStore();
  const pct = total > 1 ? ((st.day - 1) / (total - 1)) * 100 : 100;
  const pas = Math.max(1, Math.ceil((total - 1) / 6));          // 7 graduations au plus
  const reperes = Array.from({ length: total }, (_, i) => i + 1).filter((j) => j === total || ((j - 1) % pas === 0 && total - j >= Math.ceil(pas / 2) + (pas > 1 ? 1 : 0)));
  return (
    <div className="relative flex-1 pb-4">
      <input type="range" className="range w-full" min={1} max={total} step={1} value={st.day} aria-label="Jour rejoué"
        onChange={(e) => st.setDay(Number(e.target.value))}
        style={{ ["--pct" as string]: `${pct}%`, ["--fill" as string]: C.canard, ["--track" as string]: "#CFC5B2", ["--thumb" as string]: C.canardFonce }} />
      <div className="absolute inset-x-[9px] bottom-0 h-4">
        {reperes.map((j) => (
          <button key={j} type="button" onClick={() => st.setDay(j)} aria-label={libelle(j)}
            className={`tnum absolute -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold ${j === st.day ? "text-ink" : "text-ink-mute hover:text-ink-soft"}`}
            style={{ left: `${total > 1 ? ((j - 1) / (total - 1)) * 100 : 0}%` }}>
            {libelle(j)}
          </button>
        ))}
      </div>
    </div>
  );
}

const jourCourt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/** Bandeau du replay (fonction secondaire) : historique réel sur une plage de dates, ou scénario écrit. */
export default function Replay({ onDirect, choixChaine = false, largeur = "max-w-[1280px]" }: { onDirect: () => void; choixChaine?: boolean; largeur?: string }) {
  const st = useStore();
  const archiveSel = st.replaySource === "archive";
  const sc = st.scenarios.find((s) => s.id === st.scenarioId);
  const [bornes, setBornes] = useState<ArchiveBounds | null>(null);
  useEffect(() => {
    if (!archiveSel) return;
    let annule = false;
    dataApi.archive(st.topologyRef || null).then((b) => !annule && setBornes(b)).catch(() => !annule && setBornes(null));
    return () => {
      annule = true;
    };
  }, [archiveSel, st.topologyRef, st.run?.as_of]);
  if (st.mode !== "replay") return null;

  const auj = aujourdhui();
  const maxJours = bornes?.max_days ?? 92;
  const premier = bornes?.first ?? undefined;
  // dates saisies : bornées (début ≤ fin ≤ aujourd'hui, 92 jours au plus) pour ne jamais lancer une plage refusée
  const changerDebut = (v: string) => {
    if (!v) return;
    let fin = st.rangeEnd < v ? v : st.rangeEnd;
    if (joursEntre(v, fin) > maxJours) fin = decalerJour(v, maxJours - 1);
    st.setRange(v, fin > auj ? auj : fin);
  };
  const changerFin = (v: string) => {
    if (!v) return;
    const fin = v > auj ? auj : v;
    let debut = st.rangeStart > fin ? fin : st.rangeStart;
    if (joursEntre(debut, fin) > maxJours) debut = decalerJour(fin, -(maxJours - 1));
    st.setRange(debut, fin);
  };
  const raccourci = (n: number | "tout") => {
    const debut = n === "tout" ? (premier ?? decalerJour(auj, -11)) : decalerJour(auj, -(n - 1));
    st.setRange(joursEntre(debut, auj) > maxJours ? decalerJour(auj, -(maxJours - 1)) : debut, auj);
  };
  const choisirSource = (src: "archive" | "scenario") => {
    st.setReplaySource(src);
    if (src === "archive") st.setRange(st.rangeStart, st.rangeEnd);
    else st.setScenarioId(st.scenarioId || st.scenarios[0]?.id || "");
  };

  const total = archiveSel ? joursEntre(st.rangeStart, st.rangeEnd) : sc?.days ?? 1;
  const dateJour = archiveSel ? decalerJour(st.rangeStart, st.day - 1)
    : sc?.start_date ? decalerJour(sc.start_date, st.day - 1) : null;
  const histoire = archiveSel ? null : sc?.storyline?.[String(st.day)];
  const champ = "rounded-lg border border-ink/15 bg-white px-2 py-1 text-sm text-ink focus:border-[#017F8D] focus:outline-none";

  return (
    <div className="border-b" style={{ background: "#ECE6DA", borderColor: C.filet }}>
      <div className={`mx-auto ${largeur} space-y-3 px-4 py-3 sm:px-6`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="shrink-0 rounded-full bg-[#0F172A] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.14em] text-white">Replay</span>
          <div role="tablist" aria-label="Que rejouer" className="inline-flex rounded-full bg-white/70 p-0.5 text-xs">
            {([["archive", "Historique réel"], ["scenario", "Scénario de démonstration"]] as const).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={st.replaySource === v} onClick={() => choisirSource(v)}
                className={`rounded-full px-3 py-1 font-semibold transition ${st.replaySource === v ? "bg-[#0F172A] text-white" : "text-ink-soft hover:text-ink"}`}>
                {l}
              </button>
            ))}
          </div>
          {archiveSel && choixChaine && st.topologies.length > 1 && (
            <label className="relative">
              <span className="sr-only">Chaîne rejouée</span>
              <select value={st.topologyRef} onChange={(e) => st.setTopologyRef(e.target.value)}
                className="max-w-[220px] cursor-pointer appearance-none truncate rounded-lg border border-ink/15 bg-white py-1 pl-2 pr-7 text-sm font-semibold text-ink focus:border-[#017F8D] focus:outline-none">
                {st.topologies.map((t) => <option key={t.ref ?? ""} value={t.ref ?? ""}>{t.company || t.name}</option>)}
              </select>
              <ChevronDown size={14} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-mute" />
            </label>
          )}
          {archiveSel ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
              <label className="flex items-center gap-1.5">Du
                <input type="date" className={champ} value={st.rangeStart} min={premier} max={auj} onChange={(e) => changerDebut(e.target.value)} />
              </label>
              <label className="flex items-center gap-1.5">au
                <input type="date" className={champ} value={st.rangeEnd} min={st.rangeStart} max={auj} onChange={(e) => changerFin(e.target.value)} />
              </label>
              <span className="flex gap-1">
                {([[7, "7 j"], [30, "30 j"], ["tout", "Tout"]] as const).map(([n, l]) => (
                  <button key={l} onClick={() => raccourci(n)} className="rounded-full px-2 py-0.5 text-xs font-semibold text-ink-soft ring-1 ring-ink/15 hover:bg-white hover:text-ink">{l}</button>
                ))}
              </span>
            </div>
          ) : (
            <label className="min-w-0">
              <span className="sr-only">Scénario</span>
              <select value={st.scenarioId} onChange={(e) => st.setScenarioId(e.target.value)}
                className="w-full max-w-[280px] cursor-pointer truncate appearance-none bg-transparent pr-1 text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-4 focus:outline-none">
                {st.scenarios.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="grid items-center gap-x-6 gap-y-2 lg:grid-cols-[minmax(320px,560px)_1fr_auto]">
          {total > 1 ? (
            <div className="flex items-center gap-3">
              <span className="tnum w-[96px] shrink-0 text-sm">
                <b className="text-ink">{dateJour ? jourCourt(dateJour) : `Jour ${st.day}`}</b>
                <span className="block text-[11px] text-ink-mute">jour {st.day} sur {total}</span>
              </span>
              <CurseurJours total={total} libelle={(j) => (archiveSel ? jourCourt(decalerJour(st.rangeStart, j - 1)) : `J${j}`)} />
              {st.loading && <Loader2 size={15} className="shrink-0 animate-spin text-ink-mute" />}
            </div>
          ) : <span className="text-sm text-ink-mute">Une seule journée sélectionnée.</span>}
          {archiveSel ? (
            <p className="text-sm leading-snug text-ink-soft">
              {!bornes ? "Lecture de l'historique…" : !bornes.ready
                ? "Aucune collecte enregistrée pour cette entreprise : chaque analyse en direct alimente l'historique."
                : <>Chaque jour est recalculé avec ce qui avait été publié ce jour-là. Historique de cette entreprise : <b className="font-semibold text-ink">{bornes.n_articles} articles</b> et {bornes.n_events} événements, depuis le {dateLongue(bornes.first, false)}.</>}
            </p>
          ) : histoire ? <p className="text-sm leading-snug text-ink-soft lg:line-clamp-2" title={histoire}>{histoire}</p> : <span />}
          <button onClick={onDirect} className="inline-flex shrink-0 items-center gap-1.5 justify-self-start whitespace-nowrap rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink/30 lg:justify-self-end">
            <Radio size={13} /> Revenir au direct
          </button>
        </div>
      </div>
    </div>
  );
}

