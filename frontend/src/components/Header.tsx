// Barre supérieure de pilotage : mode, scénario + jour (replay) ou topologie (live), LLM local, lancement.
import { motion } from "framer-motion";
import { Briefcase, Building2, ChevronDown, Cpu, Download, History, Loader2, LogOut, Play, Radio, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { session } from "../session";
import { useStore } from "../store";
import { AGENTS, AGENT_STYLE } from "../theme";

const ARCHIVE = "__archive__";
import { AGENT_ICON, Segmented } from "./ui";
import { setUiMode, useUiMode } from "../uiMode";
import { ModeSwitch } from "./client/lib";
import Replay from "./client/ReplayBar";
import { ouvrirReglages } from "./reglages/Reglages";

function Select({ value, onChange, children, label, sombre = false }: { value: string; onChange: (v: string) => void; children: React.ReactNode; label: string; sombre?: boolean }) {
  return (
    <label className="relative block min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <select
        className={sombre
          ? "w-full appearance-none truncate rounded-full border border-white/15 bg-white/10 py-2 pl-3.5 pr-8 text-sm font-medium text-white [color-scheme:dark] focus:border-[#5FC4CF] focus:outline-none focus-visible:outline-none focus-visible:shadow-none [&>option]:bg-[#0B2328] [&>option]:text-white"
          : "select truncate"}
        value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <ChevronDown size={15} className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 ${sombre ? "text-white/60" : "text-ink-mute"}`} />
    </label>
  );
}

function SourceDots() {
  const { run } = useStore();
  return (
    <div className="flex items-center gap-1.5" title="État des trois sources au dernier lancement">
      {AGENTS.map((a) => {
        const s = AGENT_STYLE[a];
        const Icon = AGENT_ICON[a];
        const sum = run?.agents[a];
        const state = !sum ? "idle" : sum.status !== "success" ? "down" : sum.degraded ? "partial" : "ok";
        const title = !sum
          ? `${s.label} : pas encore lancé`
          : `${s.label} : ${state === "down" ? "indisponible" : state === "partial" ? "partiel" : "OK"} · ${sum.count} événement(s)${sum.message ? ` · ${sum.message}` : ""}`;
        return (
          <span
            key={a}
            title={title}
            className={`relative grid h-8 w-8 place-items-center rounded-full border transition ${state === "idle" ? "opacity-40" : ""}`}
            style={{ background: state === "down" ? "#F8FAFC" : s.bg, borderColor: state === "down" ? "#CBD5E1" : s.border, color: state === "down" ? "#94A3B8" : s.text }}
          >
            <Icon size={14} strokeWidth={2.2} />
            {state !== "idle" && state !== "ok" && (
              <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white" style={{ background: state === "down" ? "#94A3B8" : "#D97706" }} />
            )}
          </span>
        );
      })}
    </div>
  );
}

/** Menu du compte : identité, droits RGPD (export, suppression) pour un client, déconnexion. */
export function Compte() {
  const profil = session.profil();
  const { setView } = useStore();
  const [ouvert, setOuvert] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fermer = (e: MouseEvent) => !zone.current?.contains(e.target as Node) && (setOuvert(false), setConfirmer(false));
    document.addEventListener("mousedown", fermer);
    return () => document.removeEventListener("mousedown", fermer);
  }, []);
  if (!profil) return null;
  const initiales = profil.nom.split(/\s+/).map((m) => m[0]).join("").slice(0, 2).toUpperCase();

  const exporter = async () => {
    try {
      const data = await api.exportClient(profil.client_id!);
      const lien = document.createElement("a");
      lien.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      lien.download = "aegis_mes_donnees.json";
      lien.click();
      URL.revokeObjectURL(lien.href);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const supprimer = async () => {
    try {
      await api.supprimerClient(profil.client_id!);
      session.fermer();
      window.location.hash = "#/";
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  return (
    <div ref={zone} className="relative">
      <button onClick={() => setOuvert(!ouvert)} className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-xs font-bold text-white ring-1 ring-white/25 hover:bg-white/20" title={profil.email} aria-expanded={ouvert}>
        {initiales || "?"}
      </button>
      {ouvert && (
        <div className="card absolute right-0 top-11 z-40 w-72 p-2 text-left text-ink shadow-soft">
          <div className="border-b border-line px-3 pb-3 pt-2">
            <p className="text-sm font-bold">{profil.nom}</p>
            <p className="truncate text-xs text-ink-mute">{profil.email}</p>
            <p className="mt-1 text-xs text-ink-soft">{profil.role === "equipe" ? "Équipe A.E.G.I.S. · toutes les chaînes" : profil.societe}</p>
          </div>
          <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { setOuvert(false); ouvrirReglages(); }}>
            <Building2 size={15} className="text-ink-mute" /> {profil.role === "client" ? "Ma chaîne d'approvisionnement" : "Entreprises et chaînes"}
          </button>
          {profil.role === "equipe" && (
            <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { setOuvert(false); setUiMode("dev"); setView("clients"); }}>
              <Briefcase size={15} className="text-ink-mute" /> Gestion des clients
            </button>
          )}
          {profil.role === "client" && (
            <>
              <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={exporter}>
                <Download size={15} className="text-ink-mute" /> Exporter mes données
              </button>
              {!confirmer ? (
                <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-rose-700 hover:bg-rose-50" onClick={() => setConfirmer(true)}>
                  <Trash2 size={15} /> Supprimer mon espace
                </button>
              ) : (
                <div className="m-1 rounded-lg bg-rose-50 p-3 text-xs text-rose-900">
                  Votre fiche, votre chaîne et votre scénario seront définitivement supprimés.
                  <div className="mt-2 flex gap-2">
                    <button className="btn bg-rose-600 px-2.5 py-1 text-xs text-white hover:bg-rose-700" onClick={supprimer}>Supprimer</button>
                    <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setConfirmer(false)}>Annuler</button>
                  </div>
                </div>
              )}
            </>
          )}
          {message && <p className="px-3 py-1 text-xs text-orange-800">{message}</p>}
          <button className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { session.fermer(); window.location.hash = "#/"; }}>
            <LogOut size={15} className="text-ink-mute" /> Se déconnecter
          </button>
        </div>
      )}
    </div>
  );
}

export default function Header() {
  const st = useStore();
  const [ui, setUi] = useUiMode();
  const archiveSel = st.replaySource === "archive";
  const scenario = st.scenarios.find((s) => s.id === st.scenarioId);
  // replay historique : la chaîne et la plage de dates se choisissent dans le bandeau du replay
  const choisirReplay = (v: string) => {
    if (v === ARCHIVE) {
      st.setReplaySource("archive");
      st.setRange(st.rangeStart, st.rangeEnd);
    } else {
      st.setReplaySource("scenario");
      st.setScenarioId(v);
    }
  };
  // Modèle réellement actif, lu sur /health (jamais figé dans le code) : « auto / qwen2.5:3b » sans OLLAMA_MODEL.
  const active = st.health?.llm_model_active || st.health?.llm_model;
  const llmLabel = active ? `${st.health?.llm_auto ? "auto / " : ""}${active}` : "Ollama";

  return (
    <header className="barre-nuit sticky top-0 z-30 bg-[#061417] text-white">
      <div className="mx-auto flex max-w-[1440px] flex-nowrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <div className="flex shrink-0 items-center gap-2.5 pr-1" title="A.E.G.I.S. — Automated Early-warning & Graph Intelligence for Supply-chain">
          {/* Logo : le slime calme du Copilot, en pixel art net (classe slime-sprite = image-rendering: pixelated). */}
          <div className="grid h-9 w-9 place-items-center overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/15">
            <img
              src={`${import.meta.env.BASE_URL}copilot/slime_calm_idle.png`}
              alt="A.E.G.I.S."
              draggable={false}
              className="slime-sprite block select-none"
              style={{ width: 33 }}
            />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="font-display text-[15px] font-bold tracking-[0.08em]">A.E.G.I.S.</div>
            <div className="hidden max-w-[22rem] truncate text-[11px] font-medium text-white/60 2xl:block">Automated Early-warning & Graph Intelligence for Supply-chain</div>
          </div>
        </div>

        <div className="shrink-0">
          <Segmented
            sombre
            value={st.mode}
            onChange={st.setMode}
            options={[
              { value: "replay", label: "Replay", icon: History },
              { value: "live", label: "Live", icon: Radio },
            ]}
          />
        </div>

        <div className="flex min-w-0 max-w-[260px] flex-1 items-center gap-3 truncate">
          {st.mode === "replay" ? (
            <Select sombre label="Scénario" value={archiveSel ? ARCHIVE : st.scenarioId} onChange={choisirReplay}>
              <option value={ARCHIVE}>Historique réel (collectes archivées)</option>
              {st.scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fictional ? "Fictif · " : ""}
                  {s.title}
                </option>
              ))}
            </Select>
          ) : (
            <Select sombre label="Topologie" value={st.topologyRef} onChange={st.setTopologyRef}>
              {st.topologies.map((t) => (
                <option key={t.ref ?? ""} value={t.ref ?? ""}>
                  {t.company ? `${t.company} — ` : ""}
                  {t.name} ({t.nodes} nœuds)
                </option>
              ))}
            </Select>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => st.setUseLlm(!st.useLlm)}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-2 text-xs font-semibold transition ${st.useLlm ? "border-[#5FC4CF]/60 bg-[#5FC4CF]/15 text-white" : "border-white/15 bg-white/5 text-white/65 hover:text-white"}`}
            title={`Extraction des événements médias par LLM local (${llmLabel}). Les 6 groupes d'articles les plus pertinents passent par le LLM (15 s max chacun, 30 s au total) ; le reste et toute panne basculent sur la baseline NLP.`}
            aria-pressed={st.useLlm}
          >
            <Cpu size={14} />
            LLM local
            <span className={`relative h-4 w-7 rounded-full transition ${st.useLlm ? "bg-[#5FC4CF]" : "bg-white/20"}`}>
              <motion.span layout className="absolute top-0.5 h-3 w-3 rounded-full bg-white shadow" style={{ left: st.useLlm ? 14 : 2 }} />
            </span>
          </button>
          <SourceDots />
          <ModeSwitch mode={ui} onChange={setUi} sombre />
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => st.launch()}
            disabled={st.loading || !!st.apiDown}
            className="btn relative whitespace-nowrap rounded-full bg-[#ECB920] font-bold text-[#0F172A] hover:bg-[#F2C94C]"
          >
            {st.loading ? <Loader2 size={16} className="animate-spin" /> : st.run && !st.dirty ? <RefreshCw size={15} /> : <Play size={15} fill="currentColor" />}
            {st.loading ? "Analyse en cours…" : st.run && !st.dirty ? "Relancer" : "Lancer l'analyse"}
            {st.dirty && st.run && !st.loading && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-[#061417] bg-white" title="Sélection modifiée depuis la dernière analyse" />}
          </motion.button>
          <Compte />
        </div>
      </div>

      {/* bandeau du replay : le même que la vue client (dates, raccourcis, curseur daté), chaîne au choix */}
      {st.mode === "replay" && (archiveSel || scenario) && <Replay onDirect={() => st.setMode("live")} choixChaine largeur="max-w-[1440px]" />}
    </header>
  );
}
