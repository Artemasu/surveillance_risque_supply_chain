// Réglages « Entreprises et chaînes » : ajouter une entreprise, la renommer, et décrire sa chaîne (matières premières,
// fournisseurs, ports, hubs, usines, produits finis, liens d'approvisionnement et de secours) sans écrire de YAML.
// Ouvert depuis le menu du compte (initiales en haut à droite), en vue client comme en mode dev.
// Le serveur complète et vérifie la chaîne (src/chaines.py) : identifiants, parts à 100 %, absence de boucle.
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Building2, Check, ChevronDown, Loader2, LocateFixed, Pencil, Plus, Trash2, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../../api";
import { session } from "../../session";
import { useStore } from "../../store";
import type { ChaineDoc, ChaineLien, ChaineNoeud, NodeState, NodeType, Topology } from "../../types";
import OntologyGraph, { ShapeLegend } from "../OntologyGraph";
import { C, DISPLAY, It, TYPE_MOT } from "../client/lib";

const EVENEMENT = "aegis-reglages";
/** Ouvre les réglages (depuis le menu du compte). */
export const ouvrirReglages = () => window.dispatchEvent(new Event(EVENEMENT));

const TYPES: NodeType[] = ["matiere_premiere", "fournisseur", "port", "hub", "usine", "produit_fini"];
const AIDE: Record<NodeType, string> = {
  matiere_premiere: "Ce qui entre au tout début de la chaîne : métaux, chimie, verre, silicium…",
  fournisseur: "Les entreprises qui vous livrent des composants ou des matières transformées.",
  port: "Les ports par lesquels passent vos marchandises.",
  hub: "Plateformes logistiques, aéroports de fret, entrepôts de transit.",
  usine: "Vos propres sites de production ou d'assemblage.",
  produit_fini: "Ce que vous vendez : chaque produit est relié à l'usine qui le fabrique.",
};
const IMPORTANCE: { v: number; mot: string }[] = [
  { v: 0.4, mot: "Faible" }, { v: 0.6, mot: "Moyenne" }, { v: 0.8, mot: "Forte" }, { v: 1, mot: "Vitale" },
];
const motImportance = (c?: number) => IMPORTANCE.reduce((a, b) => (Math.abs(b.v - (c ?? 0.6)) < Math.abs(a.v - (c ?? 0.6)) ? b : a)).mot;
const lieuDe = (n: ChaineNoeud) => [n.place, n.country].filter(Boolean).join(", ");

type Onglet = NodeType | "liens" | "secours" | "apercu";

const champ = "w-full rounded-xl border border-[#E4DDCF] bg-white px-3 py-2 text-sm text-ink placeholder:text-ink-mute focus:border-[#017F8D] focus:outline-none";
const bouton = "inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition disabled:opacity-50";
const principal = `${bouton} bg-[#ECB920] font-bold text-[#0F172A] hover:bg-[#F2C94C]`;
const secondaire = `${bouton} border border-[#E4DDCF] bg-white text-ink-soft hover:text-ink`;

