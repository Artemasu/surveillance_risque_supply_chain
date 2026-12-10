import { AnimatePresence, motion } from "framer-motion";
import { Banknote, Briefcase, CloudSun, Database, History, LayoutDashboard, Loader2, Network, Play, PlugZap } from "lucide-react";
import { API_URL } from "./api";
import ChainView from "./components/ChainView";
import Companion from "./components/Companion";
import Dashboard from "./components/Dashboard";
import EvidenceDrawer from "./components/EvidenceDrawer";
import Header from "./components/Header";
import { Suspense, lazy } from "react";

// Pages des volets Météo et Finance et de l'historique : chargées à la demande (Recharts, MapLibre).
const WeatherPage = lazy(() => import("./components/WeatherPage"));
const FinancePage = lazy(() => import("./components/FinancePage"));
const HistoryPage = lazy(() => import("./components/HistoryPage"));
const DatabasePage = lazy(() => import("./components/DatabasePage"));
const ClientsPage = lazy(() => import("./components/admin/ClientsPage"));
const PageLoading = () => <div className="card p-8 text-center text-sm text-ink-mute">Chargement…</div>;
import { AgentBadge, Segmented } from "./components/ui";
import { session } from "./session";
import { useStore } from "./store";
import { useUiMode } from "./uiMode";
import ClientApp from "./components/client/ClientApp";
import Reglages from "./components/reglages/Reglages";

function Welcome() {
  const { launch, loading, apiDown, mode, scenarios, scenarioId } = useStore();
  const sc = scenarios.find((s) => s.id === scenarioId);
  if (apiDown) {
    return (
      <div className="card mx-auto mt-10 max-w-xl p-8 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-50 text-ink-mute ring-1 ring-line">
          <PlugZap size={22} />
        </div>
        <h2 className="mt-4 text-lg font-bold">L'API ne répond pas</h2>
        <p className="mt-2 text-sm text-ink-soft">
          Le front-end attend le backend FastAPI sur <code className="rounded bg-slate-100 px-1.5">{API_URL}</code>.
        </p>
        <pre className="mt-4 rounded-xl bg-slate-50 p-3 text-left text-xs text-ink-soft">uvicorn src.api.main:app --port 8000</pre>
        <button className="btn-ghost mx-auto mt-4" onClick={() => window.location.reload()}>
          Réessayer
        </button>
      </div>
    );
  }
  return (
    <div className="mx-auto mt-10 max-w-2xl overflow-hidden rounded-[24px] text-white" style={{ background: "radial-gradient(ellipse at 85% 20%, rgba(1,127,141,0.45), transparent 60%), #061417" }}>
      <div className="p-10 text-center">
        <h2 className="text-3xl font-bold tracking-tight">Bienvenue dans la <span style={{ fontFamily: '"Instrument Serif", Georgia, serif', fontStyle: "italic", fontWeight: 400, color: "#5FC4CF" }}>tour de contrôle</span></h2>
        <p className="mx-auto mt-3 max-w-md text-sm text-white/75">
          Trois agents surveillent votre chaîne d'approvisionnement. Le moteur de graphe corrèle leurs signaux et propage le risque jusqu'à vos produits finis.
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <AgentBadge agent="media" />
          <AgentBadge agent="finance" />
          <AgentBadge agent="weather" />
        </div>
        <button onClick={() => launch()} disabled={loading} className="btn mx-auto mt-6 rounded-full bg-[#ECB920] px-5 py-2.5 font-bold text-[#0F172A] hover:bg-[#F2C94C]">
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Play size={15} fill="currentColor" />}
          {loading ? "Analyse en cours…" : mode === "replay" ? "Lancer le replay" : "Lancer l'analyse live"}
        </button>
        {mode === "replay" && sc && <p className="mt-3 text-xs text-white/60">{sc.title}</p>}
      </div>
    </div>
  );
}

export default function App() {
  const [ui] = useUiMode();
  return (
    <>
      {ui === "client" ? <ClientApp /> : <DevApp />}
      {/* réglages « Entreprises et chaînes », ouverts depuis le menu du compte, dans les deux modes */}
      <Reglages />
    </>
  );
}

/** Interface complète (mode dev) : pilotage des scénarios, graphes, volets Météo / Finance, historique, base. */
function DevApp() {
  const { run, state, error, view, setView, apiDown } = useStore();
  const profil = session.profil();

  return (
    <div className="dev-da min-h-screen bg-[#F4F1EA] pb-24">
      <Header />
      <main className="mx-auto max-w-[1440px] px-4 pr-[104px] pt-6 sm:px-6 sm:pr-[120px]">
        <AnimatePresence>
          {error && (
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-4 rounded-xl border border-orange-100 bg-orange-50/70 px-4 py-2.5 text-sm text-orange-900">
              {error}
            </motion.div>
          )}
        </AnimatePresence>
        {apiDown ? (
          <Welcome />
        ) : (
          <>
            <div className="mb-5 flex items-center justify-between overflow-x-auto">
              <Segmented
                value={view}
                onChange={setView}
                options={[
                  { value: "dashboard", label: "Tour de contrôle", icon: LayoutDashboard },
                  { value: "chain", label: "Chaîne & simulation", icon: Network },
                  { value: "weather", label: "Météo", icon: CloudSun },
                  { value: "finance", label: "Marchés & fournisseurs", icon: Banknote },
                  { value: "history", label: "Historique", icon: History },
                  // explorateur de toute la base : réservé aux comptes équipe
                  ...(profil?.role === "equipe" ? [{ value: "database" as const, label: "Base & Graphe", icon: Database }] : []),
                  // back-office commercial : réservé aux comptes équipe
                  ...(profil?.role === "equipe" ? [{ value: "clients" as const, label: "Clients", icon: Briefcase }] : []),
                ]}
              />
            </div>
            <AnimatePresence mode="wait">
              <motion.div key={view} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
                <Suspense fallback={<PageLoading />}>
                  {view === "weather" ? <WeatherPage /> : view === "finance" ? <FinancePage /> : view === "history" ? <HistoryPage /> : view === "database" ? <DatabasePage /> : view === "clients" ? <ClientsPage />
                    : !run || !state ? <Welcome /> : view === "dashboard" ? <Dashboard /> : <ChainView />}
                </Suspense>
              </motion.div>
            </AnimatePresence>
          </>
        )}
        <footer className="mt-10 text-center text-[11px] text-ink-mute">
          A.E.G.I.S. · API {API_URL} · <a className="underline decoration-dotted" href={`${API_URL}/docs`} target="_blank" rel="noreferrer">documentation OpenAPI</a>
        </footer>
      </main>
      <EvidenceDrawer />
      <Companion />
    </div>
  );
}
