// Interface client : la même direction artistique que la vitrine (barre nuit, fond crème, bleu canard, Space Grotesk),
// trois écrans seulement et aucun réglage technique. Le mode dev garde l'interface complète.
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, History, Loader2, PlugZap, Radio, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { session } from "../../session";
import { aujourdhui, decalerJour, joursEntre, useStore } from "../../store";
import { dataApi, type ArchiveBounds } from "../../api_data";
import { useUiMode } from "../../uiMode";
import Companion from "../Companion";
import { Compte } from "../Header";
import EtSi from "./EtSi";
import Fiche from "./Fiche";
import MaChaine from "./MaChaine";
import Situation from "./Situation";
import { C, DISPLAY, It, ModeSwitch, dateLongue } from "./lib";

const CLE_DEMO = "aegis.client.demo";

/** Chaîne surveillée en direct. Un compte client n'en voit qu'une (l'API filtre) : simple libellé. Un compte qui en
 *  voit plusieurs (équipe, démonstration) choisit l'entreprise ici ; le choix relance l'analyse en direct. */
function SelecteurChaine({ onChoix }: { onChoix: (ref: string) => void }) {
  const st = useStore();
  const profil = session.profil();
  const [ouvert, setOuvert] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fermer = (e: MouseEvent) => !zone.current?.contains(e.target as Node) && setOuvert(false);
    const echap = (e: KeyboardEvent) => e.key === "Escape" && setOuvert(false);
    document.addEventListener("mousedown", fermer);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("mousedown", fermer);
      document.removeEventListener("keydown", echap);
    };
  }, []);
  const libelle = (t: (typeof st.topologies)[number]) => t.company || t.name;
  const actuelle = st.topologies.find((t) => (t.ref ?? "") === st.topologyRef);
  const titre = st.mode === "replay" && st.replaySource === "scenario" ? st.run?.topology_name : actuelle ? libelle(actuelle) : st.run?.topology_name;
  if (st.topologies.length <= 1 || (st.mode === "replay" && st.replaySource === "scenario")) {
    return <span className="block max-w-[240px] truncate text-[11px] text-white/60">{profil?.societe || titre || "Votre chaîne"}</span>;
  }
  return (
    <div ref={zone} className="relative">
      <button onClick={() => setOuvert(!ouvert)} aria-haspopup="listbox" aria-expanded={ouvert} disabled={st.loading}
        title="Changer d'entreprise"
        className="flex max-w-[260px] items-center gap-1 text-left text-[11px] text-white/70 hover:text-white disabled:opacity-60">
        <span className="truncate">{titre || "Choisir une entreprise"}</span>
        <ChevronDown size={12} className={`shrink-0 transition ${ouvert ? "rotate-180" : ""}`} />
      </button>
      {ouvert && (
        <ul role="listbox" aria-label="Entreprise surveillée"
          className="absolute left-0 top-7 z-50 w-[340px] overflow-hidden rounded-2xl border bg-white p-1.5 text-ink shadow-2xl" style={{ borderColor: C.filet }}>
          <li className="px-3 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-mute">Entreprise surveillée</li>
          {st.topologies.map((t) => {
            const ref = t.ref ?? "";
            const actif = ref === st.topologyRef;
            return (
              <li key={ref || "defaut"} role="option" aria-selected={actif}>
                <button onClick={() => { setOuvert(false); if (!actif) onChoix(ref); }}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-[#F4F1EA] ${actif ? "bg-[#F4F1EA]" : ""}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{libelle(t)}</span>
                    <span className="block truncate text-xs text-ink-mute">{t.company ? `${t.name} · ` : ""}{t.nodes} maillons</span>
                  </span>
                  {actif && <Check size={16} className="mt-0.5 shrink-0" style={{ color: C.canard }} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type Onglet = "situation" | "chaine" | "simulation";
const ONGLETS: { v: Onglet; label: string }[] = [
  { v: "situation", label: "Situation" },
  { v: "chaine", label: "Ma chaîne" },
  { v: "simulation", label: "Et si… ?" },
];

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
        style={{ ["--pct" as string]: `${pct}%`, ["--fill" as string]: C.canard, ["--thumb" as string]: C.canardFonce }} />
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
function Replay({ onDirect }: { onDirect: () => void }) {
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
      <div className="mx-auto max-w-[1280px] space-y-3 px-4 py-3 sm:px-6">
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
          <button onClick={onDirect} className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink/30">
            <Radio size={13} /> Revenir au direct
          </button>
        </div>
        <div className="grid items-center gap-x-6 gap-y-2 lg:grid-cols-[minmax(320px,560px)_1fr]">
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
        </div>
      </div>
    </div>
  );
}

function Accueil() {
  const { launch, loading, apiDown, mode } = useStore();
  const profil = session.profil();
  if (apiDown) {
    return (
      <div className="mx-auto mt-16 max-w-lg rounded-[24px] border bg-white p-8 text-center" style={{ borderColor: C.filet }}>
        <PlugZap className="mx-auto text-ink-mute" size={24} />
        <h1 className="mt-4 text-2xl font-bold text-ink" style={DISPLAY}>Service momentanément indisponible</h1>
        <p className="mt-2 text-sm text-ink-soft">Nous n'arrivons pas à joindre le serveur d'analyse. Réessayez dans un instant.</p>
        <button onClick={() => window.location.reload()} className="mt-6 rounded-full border border-line px-5 py-2.5 text-sm font-semibold hover:bg-slate-50">Réessayer</button>
      </div>
    );
  }
  return (
    <div className="mx-auto mt-10 max-w-2xl rounded-[24px] p-10 text-center text-white" style={{ background: C.nuit }}>
      <h1 className="text-4xl font-bold leading-tight tracking-tight" style={DISPLAY}>
        Bonjour{profil?.role === "client" && profil.nom ? ` ${profil.nom.split(" ")[0]}` : ""}. <It color={C.turquoise}>Où en est votre chaîne ?</It>
      </h1>
      <p className="mx-auto mt-4 max-w-md text-white/75">
        {mode === "live"
          ? "Nous consultons en direct la presse, la météo et les marchés autour de chacun de vos fournisseurs. Cela peut prendre une minute."
          : "Préparation du replay…"}
      </p>
      <button onClick={() => launch()} disabled={loading} className="mt-8 inline-flex min-h-[48px] items-center gap-2 rounded-full px-6 py-3 font-bold text-[#0F172A] transition hover:-translate-y-0.5 disabled:opacity-70" style={{ background: C.moutarde }}>
        {loading ? <Loader2 size={17} className="animate-spin" /> : <RefreshCw size={17} />}
        {loading ? "Analyse en cours…" : "Analyser ma chaîne"}
      </button>
    </div>
  );
}

export default function ClientApp() {
  const st = useStore();
  const [ui, setUi] = useUiMode();
  const [onglet, setOnglet] = useState<Onglet>("situation");
  const [fiche, setFiche] = useState<string | null>(null);
  const [simule, setSimule] = useState<string | null>(null);
  const ouvrir = useCallback((id: string) => setFiche(id), []);
  const fermer = useCallback(() => setFiche(null), []);
  const aller = (o: Onglet) => {
    setOnglet(o);
    window.scrollTo({ top: 0 });
  };

  // Le direct (live) est la fonction principale : la vue client s'y ouvre toujours ; la démonstration (replay)
  // est une option que l'on choisit, mémorisée le temps de l'onglet.
  const [demo, setDemoRaw] = useState(() => sessionStorage.getItem(CLE_DEMO) === "1");
  const setDemo = (v: boolean) => {
    setDemoRaw(v);
    try {
      sessionStorage.setItem(CLE_DEMO, v ? "1" : "0");
    } catch {
      /* stockage indisponible */
    }
    window.scrollTo({ top: 0 });
  };
  const voulu = demo ? "replay" : "live";
  const charge = !!st.health;            // configuration initiale lue sur l'API
  useEffect(() => {
    if (charge && st.mode !== voulu) st.setMode(voulu);
  }, [charge, st.mode, voulu, st.setMode]);

  // Analyse automatique dès que la sélection (direct, ou scénario et jour) n'a pas encore été analysée : le client
  // n'a rien à lancer. Délai court : faire glisser le curseur des jours ne lance qu'une analyse. Une sélection déjà
  // tentée n'est pas relancée d'elle-même (pas de boucle si l'analyse échoue ; « Actualiser » reste disponible).
  const tentee = useRef<string | null>(null);
  const cle = st.mode === "live" ? `live|${st.topologyRef}`
    : st.replaySource === "archive" ? `archive|${st.topologyRef}|${st.rangeStart}|${st.rangeEnd}|${st.day}`
    : `scenario|${st.scenarioId}|${st.day}`;
  useEffect(() => {
    if (!charge || st.apiDown || st.mode !== voulu || !st.dirty || st.loading || tentee.current === cle) return;
    if (st.mode === "replay" && st.replaySource === "scenario" && !st.scenarioId) return;
    const t = setTimeout(() => {
      tentee.current = cle;
      st.launch({ reuse: st.mode === "live" });     // retour au direct : collecte récente du serveur si elle existe
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [charge, cle, st.dirty, st.loading, st.mode, voulu, st.launch]);

  // On n'affiche que des résultats du bon mode : jamais une démonstration sous l'étiquette « En direct ».
  // ni les résultats d'une autre entreprise pendant le changement de chaîne.
  const pret = !st.apiDown && st.run && st.state && (st.run.mode === "live") === (st.mode === "live") && st.mode === voulu
    && (st.mode === "replay" || (st.run.topology ?? "") === st.topologyRef);

  return (
    <div className="min-h-screen pb-28" style={{ background: C.creme }}>
      <header className="sticky top-0 z-30 text-white" style={{ background: C.nuit }}>
        <div className="mx-auto flex max-w-[1280px] items-center gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/15">
              <img src={`${import.meta.env.BASE_URL}copilot/slime_calm_idle.png`} alt="" draggable={false} className="slime-sprite block select-none" style={{ width: 33 }} />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block text-[15px] font-bold tracking-[0.08em]" style={DISPLAY}>A.E.G.I.S.</span>
              <span className="hidden lg:block"><SelecteurChaine onChoix={(ref) => { st.setTopologyRef(ref); window.scrollTo({ top: 0 }); }} /></span>
            </span>
          </div>

          <nav className="ml-2 hidden items-center gap-1 md:flex" aria-label="Sections">
            {ONGLETS.map((o) => (
              <button key={o.v} onClick={() => aller(o.v)} aria-current={onglet === o.v ? "page" : undefined}
                className={`relative whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold transition ${onglet === o.v ? "text-white" : "text-white/60 hover:text-white"}`}>
                {o.label}
                {onglet === o.v && <motion.span layoutId="onglet-client" className="absolute inset-x-3 -bottom-[13px] h-[2px] rounded-full" style={{ background: C.turquoise }} />}
              </button>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2.5">
            {!demo ? (
              <>
                <span className="hidden items-center gap-2 whitespace-nowrap text-xs text-white/70 xl:inline-flex">
                  <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: C.turquoise }} /><span className="relative h-2 w-2 rounded-full" style={{ background: C.turquoise }} /></span>
                  En direct{st.run?.mode === "live" && st.run.as_of ? ` · ${dateLongue(st.run.as_of, false)}` : ""}
                </span>
                <button onClick={() => { st.setReplaySource("archive"); st.setRange(st.rangeStart, st.rangeEnd); setDemo(true); }} className="hidden rounded-full px-3 py-1.5 text-xs font-semibold text-white/70 ring-1 ring-white/15 hover:text-white hover:ring-white/30 sm:inline-flex sm:items-center sm:gap-1.5"
                  title="Rejouer jour par jour l'historique réel de vos collectes, ou un scénario de démonstration">
                  <History size={13} /> Replay
                </button>
              </>
            ) : (
              <span className="hidden whitespace-nowrap text-xs text-white/60 xl:inline">Replay{st.run?.as_of ? ` · ${dateLongue(st.run.as_of, false)}` : ""}</span>
            )}
            <button onClick={() => st.launch()} disabled={st.loading || !!st.apiDown}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-full px-4 text-sm font-bold text-[#0F172A] transition hover:bg-[#F2C94C] disabled:opacity-70" style={{ background: C.moutarde }}>
              {st.loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              <span className="hidden sm:inline">{st.loading ? "Analyse…" : "Actualiser"}</span>
            </button>
            <ModeSwitch mode={ui} onChange={setUi} sombre />
            <Compte />
          </div>
        </div>
        {/* onglets sur petit écran */}
        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden" aria-label="Sections">
          {ONGLETS.map((o) => (
            <button key={o.v} onClick={() => aller(o.v)} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold ${onglet === o.v ? "bg-white text-ink" : "text-white/70"}`}>{o.label}</button>
          ))}
        </nav>
        {st.loading && <motion.div className="h-[2px]" style={{ background: C.turquoise }} initial={{ width: "0%" }} animate={{ width: "90%" }} transition={{ duration: 8, ease: "easeOut" }} />}
      </header>

      {demo && <Replay onDirect={() => setDemo(false)} />}

      <main className="mx-auto max-w-[1280px] px-4 pr-[104px] pt-6 sm:px-6 sm:pr-[120px]">
        {st.error && (
          <div className="mb-5 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            L'analyse n'a pas pu aboutir. Réessayez dans un instant ; si le problème persiste, contactez votre interlocuteur A.E.G.I.S.
          </div>
        )}
        {!pret ? <Accueil /> : (
          <AnimatePresence mode="wait">
            <motion.div key={`${onglet}|${st.run?.topology ?? ""}|${st.run?.mode}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: st.loading ? 0.55 : 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              {onglet === "situation" ? <Situation onOpen={ouvrir} />
                : onglet === "chaine" ? <MaChaine onOpen={ouvrir} />
                : <EtSi depart={simule} />}
            </motion.div>
          </AnimatePresence>
        )}
      </main>

      <Fiche nodeId={fiche} onClose={fermer} onSimuler={(id) => { setFiche(null); setSimule(id); aller("simulation"); }} />
      <Companion />
    </div>
  );
}