function Etiquette({ titre, aide, children }: { titre: string; aide?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-semibold text-ink">{titre}</span>
      {aide && <span className="ml-1.5 text-xs text-ink-mute">{aide}</span>}
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

function Selecteur({ value, onChange, children }: { value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <div className="relative">
      <select className={`${champ} appearance-none pr-8`} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
      <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-mute" />
    </div>
  );
}

// --------------------------------------------------------------------------- formulaire d'un maillon
function FormNoeud({ type, initial, onValider, onAnnuler }: {
  type: NodeType; initial?: ChaineNoeud; onValider: (n: ChaineNoeud) => void; onAnnuler: () => void;
}) {
  const [n, setN] = useState<ChaineNoeud>(initial ?? { name: "", type, criticality: 0.6 });
  const [alias, setAlias] = useState((initial?.aliases ?? []).join(", "));
  const [mots, setMots] = useState((initial?.keywords ?? []).join(", "));
  const [loc, setLoc] = useState<{ busy: boolean; msg?: string }>({ busy: false });
  const avecStock = type === "fournisseur" || type === "usine";
  const avecLieu = type !== "produit_fini";
  const localiser = async () => {
    const q = [n.place, n.country].filter(Boolean).join(", ");
    if (!q) return setLoc({ busy: false, msg: "Indiquez d'abord une ville." });
    setLoc({ busy: true });
    try {
      const r = await api.lieu(q);
      setN((x) => ({ ...x, lat: r.lat, lon: r.lon, country: x.country || r.country }));
      setLoc({ busy: false, msg: `Trouvé : ${r.place}${r.country ? `, ${r.country}` : ""}` });
    } catch {
      setLoc({ busy: false, msg: "Lieu introuvable : vérifiez l'orthographe ou essayez la ville seule." });
    }
  };
  const valider = () => {
    if (!n.name.trim()) return;
    onValider({
      ...n, name: n.name.trim(),
      aliases: alias.split(",").map((x) => x.trim()).filter(Boolean),
      keywords: mots.split(",").map((x) => x.trim()).filter(Boolean),
    });
  };
  return (
    <div className="rounded-[20px] border bg-white p-5" style={{ borderColor: C.canard }}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-mute">{initial ? "Modifier" : "Ajouter"} · {TYPE_MOT[type][0]}</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Etiquette titre="Nom">
          <input className={champ} autoFocus value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} placeholder="Ex. Forges du Nord" />
        </Etiquette>
        <Etiquette titre="Importance pour vous">
          <div className="flex flex-wrap gap-1.5">
            {IMPORTANCE.map((i) => (
              <button key={i.v} type="button" onClick={() => setN({ ...n, criticality: i.v })}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 transition ${motImportance(n.criticality) === i.mot ? "bg-[#0F172A] text-white ring-[#0F172A]" : "bg-white text-ink-soft ring-[#E4DDCF] hover:text-ink"}`}>
                {i.mot}
              </button>
            ))}
          </div>
        </Etiquette>
        {avecLieu && (
          <>
            <Etiquette titre="Ville">
              <input className={champ} value={n.place ?? ""} onChange={(e) => setN({ ...n, place: e.target.value, lat: null, lon: null })} placeholder="Ex. Lille" />
            </Etiquette>
            <Etiquette titre="Pays">
              <div className="flex gap-2">
                <input className={champ} value={n.country ?? ""} onChange={(e) => setN({ ...n, country: e.target.value, lat: null, lon: null })} placeholder="Ex. France" />
                <button type="button" onClick={localiser} className={secondaire} title="Placer le maillon sur la carte et activer la surveillance météo">
                  {loc.busy ? <Loader2 size={14} className="animate-spin" /> : <LocateFixed size={14} />} Localiser
                </button>
              </div>
            </Etiquette>
            <p className="text-xs text-ink-mute md:col-span-2">
              {n.lat != null && n.lon != null
                ? <span className="inline-flex items-center gap-1 text-[#01545D]"><Check size={13} /> Placé sur la carte ({n.lat.toFixed(2)}, {n.lon.toFixed(2)}) : la météo de ce site sera surveillée. {loc.msg && `· ${loc.msg}`}</span>
                : loc.msg ?? "« Localiser » place le maillon sur la carte et active la surveillance météo de ce site."}
            </p>
          </>
        )}
        {avecStock && (
          <Etiquette titre="Stock de sécurité" aide="en jours">
            <input className={champ} type="number" min={0} value={n.stock_days ?? ""} onChange={(e) => setN({ ...n, stock_days: e.target.value === "" ? null : Number(e.target.value) })} placeholder="Ex. 15" />
          </Etiquette>
        )}
        <Etiquette titre="Autres noms" aide="séparés par des virgules (raison sociale, sigle…)">
          <input className={champ} value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Ex. FDN, Forges du Nord SA" />
        </Etiquette>
        {type === "fournisseur" && (
          <Etiquette titre="Mots-clés presse" aide="facultatif, ce qu'il produit">
            <input className={champ} value={mots} onChange={(e) => setMots(e.target.value)} placeholder="Ex. pièces forgées, acier" />
          </Etiquette>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onAnnuler} className={secondaire}>Annuler</button>
        <button type="button" onClick={valider} disabled={!n.name.trim()} className={`${bouton} bg-[#017F8D] text-white hover:bg-[#01545D]`}>
          <Check size={15} /> {initial ? "Valider" : "Ajouter"}
        </button>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- formulaire d'un lien
function FormLien({ secours, noeuds, liens, initial, onValider, onAnnuler }: {
  secours: boolean; noeuds: ChaineNoeud[]; liens: ChaineLien[]; initial?: ChaineLien;
  onValider: (l: ChaineLien) => void; onAnnuler: () => void;
}) {
  const [l, setL] = useState<ChaineLien>(initial ?? { source: "", target: "", input: "", lead_time_days: 0, backup: secours, capacity: secours ? 0.3 : undefined });
  const [part, setPart] = useState(initial && !secours && initial.dependency != null ? String(Math.round(initial.dependency * 100)) : "");
  const cible = noeuds.find((n) => n.id === l.target);
  const intrants = [...new Set(liens.filter((e) => e.target === l.target && e.input).map((e) => e.input as string))];
  const options = (filtre: (n: ChaineNoeud) => boolean) => TYPES.map((t) => {
    const items = noeuds.filter((n) => n.type === t && n.id && filtre(n));
    return items.length ? <optgroup key={t} label={TYPE_MOT[t][1]}>{items.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</optgroup> : null;
  });
  const valider = () => {
    if (!l.source || !l.target || l.source === l.target) return;
    onValider({ ...l, backup: secours, dependency: secours ? 0 : part === "" ? 0 : Number(part) / 100 });
  };
  return (
    <div className="rounded-[20px] border bg-white p-5" style={{ borderColor: C.canard }}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-mute">{initial ? "Modifier" : "Ajouter"} · {secours ? "lien de secours" : "lien d'approvisionnement"}</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Etiquette titre="Qui fournit ?">
          <Selecteur value={l.source} onChange={(v) => setL({ ...l, source: v })}>
            <option value="">Choisir…</option>
            {options((n) => n.type !== "produit_fini")}
          </Selecteur>
        </Etiquette>
        <Etiquette titre="À qui ?">
          <Selecteur value={l.target} onChange={(v) => setL({ ...l, target: v })}>
            <option value="">Choisir…</option>
            {options((n) => n.id !== l.source && n.type !== "matiere_premiere")}
          </Selecteur>
        </Etiquette>
        <Etiquette titre="Ce qui est fourni" aide={cible?.type === "produit_fini" ? "« production » par défaut" : "même nom = sources interchangeables"}>
          <input className={champ} list="intrants" value={l.input ?? ""} onChange={(e) => setL({ ...l, input: e.target.value })}
            placeholder={cible?.type === "produit_fini" ? "production" : "Ex. pièces forgées"} />
          <datalist id="intrants">{intrants.map((i) => <option key={i} value={i} />)}</datalist>
        </Etiquette>
        <Etiquette titre="Délai d'acheminement" aide="en jours">
          <input className={champ} type="number" min={0} value={l.lead_time_days ?? 0} onChange={(e) => setL({ ...l, lead_time_days: Number(e.target.value) })} />
        </Etiquette>
        {secours ? (
          <Etiquette titre="Capacité activable" aide="part du besoin que ce secours peut couvrir, en %">
            <input className={champ} type="number" min={0} max={100} value={Math.round((l.capacity ?? 0.3) * 100)} onChange={(e) => setL({ ...l, capacity: Number(e.target.value) / 100 })} />
          </Etiquette>
        ) : (
          <Etiquette titre="Part de l'approvisionnement" aide="en %, facultatif">
            <input className={champ} type="number" min={0} max={100} value={part} onChange={(e) => setPart(e.target.value)} placeholder="Réparti automatiquement" />
          </Etiquette>
        )}
      </div>
      {!secours && (
        <p className="mt-3 text-xs text-ink-mute">
          Plusieurs fournisseurs du même élément pour une même cible se partagent 100 % : les parts saisies sont ajustées à l'enregistrement, et réparties à égalité si vous n'en saisissez pas.
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onAnnuler} className={secondaire}>Annuler</button>
        <button type="button" onClick={valider} disabled={!l.source || !l.target || l.source === l.target} className={`${bouton} bg-[#017F8D] text-white hover:bg-[#01545D]`}>
          <Check size={15} /> {initial ? "Valider" : "Ajouter"}
        </button>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- éditeur d'une chaîne
function Editeur({ refChaine, onRetour, peutRevenir }: { refChaine: string | null; onRetour: () => void; peutRevenir: boolean }) {
  const st = useStore();
  const [enregistre, setEnregistre] = useState<ChaineDoc | null>(null);
  const [doc, setDoc] = useState<ChaineDoc | null>(null);
  const [onglet, setOnglet] = useState<Onglet>("fournisseur");
  const [edition, setEdition] = useState<{ index: number | null } | null>(null);   // null : pas de formulaire ; index null : ajout
  const [aSupprimer, setASupprimer] = useState<number | null>(null);
  const [etat, setEtat] = useState<{ busy: boolean; erreur?: string; ok?: string }>({ busy: false });

  useEffect(() => {
    api.chaine(refChaine).then((d) => {
      setEnregistre(d);
      setDoc(d);
    }).catch((e) => setEtat({ busy: false, erreur: (e as Error).message.replace(/^API \d+ : /, "") }));
  }, [refChaine]);

  const modifie = useMemo(() => !!doc && !!enregistre && JSON.stringify([doc.meta, doc.nodes, doc.edges]) !== JSON.stringify([enregistre.meta, enregistre.nodes, enregistre.edges]), [doc, enregistre]);
  if (!doc) {
    return <div className="grid min-h-[50vh] place-items-center text-ink-mute">{etat.erreur ?? <Loader2 className="animate-spin" />}</div>;
  }

  const nomDe = (id: string) => doc.nodes.find((n) => n.id === id)?.name ?? id;
  const majNoeuds = (nodes: ChaineNoeud[], edges = doc.edges) => {
    setDoc({ ...doc, nodes, edges });
    setEtat({ busy: false });
  };
  // un maillon ajouté reçoit un identifiant provisoire (« nouveau_… ») : le serveur le remplace par un identifiant lisible
  const nouveauId = (n: ChaineNoeud) => `nouveau_${n.type}_${Date.now().toString(36)}`;
  const enregistrer = async () => {
    setEtat({ busy: true });
    try {
      // les maillons ajoutés gardent leur identifiant provisoire (« nouveau_… ») : le serveur le remplace, liens compris
      const final = await api.enregistrerChaine(refChaine, { meta: doc.meta, nodes: doc.nodes, edges: doc.edges });
      setEnregistre(final);
      setDoc(final);
      setEtat({ busy: false, ok: "Chaîne enregistrée. Les parts d'approvisionnement ont été ajustées à 100 % par élément fourni." });
      await st.refreshTopologies();
      if ((st.topologyRef || null) === (refChaine || null)) st.launch({ reuse: st.mode === "live" });
    } catch (e) {
      setEtat({ busy: false, erreur: (e as Error).message.replace(/^API \d+ : /, "") });
    }
  };

  const typeOnglet = TYPES.includes(onglet as NodeType) ? (onglet as NodeType) : null;
  const liensOnglet = onglet === "liens" ? doc.edges.map((e, i) => ({ e, i })).filter(({ e }) => !e.backup)
    : onglet === "secours" ? doc.edges.map((e, i) => ({ e, i })).filter(({ e }) => e.backup) : [];
  const noeudsOnglet = typeOnglet ? doc.nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.type === typeOnglet) : [];
  const compte = (o: Onglet) => (o === "liens" ? doc.edges.filter((e) => !e.backup).length : o === "secours" ? doc.edges.filter((e) => e.backup).length
    : o === "apercu" ? null : doc.nodes.filter((n) => n.type === o).length);
  const ONGLETS: { v: Onglet; label: string }[] = [
    ...TYPES.map((t) => ({ v: t as Onglet, label: TYPE_MOT[t][1] })),
    { v: "liens", label: "Liens d'approvisionnement" }, { v: "secours", label: "Liens de secours" }, { v: "apercu", label: "Aperçu" },
  ];
  // aperçu : la chaîne en cours d'édition, dans le graphe de l'application (sans risque calculé)
  const apercu: NodeState[] = doc.nodes.filter((n) => n.id).map((n) => ({
    id: n.id!, name: n.name, type: n.type, tier: n.tier ?? 2, criticality: n.criticality ?? 0.6, country: n.country, place: n.place,
    lat: n.lat, lon: n.lon, stock_days: n.stock_days ?? 0, aliases: n.aliases ?? [], company: !!n.company, weather_watch: !!n.weather_watch,
    keywords: n.keywords ?? [], direct: 0, propagated: 0, risk: 0, level: "ok", path: [], signal_ids: [],
  }));
  const apercuLiens = doc.edges.map((e) => ({ source: e.source, target: e.target, input: e.input ?? "", dependency: e.dependency ?? 0,
    lead_time_days: e.lead_time_days ?? 0, backup: !!e.backup, capacity: e.capacity ?? 0 }));

  return (
    <div className="space-y-5 pb-28">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {peutRevenir && (
            <button onClick={onRetour} className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink"><ArrowLeft size={15} /> Toutes les entreprises</button>
          )}
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-mute">Modifier la chaîne</p>
          <h2 className="mt-1 text-3xl font-bold tracking-tight text-ink" style={DISPLAY}>{doc.meta.company || doc.meta.name}</h2>
          <p className="mt-1 text-sm text-ink-soft">{doc.meta.name} · {doc.nodes.length} maillons, {doc.edges.length} liens</p>
        </div>
      </div>

      {doc.scenarios.length > 0 && (
        <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          <span>Cette chaîne sert aussi au scénario de démonstration « {doc.scenarios.join(" », « ")} ». Supprimer des maillons peut le dérégler ; en ajouter ne pose pas de problème.</span>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {ONGLETS.map(({ v, label }) => (
          <button key={v} onClick={() => { setOnglet(v); setEdition(null); setASupprimer(null); }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${onglet === v ? "bg-[#0F172A] text-white" : "bg-white text-ink-soft ring-1 ring-[#E4DDCF] hover:text-ink"}`}>
            {label}
            {compte(v) !== null && <span className={`tnum rounded-full px-1.5 text-[11px] ${onglet === v ? "bg-white/20" : "bg-[#F4F1EA]"}`}>{compte(v)}</span>}
          </button>
        ))}
      </div>

      {typeOnglet && (
        <section className="space-y-3">
          <p className="text-sm text-ink-soft">{AIDE[typeOnglet]}</p>
          {edition && (
            <FormNoeud key={edition.index ?? "nouveau"} type={typeOnglet} initial={edition.index !== null ? doc.nodes[edition.index] : undefined}
              onAnnuler={() => setEdition(null)}
              onValider={(n) => {
                const nodes = [...doc.nodes];
                if (edition.index !== null) nodes[edition.index] = { ...nodes[edition.index], ...n };
                else nodes.push({ ...n, id: nouveauId(n) });
                majNoeuds(nodes);
                setEdition(null);
              }} />
          )}
          {!edition && (
            <button onClick={() => setEdition({ index: null })} className={`${bouton} border border-dashed border-[#017F8D] bg-white text-[#01545D] hover:bg-[#EEF7F8]`}>
              <Plus size={15} /> Ajouter : {TYPE_MOT[typeOnglet][0].toLowerCase()}
            </button>
          )}
          {noeudsOnglet.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[#D6CDBB] px-4 py-8 text-center text-sm text-ink-mute">Aucun élément pour l'instant.</p>
          ) : (
            <ul className="overflow-hidden rounded-[20px] border bg-white" style={{ borderColor: C.filet }}>
              {noeudsOnglet.map(({ n, i }) => {
                const nbLiens = doc.edges.filter((e) => e.source === n.id || e.target === n.id).length;
                return (
                  <li key={n.id ?? i} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-3.5 last:border-b-0" style={{ borderColor: C.filet }}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink">{n.name}{n.id?.startsWith("nouveau_") && <span className="ml-2 rounded-full bg-[#EEF7F8] px-2 py-0.5 text-[11px] font-semibold text-[#01545D]">nouveau</span>}</span>
                      <span className="block text-xs text-ink-mute">
                        {[lieuDe(n) || null, `importance ${motImportance(n.criticality).toLowerCase()}`, n.stock_days ? `${n.stock_days} j de stock` : null, `${nbLiens} lien${nbLiens > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {aSupprimer === i ? (
                      <span className="flex items-center gap-2 text-xs text-rose-800">
                        Supprimer{nbLiens ? ` avec ses ${nbLiens} lien${nbLiens > 1 ? "s" : ""}` : ""} ?
                        <button className="rounded-full bg-rose-600 px-3 py-1 font-semibold text-white" onClick={() => {
                          majNoeuds(doc.nodes.filter((_, k) => k !== i), doc.edges.filter((e) => e.source !== n.id && e.target !== n.id));
                          setASupprimer(null);
                        }}>Supprimer</button>
                        <button className="rounded-full px-2 py-1 font-semibold text-ink-soft" onClick={() => setASupprimer(null)}>Annuler</button>
                      </span>
                    ) : (
                      <span className="flex gap-1">
                        <button onClick={() => { setEdition({ index: i }); setASupprimer(null); }} className="rounded-full p-2 text-ink-mute hover:bg-[#F4F1EA] hover:text-ink" title="Modifier"><Pencil size={15} /></button>
                        <button onClick={() => setASupprimer(i)} className="rounded-full p-2 text-ink-mute hover:bg-rose-50 hover:text-rose-700" title="Supprimer"><Trash2 size={15} /></button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {(onglet === "liens" || onglet === "secours") && (
        <section className="space-y-3">
          <p className="text-sm text-ink-soft">
            {onglet === "liens"
              ? "Qui livre quoi à qui : de la matière première jusqu'au produit fini. C'est par ces liens qu'un incident se propage."
              : "Solutions de repli inactives en temps normal (fret aérien, second fournisseur…). Elles ne propagent pas le risque et sont proposées dans les plans d'action."}
          </p>
          {doc.nodes.filter((n) => n.id).length < 2 ? (
            <p className="rounded-2xl border border-dashed border-[#D6CDBB] px-4 py-8 text-center text-sm text-ink-mute">Ajoutez d'abord au moins deux maillons.</p>
          ) : (
            <>
              {edition && (
                <FormLien key={edition.index ?? "nouveau"} secours={onglet === "secours"} noeuds={doc.nodes} liens={doc.edges}
                  initial={edition.index !== null ? doc.edges[edition.index] : undefined}
                  onAnnuler={() => setEdition(null)}
                  onValider={(l) => {
                    const edges = [...doc.edges];
                    if (edition.index !== null) edges[edition.index] = l;
                    else edges.push(l);
                    majNoeuds(doc.nodes, edges);
                    setEdition(null);
                  }} />
              )}
              {!edition && (
                <button onClick={() => setEdition({ index: null })} className={`${bouton} border border-dashed border-[#017F8D] bg-white text-[#01545D] hover:bg-[#EEF7F8]`}>
                  <Plus size={15} /> {onglet === "liens" ? "Ajouter un lien d'approvisionnement" : "Ajouter un lien de secours"}
                </button>
              )}
              {liensOnglet.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-[#D6CDBB] px-4 py-8 text-center text-sm text-ink-mute">Aucun lien pour l'instant.</p>
              ) : (
                <ul className="overflow-hidden rounded-[20px] border bg-white" style={{ borderColor: C.filet }}>
                  {liensOnglet.map(({ e, i }) => (
                    <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-5 py-3 last:border-b-0" style={{ borderColor: C.filet }}>
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-sm">
                        <b className="font-semibold text-ink">{nomDe(e.source)}</b>
                        <ArrowRight size={14} className="text-ink-mute" />
                        <b className="font-semibold text-ink">{nomDe(e.target)}</b>
                        <span className="text-xs text-ink-mute">
                          · {(e.input || "production").replace(/_/g, " ")}
                          {e.backup ? ` · jusqu'à ${Math.round((e.capacity ?? 0.3) * 100)} % du besoin` : e.dependency ? ` · ${Math.round(e.dependency * 100)} %` : " · part auto"}
                          {e.lead_time_days ? ` · ${e.lead_time_days} j` : ""}
                        </span>
                      </span>
                      <span className="flex gap-1">
                        <button onClick={() => setEdition({ index: i })} className="rounded-full p-2 text-ink-mute hover:bg-[#F4F1EA] hover:text-ink" title="Modifier"><Pencil size={15} /></button>
                        <button onClick={() => majNoeuds(doc.nodes, doc.edges.filter((_, k) => k !== i))} className="rounded-full p-2 text-ink-mute hover:bg-rose-50 hover:text-rose-700" title="Supprimer"><Trash2 size={15} /></button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}

      {onglet === "apercu" && (
        <section className="rounded-[20px] border bg-white p-5" style={{ borderColor: C.filet }}>
          {apercu.length === 0 ? <p className="py-10 text-center text-sm text-ink-mute">La chaîne est vide.</p> : (
            <>
              <OntologyGraph nodes={apercu} edges={apercuLiens} selected={null} onSelect={() => undefined} onOpen={() => undefined} onDeselect={() => undefined} />
              <div className="mt-3"><ShapeLegend /></div>
              <p className="mt-2 text-xs text-ink-mute">Aperçu de la chaîne en cours de modification ; les risques s'afficheront après l'enregistrement et une analyse.</p>
            </>
          )}
        </section>
      )}

      {/* barre d'enregistrement */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t bg-white/95 backdrop-blur" style={{ borderColor: C.filet }}>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-6 py-3">
          <p className={`min-w-0 flex-1 text-sm ${etat.erreur ? "text-rose-700" : etat.ok && !modifie ? "text-[#01545D]" : "text-ink-soft"}`}>
            {etat.erreur ? `Impossible d'enregistrer : ${etat.erreur}` : modifie ? "Modifications non enregistrées." : etat.ok ?? "Aucune modification."}
          </p>
          <button className={secondaire} disabled={!modifie || etat.busy} onClick={() => { setDoc(enregistre); setEtat({ busy: false }); setEdition(null); }}>Annuler les modifications</button>
          <button className={principal} disabled={!modifie || etat.busy} onClick={enregistrer}>
            {etat.busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Enregistrer la chaîne
          </button>
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- liste des entreprises
function Entreprises({ onOuvrir }: { onOuvrir: (ref: string | null) => void }) {
  const st = useStore();
  const [ajout, setAjout] = useState(false);
  const [form, setForm] = useState({ company: "", name: "", sector: "" });
  const [renommer, setRenommer] = useState<{ ref: string | null; company: string; name: string } | null>(null);
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // pourquoi une entreprise ne peut pas être supprimée (le serveur refuse aussi, ceci évite un clic inutile)
  const blocage = (t: Topology): string | null => {
    if (!t.ref || t.default) return "Chaîne par défaut de l'application : elle ne peut pas être supprimée.";
    if (t.file.startsWith("client_")) return "Espace d'un client inscrit : il se supprime depuis son compte (droit à l'effacement).";
    const sc = st.scenarios.filter((s) => (s.topology || "topology.yaml") === t.ref).map((s) => s.title);
    return sc.length ? `Porte le scénario de démonstration « ${sc.join(" », « ")} ».` : null;
  };
  const supprimer = async (ref: string) => {
    setEtat({ busy: true });
    try {
      const r = await api.supprimerChaine(ref);
      setASupprimer(null);
      await st.refreshTopologies();
      if (st.topologyRef === ref) st.setTopologyRef("");     // elle était affichée : retour à la chaîne par défaut
      setEtat({ busy: false });
      setInfo(`Entreprise supprimée. Une copie de sa chaîne est gardée (data/topologies/.versions/${r.copie}).`);
    } catch (e) {
      setEtat({ busy: false, erreur: (e as Error).message.replace(/^API \d+ : /, "") });
    }
  };
  const [etat, setEtat] = useState<{ busy: boolean; erreur?: string }>({ busy: false });
  useEffect(() => {
    st.refreshTopologies().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const creer = async () => {
    setEtat({ busy: true });
    try {
      const r = await api.creerChaine(form.company.trim(), form.name.trim() || undefined, form.sector.trim() || undefined);
      await st.refreshTopologies();
      setEtat({ busy: false });
      onOuvrir(r.ref);
    } catch (e) {
      setEtat({ busy: false, erreur: (e as Error).message.replace(/^API \d+ : /, "") });
    }
  };
  const validerNom = async () => {
    if (!renommer) return;
    setEtat({ busy: true });
    try {
      const d = await api.chaine(renommer.ref);
      await api.enregistrerChaine(renommer.ref, { meta: { ...d.meta, company: renommer.company.trim(), name: renommer.name.trim() }, nodes: d.nodes, edges: d.edges });
      await st.refreshTopologies();
      setRenommer(null);
      setEtat({ busy: false });
    } catch (e) {
      setEtat({ busy: false, erreur: (e as Error).message.replace(/^API \d+ : /, "") });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-mute">Réglages</p>
        <h2 className="mt-1 text-3xl font-bold tracking-tight text-ink" style={DISPLAY}>Vos entreprises <It color={C.canard}>et leurs chaînes</It></h2>
        <p className="mt-2 max-w-2xl text-sm text-ink-soft">Ajoutez une entreprise, puis décrivez sa chaîne : matières premières, fournisseurs, ports, plateformes, usines, produits finis et solutions de secours. Aucune ligne de code à écrire.</p>
      </div>
      {etat.erreur && <p className="rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-800">{etat.erreur}</p>}
      {info && !etat.erreur && <p className="rounded-xl bg-[#EEF7F8] px-4 py-2.5 text-sm text-[#01545D]">{info}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {st.topologies.map((t: Topology) => {
          const ref = t.ref ?? null;
          const enCours = renommer && renommer.ref === ref;
          return (
            <div key={ref ?? "defaut"} className="rounded-[20px] border bg-white p-5" style={{ borderColor: C.filet }}>
              {enCours ? (
                <div className="space-y-3">
                  <Etiquette titre="Nom de l'entreprise"><input className={champ} value={renommer.company} onChange={(e) => setRenommer({ ...renommer, company: e.target.value })} autoFocus /></Etiquette>
                  <Etiquette titre="Nom de la chaîne"><input className={champ} value={renommer.name} onChange={(e) => setRenommer({ ...renommer, name: e.target.value })} /></Etiquette>
                  <div className="flex justify-end gap-2">
                    <button className={secondaire} onClick={() => setRenommer(null)}>Annuler</button>
                    <button className={`${bouton} bg-[#017F8D] text-white`} disabled={etat.busy || !renommer.company.trim()} onClick={validerNom}>
                      {etat.busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Valider
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#EEF7F8] text-[#01545D]"><Building2 size={18} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg font-bold text-ink" style={DISPLAY}>{t.company || t.name}</span>
                      <span className="block truncate text-xs text-ink-mute">{t.company ? t.name : "Chaîne de démonstration"} · {t.nodes} maillons</span>
                    </span>
                    {(t.ref ?? "") === st.topologyRef && <span className="shrink-0 rounded-full bg-[#F4F1EA] px-2 py-0.5 text-[11px] font-semibold text-ink-soft">affichée</span>}
                  </div>
                  {aSupprimer !== null && aSupprimer === ref ? (
                    <div className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-900">
                      Supprimer <b>{t.company || t.name}</b> et toute sa chaîne ({t.nodes} maillons) ? Une copie est gardée dans data/topologies/.versions/ ; l'historique de ses analyses reste en base.
                      <div className="mt-2.5 flex gap-2">
                        <button className={`${bouton} bg-rose-600 py-1.5 text-white hover:bg-rose-700`} disabled={etat.busy} onClick={() => supprimer(ref!)}>
                          {etat.busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Supprimer définitivement
                        </button>
                        <button className={`${secondaire} py-1.5`} onClick={() => setASupprimer(null)}>Annuler</button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button className={`${bouton} bg-[#0F172A] text-white hover:bg-[#1E293B]`} onClick={() => onOuvrir(ref)}>Modifier la chaîne <ArrowRight size={14} /></button>
                      <button className={secondaire} onClick={() => setRenommer({ ref, company: t.company || "", name: t.name })}><Pencil size={14} /> Renommer</button>
                      <button className={`${secondaire} hover:border-rose-200 hover:text-rose-700`} disabled={!!blocage(t)} title={blocage(t) ?? "Supprimer cette entreprise et sa chaîne"}
                        onClick={() => { setASupprimer(ref); setInfo(null); setEtat({ busy: false }); }}>
                        <Trash2 size={14} /> Supprimer
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}

        <div className="rounded-[20px] border border-dashed bg-white/60 p-5" style={{ borderColor: "#D6CDBB" }}>
          {!ajout ? (
            <button className="flex h-full min-h-[120px] w-full flex-col items-center justify-center gap-2 text-ink-soft hover:text-ink" onClick={() => setAjout(true)}>
              <Plus size={22} /> <span className="font-semibold">Ajouter une entreprise</span>
            </button>
          ) : (
            <div className="space-y-3">
              <Etiquette titre="Nom de l'entreprise"><input className={champ} autoFocus value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Ex. Garage Martin" /></Etiquette>
              <Etiquette titre="Nom de la chaîne" aide="facultatif"><input className={champ} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex. Vélos cargo électriques" /></Etiquette>
              <Etiquette titre="Secteur" aide="facultatif"><input className={champ} value={form.sector} onChange={(e) => setForm({ ...form, sector: e.target.value })} placeholder="Ex. mobilité" /></Etiquette>
              <div className="flex justify-end gap-2">
                <button className={secondaire} onClick={() => setAjout(false)}>Annuler</button>
                <button className={principal} disabled={etat.busy || !form.company.trim()} onClick={creer}>
                  {etat.busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Créer et décrire sa chaîne
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- écran des réglages
export default function Reglages() {
  const profil = session.profil();
  const equipe = profil?.role !== "client";
  const [ouvert, setOuvert] = useState(false);
  const [chaine, setChaine] = useState<string | null | undefined>(undefined);   // undefined : liste des entreprises
  useEffect(() => {
    const ouvrir = () => {
      setOuvert(true);
      setChaine(equipe ? undefined : profil?.topology_ref ?? null);   // un client va droit à sa chaîne
    };
    window.addEventListener(EVENEMENT, ouvrir);
    return () => window.removeEventListener(EVENEMENT, ouvrir);
  }, [equipe, profil?.topology_ref]);
  const fermer = useCallback(() => setOuvert(false), []);
  useEffect(() => {
    if (!ouvert) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [ouvert]);

  return (
    <AnimatePresence>
      {ouvert && (
        <motion.div className="fixed inset-0 z-[60] overflow-y-auto" style={{ background: C.creme }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
          <header className="barre-nuit sticky top-0 z-20 text-white" style={{ background: C.nuit }}>
            <div className="mx-auto flex max-w-5xl items-center gap-3 px-6 py-3.5">
              <span className="font-display text-[15px] font-bold tracking-[0.08em]">A.E.G.I.S.</span>
              <span className="text-sm text-white/60">· Entreprises et chaînes</span>
              <button onClick={fermer} className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-white/80 ring-1 ring-white/15 hover:text-white">
                <X size={15} /> Fermer
              </button>
            </div>
          </header>
          <main className="mx-auto max-w-5xl px-6 py-8">
            {chaine === undefined
              ? <Entreprises onOuvrir={(ref) => setChaine(ref)} />
              : <Editeur key={chaine ?? "defaut"} refChaine={chaine} peutRevenir={equipe} onRetour={() => setChaine(undefined)} />}
          </main>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
