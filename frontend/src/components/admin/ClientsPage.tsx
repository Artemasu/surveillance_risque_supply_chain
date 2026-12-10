// Back-office commercial « Clients » (comptes équipe) : vue d'ensemble, liste filtrable, fiche avec contrat, agents
// inclus, prochaine action et journal des échanges. Inspiré du back-office RISE, adapté à A.E.G.I.S. :
//   - un client inscrit garde la main sur son identité (fiche d'inscription) : l'équipe ne la modifie pas ;
//   - le back-office ne montre jamais la chaîne d'un client, seulement sa taille ;
//   - « Suspendu » et « Perdu » ferment la connexion du client (vérifié par l'API à la connexion).
import {
  AlertTriangle, ArrowLeft, Briefcase, CalendarClock, Check, Download, Euro, Loader2, Network, Plus, RefreshCw, Search,
  Trash2, UserPlus, Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../../api";
import {
  AGENTS_CRM, OFFRES, STATUTS, TYPES_ECHANGE, contactNom, dateCourte, depuis, euros, identiteDe, joursAvant, offreLabel,
  statutDe, suiviDe, typeEchangeLabel, type ClientCrm, type ClientDetail, type Identite, type Statut, type Suivi,
  type TypeEchange,
} from "../../crm";
import { AGENT_STYLE } from "../../theme";
import { AgentBadge, Card, Empty, Segmented } from "../ui";
import { Kpi } from "../viz";

type Ecran = { nom: "ensemble" } | { nom: "liste" } | { nom: "fiche"; id: string } | { nom: "nouveau" };

const champ = "input !py-1.5";
const listeDeroulante = "select !py-1.5";

function Pastille({ statut }: { statut: Statut }) {
  const s = statutDe(statut);
  return <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold" style={{ background: s.bg, color: s.fg }}>{s.label}</span>;
}

function Agents({ agents }: { agents: ClientCrm["agents"] }) {
  return (
    <span className="inline-flex gap-1">
      {AGENTS_CRM.map((a) => (
        <span key={a.id} title={`${AGENT_STYLE[a.agent].label} : ${agents[a.id] ? "inclus" : "non inclus"}`}
          className="h-2.5 w-2.5 rounded-full ring-1" style={{ background: agents[a.id] ? AGENT_STYLE[a.agent].dot : "transparent", borderColor: AGENT_STYLE[a.agent].dot, boxShadow: `inset 0 0 0 1px ${AGENT_STYLE[a.agent].dot}` }} />
      ))}
    </span>
  );
}

function Echeance({ jours, seuil = 7 }: { jours: number | null; seuil?: number }) {
  if (jours == null) return null;
  const cls = jours < 0 ? "text-rose-700" : jours <= seuil ? "text-amber-700" : "text-ink-mute";
  return <span className={`text-[11.5px] font-semibold ${cls}`}>{jours < 0 ? `en retard de ${-jours} j` : jours === 0 ? "aujourd'hui" : `dans ${jours} j`}</span>;
}

function Message({ erreur, info }: { erreur?: string | null; info?: string | null }) {
  if (erreur) return <p role="alert" className="rounded-xl border border-orange-100 bg-orange-50/70 px-4 py-2.5 text-sm text-orange-900">{erreur}</p>;
  if (info) return <p role="status" className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{info}</p>;
  return null;
}

// --------------------------------------------------------------------------- vue d'ensemble
function VueEnsemble({ clients, ouvrir }: { clients: ClientCrm[]; ouvrir: (id: string) => void }) {
  const ouverts = clients.filter((c) => c.statut === "actif" || c.statut === "essai");
  const stats = useMemo(() => ({
    actifs: clients.filter((c) => c.statut === "actif").length,
    essais: clients.filter((c) => c.statut === "essai").length,
    prospects: clients.filter((c) => c.statut === "prospect").length,
    revenu: clients.filter((c) => c.statut === "actif").reduce((n, c) => n + (c.montant_annuel ?? 0), 0),
    inscriptions30: clients.filter((c) => c.inscrit && (joursAvant(c.cree_le) ?? -999) >= -30).length,
    inscrits: clients.filter((c) => c.inscrit).length,
  }), [clients]);
  const actions = useMemo(() => clients.filter((c) => c.prochaine_action.texte)
    .map((c) => ({ c, j: joursAvant(c.prochaine_action.date) }))
    .sort((a, b) => (a.j ?? 9999) - (b.j ?? 9999)).slice(0, 8), [clients]);
  const renouvellements = useMemo(() => ouverts.map((c) => ({ c, j: joursAvant(c.contrat_fin) }))
    .filter((x) => x.j != null && x.j <= 90).sort((a, b) => (a.j as number) - (b.j as number)), [ouverts]);
  const enRetard = actions.filter((a) => a.j != null && a.j < 0).length;
  const activite = useMemo(() => ouverts.filter((c) => c.inscrit)
    .sort((a, b) => (a.derniere_connexion ?? "").localeCompare(b.derniere_connexion ?? "")).slice(0, 8), [ouverts]);
  const max = Math.max(1, ...STATUTS.map((s) => clients.filter((c) => c.statut === s.id).length));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={Users} label="Clients actifs" value={stats.actifs} sub={`${stats.essais} en essai · ${stats.prospects} prospect${stats.prospects > 1 ? "s" : ""}`} />
        <Kpi icon={Euro} label="Revenu annuel" value={euros(stats.revenu)} sub="contrats des clients actifs, HT" />
        <Kpi icon={UserPlus} label="Inscriptions (30 j)" value={stats.inscriptions30} sub={`${stats.inscrits} espace${stats.inscrits > 1 ? "s" : ""} créé${stats.inscrits > 1 ? "s" : ""} au total`} />
        <Kpi icon={CalendarClock} label="À traiter" value={enRetard + renouvellements.length} tone={enRetard + renouvellements.length ? "watch" : "ink"}
          sub={`${enRetard} relance${enRetard > 1 ? "s" : ""} en retard · ${renouvellements.length} renouvellement${renouvellements.length > 1 ? "s" : ""} sous 90 j`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Prochaines actions" icon={CalendarClock}>
          {actions.length === 0 ? <Empty>Aucune action planifiée : ajoutez-en une depuis une fiche client.</Empty> : (
            <ul className="divide-y divide-line">
              {actions.map(({ c, j }) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                  <button className="min-w-0 text-left" onClick={() => ouvrir(c.id)}>
                    <span className="font-semibold text-ink hover:underline">{c.societe}</span>
                    <span className="block truncate text-xs text-ink-soft">{c.prochaine_action.texte}</span>
                  </button>
                  <span className="shrink-0 text-right text-xs text-ink-mute">{dateCourte(c.prochaine_action.date)}<br /><Echeance jours={j} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Renouvellements (90 jours)" icon={RefreshCw}>
          {renouvellements.length === 0 ? <Empty>Aucun contrat n'arrive à échéance.</Empty> : (
            <ul className="divide-y divide-line">
              {renouvellements.map(({ c, j }) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                  <button className="text-left font-semibold text-ink hover:underline" onClick={() => ouvrir(c.id)}>{c.societe}</button>
                  <span className="text-right text-xs text-ink-mute">{euros(c.montant_annuel)} · {dateCourte(c.contrat_fin)}<br /><Echeance jours={j} seuil={30} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Entonnoir commercial" icon={Briefcase}>
          <ul className="space-y-2.5">
            {STATUTS.map((s) => {
              const n = clients.filter((c) => c.statut === s.id).length;
              return (
                <li key={s.id} className="grid grid-cols-[92px_1fr_32px] items-center gap-3 text-sm">
                  <span className="font-semibold text-ink-soft">{s.label}</span>
                  <span className="h-3 overflow-hidden rounded-full bg-slate-100">
                    <span className="block h-full rounded-full" style={{ width: `${(n / max) * 100}%`, background: s.fg, opacity: 0.75 }} />
                  </span>
                  <span className="tnum text-right font-semibold">{n}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[11.5px] text-ink-mute">Prospect → Essai à l'inscription sur le site (même adresse e-mail) ; Essai → Actif à la signature.</p>
        </Card>
        <Card title="Usage des espaces" icon={Network}>
          {activite.length === 0 ? <Empty>Aucun espace client ouvert.</Empty> : (
            <ul className="divide-y divide-line">
              {activite.map((c) => {
                const j = joursAvant(c.derniere_connexion);
                const dormant = j == null || j < -14;
                return (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                    <button className="text-left font-semibold text-ink hover:underline" onClick={() => ouvrir(c.id)}>{c.societe}</button>
                    <span className={`text-xs ${dormant ? "font-semibold text-amber-700" : "text-ink-mute"}`}>
                      {dormant && <AlertTriangle size={12} className="mr-1 inline" />}dernière connexion : {depuis(c.derniere_connexion)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-[11.5px] text-ink-mute">Les espaces les moins utilisés d'abord : au-delà de 14 jours sans connexion, une relance s'impose.</p>
        </Card>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- liste
function Liste({ clients, ouvrir }: { clients: ClientCrm[]; ouvrir: (id: string) => void }) {
  const [statut, setStatut] = useState<Statut | "tous">("tous");
  const [q, setQ] = useState("");
  const [secteur, setSecteur] = useState("");
  const secteurs = useMemo(() => [...new Set(clients.map((c) => c.secteur).filter(Boolean))].sort(), [clients]);
  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase();
    return clients.filter((c) => (statut === "tous" || c.statut === statut) && (!secteur || c.secteur === secteur)
      && (!t || [c.societe, c.secteur, c.pays, contactNom(c.contact), c.contact.email, c.origine].join(" ").toLowerCase().includes(t)));
  }, [clients, statut, q, secteur]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par statut">
        {[{ id: "tous" as const, label: "Tous", n: clients.length }, ...STATUTS.map((s) => ({ id: s.id, label: s.label, n: clients.filter((c) => c.statut === s.id).length }))].map((t) => (
          <button key={t.id} onClick={() => setStatut(t.id)} aria-pressed={statut === t.id}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 transition ${statut === t.id ? "bg-[#061417] text-white ring-[#061417]" : "bg-white text-ink-soft ring-line hover:ring-slate-300"}`}>
            {t.label} <span className="tnum ml-1 opacity-70">{t.n}</span>
          </button>
        ))}
      </div>
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <label className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-mute" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Société, contact, pays, origine…" aria-label="Rechercher un client" className="input !w-72 !py-1.5 pl-8" />
          </label>
          <select value={secteur} onChange={(e) => setSecteur(e.target.value)} className="select !w-52 !py-1.5" aria-label="Filtrer par secteur">
            <option value="">Tous les secteurs</option>
            {secteurs.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <span className="ml-auto text-xs text-ink-mute">{visibles.length} affiché{visibles.length > 1 ? "s" : ""}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-[0.08em] text-ink-mute">
              <tr>
                {["Client", "Statut", "Offre", "Agents", "Chaîne", "Fin de contrat", "Montant annuel", "Dernière connexion", "Contact"].map((h) => (
                  <th key={h} scope="col" className={`px-3 py-2 font-semibold ${h === "Montant annuel" ? "text-right" : ""}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visibles.map((c) => {
                const j = joursAvant(c.contrat_fin);
                return (
                  <tr key={c.id} onClick={() => ouvrir(c.id)} className="cursor-pointer hover:bg-[#F4F1EA]/60">
                    <td className="px-3 py-2.5">
                      <button className="font-semibold text-ink hover:underline" onClick={(e) => { e.stopPropagation(); ouvrir(c.id); }}>{c.societe}</button>
                      <span className="block text-xs text-ink-mute">{[c.secteur, c.taille, c.pays].filter(Boolean).join(" · ") || "—"}{c.inscrit ? "" : " · sans espace"}</span>
                    </td>
                    <td className="px-3 py-2.5"><Pastille statut={c.statut} /></td>
                    <td className="px-3 py-2.5 text-ink-soft">{offreLabel(c.offre)}</td>
                    <td className="px-3 py-2.5"><Agents agents={c.agents} /></td>
                    <td className="tnum px-3 py-2.5 text-ink-soft">{c.chaine ? `${c.chaine.maillons} maillons` : "—"}</td>
                    <td className="px-3 py-2.5 text-ink-soft">{dateCourte(c.contrat_fin)}{j != null && j <= 60 && (c.statut === "actif" || c.statut === "essai") && <span className="block"><Echeance jours={j} seuil={30} /></span>}</td>
                    <td className="tnum px-3 py-2.5 text-right">{euros(c.montant_annuel)}</td>
                    <td className="px-3 py-2.5 text-ink-soft">{c.inscrit ? depuis(c.derniere_connexion) : "—"}</td>
                    <td className="px-3 py-2.5 text-ink-soft">{contactNom(c.contact) || "—"}{c.contact.email && <span className="block text-xs text-ink-mute">{c.contact.email}</span>}</td>
                  </tr>
                );
              })}
              {visibles.length === 0 && <tr><td colSpan={9} className="px-3 py-8 text-center text-sm text-ink-mute">Aucun client ne correspond.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// --------------------------------------------------------------------------- formulaire
function Champ({ label, aide, children, large = false }: { label: string; aide?: string; children: ReactNode; large?: boolean }) {
  return (
    <label className={`block ${large ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-xs font-semibold text-ink-soft">{label}</span>
      {children}
      {aide && <span className="mt-1 block text-[11px] text-ink-mute">{aide}</span>}
    </label>
  );
}

function Bloc({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <fieldset className="card p-5">
      <legend className="sr-only">{titre}</legend>
      <h3 className="mb-3 font-display text-sm font-bold text-ink">{titre}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

const SUIVI_VIDE: Suivi = {
  statut: "prospect", offre: null, agents: { medias: true, meteo: true, finance: true }, montant_annuel: null, contrat_debut: null,
  contrat_fin: null, origine: "", prochaine_action: { date: null, texte: "" }, notes: "",
};
const IDENTITE_VIDE: Identite = { societe: "", secteur: "", pays: "", taille: null, contact: { prenom: "", nom: "", email: "", fonction: "", telephone: "" } };

function Formulaire({ suivi, identite, inscrit, nouveau, enCours, onSuivi, onIdentite, onValider, onAnnuler }: {
  suivi: Suivi; identite: Identite; inscrit: boolean; nouveau: boolean; enCours: boolean;
  onSuivi: (s: Suivi) => void; onIdentite: (i: Identite) => void; onValider: () => void; onAnnuler?: () => void;
}) {
  const s = <K extends keyof Suivi>(k: K, v: Suivi[K]) => onSuivi({ ...suivi, [k]: v });
  const i = <K extends keyof Identite>(k: K, v: Identite[K]) => onIdentite({ ...identite, [k]: v });
  const c = (k: keyof Identite["contact"], v: string) => onIdentite({ ...identite, contact: { ...identite.contact, [k]: v } });
  const statuts = STATUTS.filter((x) => !(inscrit && x.id === "prospect"));

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onValider(); }}>
      <Bloc titre="Entreprise et contact">
        {inscrit ? (
          <div className="sm:col-span-2 rounded-xl bg-slate-50 p-3 text-sm text-ink-soft">
            <p><b className="text-ink">{identite.societe}</b> · {[identite.secteur, identite.taille, identite.pays].filter(Boolean).join(" · ")}</p>
            <p className="mt-1">{contactNom(identite.contact)}{identite.contact.fonction ? `, ${identite.contact.fonction}` : ""} · {identite.contact.email}</p>
            <p className="mt-2 text-[11.5px] text-ink-mute">Renseigné par le client à son inscription : lui seul peut le modifier (ses données, RGPD).</p>
          </div>
        ) : (
          <>
            <Champ label="Société *"><input required minLength={2} className={champ} value={identite.societe} onChange={(e) => i("societe", e.target.value)} /></Champ>
            <Champ label="Secteur"><input className={champ} value={identite.secteur} onChange={(e) => i("secteur", e.target.value)} placeholder="ex. Pharmacie, automobile…" /></Champ>
            <Champ label="Pays"><input className={champ} value={identite.pays} onChange={(e) => i("pays", e.target.value)} /></Champ>
            <Champ label="Taille">
              <select className={listeDeroulante} value={identite.taille ?? ""} onChange={(e) => i("taille", e.target.value || null)}>
                <option value="">—</option>
                {["TPE", "PME", "ETI", "Grande entreprise"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Champ>
            <Champ label="Prénom du contact"><input className={champ} value={identite.contact.prenom} onChange={(e) => c("prenom", e.target.value)} /></Champ>
            <Champ label="Nom du contact"><input className={champ} value={identite.contact.nom} onChange={(e) => c("nom", e.target.value)} /></Champ>
            <Champ label="E-mail professionnel" aide="S'il s'inscrit avec cette adresse, son suivi passe automatiquement sur son espace.">
              <input type="email" className={champ} value={identite.contact.email} onChange={(e) => c("email", e.target.value)} />
            </Champ>
            <Champ label="Fonction"><input className={champ} value={identite.contact.fonction} onChange={(e) => c("fonction", e.target.value)} placeholder="ex. Directrice des achats" /></Champ>
            <Champ label="Téléphone"><input type="tel" className={champ} value={identite.contact.telephone} onChange={(e) => c("telephone", e.target.value)} /></Champ>
          </>
        )}
      </Bloc>

      <Bloc titre="Contrat">
        <Champ label="Statut" aide={statutDe(suivi.statut).aide}>
          <select className={listeDeroulante} value={suivi.statut} onChange={(e) => s("statut", e.target.value as Statut)}>
            {statuts.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </Champ>
        <Champ label="Offre">
          <select className={listeDeroulante} value={suivi.offre ?? ""} onChange={(e) => s("offre", (e.target.value || null) as Suivi["offre"])}>
            <option value="">—</option>
            {OFFRES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </Champ>
        <Champ label="Montant annuel HT (€)">
          <input type="number" min={0} step={100} className={champ} value={suivi.montant_annuel ?? ""} onChange={(e) => s("montant_annuel", e.target.value === "" ? null : Number(e.target.value))} />
        </Champ>
        <Champ label="Origine du contact"><input className={champ} value={suivi.origine} onChange={(e) => s("origine", e.target.value)} placeholder="ex. salon, recommandation, site…" /></Champ>
        <Champ label="Début de contrat"><input type="date" className={champ} value={suivi.contrat_debut ?? ""} onChange={(e) => s("contrat_debut", e.target.value || null)} /></Champ>
        <Champ label="Fin de contrat / renouvellement"><input type="date" className={champ} value={suivi.contrat_fin ?? ""} onChange={(e) => s("contrat_fin", e.target.value || null)} /></Champ>
        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-xs font-semibold text-ink-soft">Agents inclus dans l'offre</span>
          <div className="flex flex-wrap gap-2">
            {AGENTS_CRM.map((a) => (
              <label key={a.id} className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white py-1 pl-2 pr-1 ring-1 ring-line">
                <input type="checkbox" checked={suivi.agents[a.id]} onChange={(e) => s("agents", { ...suivi.agents, [a.id]: e.target.checked })} />
                <AgentBadge agent={a.agent} size="xs" muted={!suivi.agents[a.id]} />
              </label>
            ))}
          </div>
        </div>
      </Bloc>

      <Bloc titre="Suivi commercial">
        <Champ label="Prochaine action"><input className={champ} value={suivi.prochaine_action.texte} onChange={(e) => s("prochaine_action", { ...suivi.prochaine_action, texte: e.target.value })} placeholder="ex. Démo avec les achats, relance devis…" /></Champ>
        <Champ label="Date"><input type="date" className={champ} value={suivi.prochaine_action.date ?? ""} onChange={(e) => s("prochaine_action", { ...suivi.prochaine_action, date: e.target.value || null })} /></Champ>
        <Champ label="Notes internes" large><textarea rows={4} className="input" value={suivi.notes} onChange={(e) => s("notes", e.target.value)} /></Champ>
      </Bloc>

      <div className="flex justify-end gap-2">
        {onAnnuler && <button type="button" className="btn-ghost" onClick={onAnnuler}>Annuler</button>}
        <button type="submit" disabled={enCours} className="btn rounded-full bg-[#ECB920] font-bold text-[#0F172A] hover:bg-[#F2C94C]">
          {enCours ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {nouveau ? "Créer le prospect" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}

// --------------------------------------------------------------------------- fiche
function Fiche({ id, retour, apresChangement }: { id: string; retour: () => void; apresChangement: () => void }) {
  const [c, setC] = useState<ClientDetail | null>(null);
  const [suivi, setSuivi] = useState<Suivi>(SUIVI_VIDE);
  const [identite, setIdentite] = useState<Identite>(IDENTITE_VIDE);
  const [onglet, setOnglet] = useState<"fiche" | "suivi" | "espace">("fiche");
  const [note, setNote] = useState<{ type: Exclude<TypeEchange, "systeme">; texte: string }>({ type: "appel", texte: "" });
  const [msg, setMsg] = useState<{ erreur?: string | null; info?: string | null }>({});
  const [enCours, setEnCours] = useState(false);
  const [confirmer, setConfirmer] = useState(false);

  const charger = useCallback((d: ClientDetail) => { setC(d); setSuivi(suiviDe(d)); setIdentite(identiteDe(d)); }, []);
  useEffect(() => {
    api.crmClient(id).then(charger).catch((e) => setMsg({ erreur: (e as Error).message }));
  }, [id, charger]);

  if (!c) return msg.erreur ? <Message erreur={msg.erreur} /> : <div className="card p-8 text-center text-sm text-ink-mute">Chargement…</div>;
  const j = joursAvant(c.contrat_fin);

  const enregistrer = async () => {
    setEnCours(true);
    try {
      charger(await api.crmEnregistrer(c.id, suivi, c.inscrit ? undefined : identite));
      setMsg({ info: "Fiche enregistrée." });
      apresChangement();
    } catch (e) {
      setMsg({ erreur: (e as Error).message });
    } finally {
      setEnCours(false);
    }
  };
  const ajouterNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.texte.trim()) return;
    try {
      charger(await api.crmEchange(c.id, note.type, note.texte.trim()));
      setNote({ ...note, texte: "" });
      apresChangement();
    } catch (err) {
      setMsg({ erreur: (err as Error).message });
    }
  };
  const supprimer = async () => {
    try {
      if (c.inscrit) await api.supprimerClient(c.id);
      else await api.crmSupprimerProspect(c.id);
      apresChangement();
      retour();
    } catch (err) {
      setMsg({ erreur: (err as Error).message });
    }
  };
  const exporter = async () => {
    try {
      const data = await api.exportClient(c.id);
      const lien = document.createElement("a");
      lien.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      lien.download = `aegis_${c.societe.replace(/\W+/g, "_")}_donnees.json`;
      lien.click();
      URL.revokeObjectURL(lien.href);
    } catch (err) {
      setMsg({ erreur: (err as Error).message });
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <button onClick={retour} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-mute hover:text-ink"><ArrowLeft size={13} /> Clients</button>
        <h2 className="mt-1 flex flex-wrap items-center gap-3 font-display text-2xl font-bold tracking-tight text-ink">{c.societe} <Pastille statut={c.statut} /></h2>
        <p className="text-sm text-ink-soft">{[c.secteur, c.taille, c.pays].filter(Boolean).join(" · ")}{c.inscrit ? ` · inscrit le ${dateCourte(c.cree_le)}` : ` · prospect depuis le ${dateCourte(c.cree_le)}`}</p>
      </div>
      <Message {...msg} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={CalendarClock} label="Contrat" value={<span className="text-base">{dateCourte(c.contrat_debut)} → {dateCourte(c.contrat_fin)}</span>}
          sub={j == null ? "pas de date de fin" : j < 0 ? `expiré depuis ${-j} j` : `renouvellement dans ${j} j`} />
        <Kpi icon={Euro} label="Montant annuel HT" value={<span className="text-base">{euros(c.montant_annuel)}</span>} sub={`offre ${offreLabel(c.offre)}`} />
        <Kpi icon={Briefcase} label="Prochaine action" value={<span className="text-base">{c.prochaine_action.texte || "—"}</span>} sub={c.prochaine_action.date ? dateCourte(c.prochaine_action.date) : "non planifiée"} />
        <Kpi icon={Network} label="Espace" value={<span className="text-base">{c.chaine ? `${c.chaine.maillons} maillons · ${c.chaine.liens} liens` : "pas d'espace"}</span>}
          sub={c.inscrit ? `${c.chaine?.gabarit ? "chaîne type à compléter · " : ""}dernière connexion : ${depuis(c.derniere_connexion)}` : "sera créé à son inscription"} />
      </div>

      <Segmented value={onglet} onChange={setOnglet} options={[
        { value: "fiche", label: "Fiche" },
        { value: "suivi", label: `Suivi (${c.nb_echanges})` },
        { value: "espace", label: c.inscrit ? "Espace et données" : "Données" },
      ]} />

      {onglet === "fiche" && (
        <Formulaire suivi={suivi} identite={identite} inscrit={c.inscrit} nouveau={false} enCours={enCours}
          onSuivi={setSuivi} onIdentite={setIdentite} onValider={enregistrer} onAnnuler={() => charger(c)} />
      )}

      {onglet === "suivi" && (
        <Card title="Journal des échanges">
          <form className="mb-4 flex flex-wrap gap-2" onSubmit={ajouterNote}>
            <select className="select !w-40 !py-1.5" value={note.type} onChange={(e) => setNote({ ...note, type: e.target.value as typeof note.type })} aria-label="Type d'échange">
              {TYPES_ECHANGE.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <input className="input !py-1.5 min-w-[240px] flex-1" value={note.texte} onChange={(e) => setNote({ ...note, texte: e.target.value })} placeholder="Compte rendu, décision, relance…" aria-label="Contenu de l'échange" />
            <button type="submit" disabled={!note.texte.trim()} className="btn rounded-full bg-[#ECB920] font-bold text-[#0F172A] hover:bg-[#F2C94C]"><Plus size={15} /> Ajouter</button>
          </form>
          {c.journal.length === 0 ? <Empty>Aucun échange enregistré.</Empty> : (
            <ol className="relative space-y-3 border-l-2 border-[#E4DDCF] pl-4">
              {c.journal.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[23px] top-1.5 h-3 w-3 rounded-full ring-2 ring-white" style={{ background: e.type === "systeme" ? "#94A3B8" : "#017F8D" }} />
                  <p className="text-[11.5px] text-ink-mute">{new Date(e.date).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })} · {typeEchangeLabel(e.type)} · {e.auteur}</p>
                  <p className={`text-sm ${e.type === "systeme" ? "text-ink-mute" : "text-ink"}`}>{e.texte}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}

      {onglet === "espace" && (
        <Card title={c.inscrit ? "Espace et données personnelles" : "Données du prospect"}>
          <div className="space-y-2 text-sm text-ink-soft">
            {c.inscrit ? (
              <>
                <p>Notice d'information acceptée : version <b>{String(c.espace?.consentements?.version_notice ?? "—")}</b>, le {dateCourte(String(c.espace?.consentements?.horodatage ?? ""))}.</p>
                <p>Conservation jusqu'au <b>{dateCourte(c.conservation_jusqu_au)}</b> sans activité (3 ans), puis suppression automatique.</p>
                <p className="text-[11.5px] text-ink-mute">Le contenu de sa chaîne et ses analyses ne sont pas visibles ici : ils restent dans son espace.</p>
              </>
            ) : (
              <p>Prospect sans compte. Données conservées jusqu'au <b>{dateCourte(c.conservation_jusqu_au)}</b> : 3 ans après le dernier échange (recommandation CNIL).</p>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {c.inscrit && <button className="btn-ghost" onClick={exporter}><Download size={15} /> Exporter ses données</button>}
            {!confirmer ? (
              <button className="btn border border-rose-200 bg-white text-rose-700 hover:bg-rose-50" onClick={() => setConfirmer(true)}>
                <Trash2 size={15} /> {c.inscrit ? "Supprimer son espace (effacement)" : "Supprimer le prospect"}
              </button>
            ) : (
              <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-900">
                {c.inscrit ? "Fiche, chaîne, scénario et suivi commercial seront définitivement supprimés." : "La fiche et le journal du prospect seront définitivement supprimés."}
                <div className="mt-2 flex gap-2">
                  <button className="btn bg-rose-600 px-2.5 py-1 text-xs text-white hover:bg-rose-700" onClick={supprimer}>Supprimer définitivement</button>
                  <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setConfirmer(false)}>Annuler</button>
                </div>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

function NouveauProspect({ retour, cree }: { retour: () => void; cree: (id: string) => void }) {
  const [suivi, setSuivi] = useState<Suivi>(SUIVI_VIDE);
  const [identite, setIdentite] = useState<Identite>(IDENTITE_VIDE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const valider = async () => {
    setEnCours(true);
    try {
      cree((await api.crmCreer(identite, suivi)).id);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnCours(false);
    }
  };
  return (
    <div className="space-y-4">
      <div>
        <button onClick={retour} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-mute hover:text-ink"><ArrowLeft size={13} /> Clients</button>
        <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink">Nouveau prospect</h2>
        <p className="text-sm text-ink-soft">Une entreprise démarchée, sans espace. Elle crée son espace elle-même en s'inscrivant sur le site.</p>
      </div>
      <Message erreur={erreur} />
      <Formulaire suivi={suivi} identite={identite} inscrit={false} nouveau enCours={enCours}
        onSuivi={setSuivi} onIdentite={setIdentite} onValider={valider} onAnnuler={retour} />
    </div>
  );
}

// --------------------------------------------------------------------------- page
export default function ClientsPage() {
  const [ecran, setEcran] = useState<Ecran>({ nom: "ensemble" });
  const [clients, setClients] = useState<ClientCrm[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      setClients(await api.crmClients());
      setErreur(null);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setChargement(false);
    }
  }, []);
  useEffect(() => { charger(); }, [charger]);
  const ouvrir = (id: string) => setEcran({ nom: "fiche", id });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-ink">Gestion des clients</h1>
          <p className="text-sm text-ink-soft">Suivi commercial : prospects, essais, contrats et échanges. Visible par l'équipe seulement.</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-ghost" onClick={charger} disabled={chargement}><RefreshCw size={15} className={chargement ? "animate-spin" : ""} /> Actualiser</button>
          <button className="btn rounded-full bg-[#ECB920] font-bold text-[#0F172A] hover:bg-[#F2C94C]" onClick={() => setEcran({ nom: "nouveau" })}><Plus size={15} /> Nouveau prospect</button>
        </div>
      </div>
      <Message erreur={erreur} />
      {(ecran.nom === "ensemble" || ecran.nom === "liste") && (
        <Segmented value={ecran.nom} onChange={(v) => setEcran({ nom: v })} options={[
          { value: "ensemble", label: "Vue d'ensemble" },
          { value: "liste", label: `Clients (${clients.length})` },
        ]} />
      )}
      {ecran.nom === "ensemble" && <VueEnsemble clients={clients} ouvrir={ouvrir} />}
      {ecran.nom === "liste" && <Liste clients={clients} ouvrir={ouvrir} />}
      {ecran.nom === "fiche" && <Fiche key={ecran.id} id={ecran.id} retour={() => setEcran({ nom: "liste" })} apresChangement={charger} />}
      {ecran.nom === "nouveau" && <NouveauProspect retour={() => setEcran({ nom: "liste" })} cree={(id) => { charger(); ouvrir(id); }} />}
    </div>
  );
}
