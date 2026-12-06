"""
base_finance.py - Base de données interne de l'agent finance (SQLite)

Rassemble les résultats du volet finance (dossier sorties/, produit par finance_signaux.ipynb) dans une base
SQLite unique, que le LLM interroge ensuite en lecture seule :

    sorties/*.csv   ->   data/finance.db

    python base_finance.py                      # construit la base
    python base_finance.py --sorties autre_dossier

Tables
------
- signaux          : les signaux surveillés (famille, source, mesure, seuil, bruit, performance sur les crises)
- marche_obs       : chaque observation de chaque signal : valeur brute, indicateur, seuil, alerte, rang
- score_jour       : score finance quotidien (0 à 1) et nombre de signaux en alerte
- alertes          : observations où un signal a dépassé son seuil
- episodes         : alertes regroupées en épisodes (début, fin, valeur extrême)
- fournisseurs     : état de chaque fournisseur suivi (bourse, maisons mères, sanctions, procédures collectives)
- regles           : règles américaines et européennes suivies (publication, entrée en vigueur, délai)
- validation_cas   : test de la méthode sur des crises de fournisseurs réelles
- gazole_pays      : prix du gazole à la pompe par pays de l'UE
- transmission     : délai entre une hausse du Brent et la hausse du gazole, par pays
- informations     : date de construction, période couverte, dernière mise à jour

Les indicateurs, seuils et alertes sont recalculés ici avec les fonctions de finance_collecte.py (les mêmes que
le notebook) : la base et le notebook donnent les mêmes seuils. Après une reconstruction, « python mise_a_jour.py »
rattrape les jours manquants.

Ajouter une colonne ou une table : la décrire dans SCHEMA. Sa description est automatiquement transmise au LLM
(fonction decrire_schema).
"""
from __future__ import annotations

import argparse
import os
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

import numpy as np
import pandas as pd

import finance_collecte as fc

DOSSIER_SORTIES = Path(os.environ.get("FINANCE_SORTIES", "sorties"))
CHEMIN_BASE = Path(os.environ.get("FINANCE_BASE", "data/finance.db"))
DEBUT_SCORE = "2010-01-01"                      # le score quotidien commence avec la période de calibration
LIMITE_REPORT = {"J": 5, "S": 10, "M": 40}       # une série hebdo ou mensuelle garde sa dernière valeur ce nombre de jours
ECART_EPISODE = 7                               # deux jours d'alerte à moins de 7 jours d'écart = un seul épisode
# Entre deux observations d'une série hebdo ou mensuelle, il y a 7 ou ~30 jours : l'écart toléré s'y ajoute.
ECART_OBSERVATIONS = {"J": ECART_EPISODE, "S": ECART_EPISODE + 7, "M": ECART_EPISODE + 31}

# Description des tables et colonnes : c'est ce que le LLM lit pour écrire ses requêtes.
SCHEMA = {
    "signaux": ("Signaux surveillés : marchés (famille 1) et bourse des fournisseurs cotés (famille 2).", {
        "signal": "identifiant (clé utilisée dans toutes les tables), ex. brent, gaz_europe, bourse_wingtech, chute_wingtech",
        "nom": "nom en clair", "famille": "énergie, fret, change, métaux, prix fournisseurs ou fournisseurs",
        "source": "source des données", "frequence": "J (quotidien), S (hebdomadaire) ou M (mensuel)",
        "mesure": "'variation' (variation en % sur l'horizon) ou 'niveau' (valeur brute, GSCPI)",
        "horizon": "nombre d'observations de la variation (20 séances, 5 séances, 4 semaines, 1 ou 3 mois)",
        "sens": "'haut' = une hausse est un risque ; 'bas' = une baisse est un risque (euro, action)",
        "quantile": "quantile du seuil (0,99 en quotidien, 0,95 en hebdo et mensuel)",
        "seuil": "seuil d'alerte de l'indicateur (en % pour une variation), calculé sur 2010-2020",
        "unite": "unité de la valeur brute", "impact": "conséquence pour la supply chain",
        "episodes_par_an": "nombre moyen d'épisodes d'alerte par an (le bruit)",
        "cas_testes": "crises de fournisseurs où le signal a été testé",
        "cas_detectes": "crises détectées avant l'impact", "meilleure_avance_j": "meilleure avance obtenue (jours)",
    }),
    "marche_obs": ("Chaque observation de chaque signal, avec son indicateur et sa situation par rapport au seuil.", {
        "signal": "identifiant du signal", "date": "date de l'observation, texte AAAA-MM-JJ (fin de mois pour le mensuel)",
        "valeur": "valeur brute (unité du signal : USD/baril, EUR/L, cours de l'action...)",
        "indicateur": "variation en % sur l'horizon du signal (ou niveau pour le GSCPI)",
        "seuil": "seuil d'alerte du signal", "alerte": "1 si l'indicateur dépasse le seuil dans le sens du risque",
        "rang": "rang de l'indicateur dans la période 2010-2020 : 0,99 = parmi les 1 % les plus extrêmes",
    }),
    "score_jour": ("Score finance quotidien depuis 2010 (dernière valeur connue de chaque signal ce jour-là).", {
        "date": "jour AAAA-MM-JJ",
        "score_finance": "rang le plus extrême du jour parmi tous les signaux (0 à 1 ; 0,99 = au moins un signal parmi ses 1 % les plus extrêmes)",
        "nb_signaux_en_alerte": "nombre de signaux en alerte ce jour-là",
        "signaux_en_alerte": "liste des signaux en alerte ce jour-là",
    }),
    "alertes": ("Observations où un signal a dépassé son seuil.", {
        "signal": "identifiant", "nom": "nom du signal", "famille": "famille", "date": "jour AAAA-MM-JJ",
        "valeur": "valeur brute", "indicateur": "valeur de l'indicateur", "seuil": "seuil du signal",
        "unite_indicateur": "'%' pour une variation, sinon unité du niveau", "impact": "conséquence pour la supply chain",
    }),
    "episodes": ("Alertes regroupées en épisodes : deux jours d'alerte à moins de 7 jours d'écart forment un seul épisode "
                 "(observations consécutives pour une série hebdomadaire ou mensuelle).", {
        "signal": "identifiant", "nom": "nom du signal", "famille": "famille",
        "debut": "premier jour d'alerte", "fin": "dernier jour d'alerte", "nb_observations": "observations en alerte",
        "indicateur_extreme": "valeur la plus extrême de l'indicateur pendant l'épisode", "seuil": "seuil du signal",
        "impact": "conséquence pour la supply chain",
    }),
    "fournisseurs": ("Fournisseurs suivis et leur état à la dernière analyse.", {
        "cle": "identifiant court (wingtech, nexperia...)", "fournisseur": "nom", "nom_legal": "nom légal (GLEIF, sanctions)",
        "pays": "pays", "produit": "ce qu'il fournit", "ticker": "action cotée (vide si non coté)",
        "siren": "SIREN (entreprises françaises, BODACC)",
        "bourse_20j_pct": "variation de l'action sur 20 séances (%)", "bourse_5j_pct": "variation de l'action sur 5 séances (%)",
        "maisons_meres": "maisons mères connues (GLEIF ou liens sourcés)",
        "sanctions": "nombre d'inscriptions sur une liste de sanctions (lui ou sa maison mère)",
        "procedures_collectives": "nombre de procédures collectives publiées au BODACC",
        "en_alerte": "1 si au moins une alerte", "alertes": "raisons de l'alerte",
        "donnees_manquantes": "sources qui n'ont pas répondu",
    }),
    "regles": ("Règles suivies : Federal Register (US) et règles UE.", {
        "zone": "US ou UE", "famille": "Entity List, droits de douane ou règle UE",
        "publication": "date de publication AAAA-MM-JJ", "entree_en_vigueur": "date d'entrée en vigueur",
        "delai_jours": "jours entre publication et entrée en vigueur (la fenêtre pour réagir)",
        "titre": "titre du texte", "effet": "effet attendu (règles UE)", "url": "adresse du texte",
        "terme": "mot cherché dans le Federal Register qui a trouvé ce texte (ex. Wingtech, entity list)",
    }),
    "validation_cas": ("Test de la méthode sur des crises de fournisseurs réelles : l'alerte serait-elle partie à temps ?", {
        "cas": "crise", "signal": "signal testé", "type": "seuil calibré, valeurs publiées, sanction ou règle",
        "seuil": "seuil du signal", "valeur_extreme": "valeur la plus extrême avant l'impact",
        "impact": "date de l'impact chez le client", "alerte_avant_impact": "1 si l'alerte est partie avant l'impact",
        "debut_episode": "premier jour d'alerte", "jours_avance": "avance de l'alerte (jours)", "note": "précision",
    }),
    "gazole_pays": ("Prix du gazole à la pompe, toutes taxes, par pays (Weekly Oil Bulletin).", {
        "date": "semaine AAAA-MM-JJ", "pays": "code pays (EU = moyenne UE)", "prix_eur_l": "prix en €/L",
    }),
    "transmission": ("Délai de transmission d'une hausse du Brent au gazole à la pompe.", {
        "pays": "code pays", "decalage_semaines": "décalage où la corrélation est la plus forte (semaines)",
        "correlation": "corrélation à ce décalage",
    }),
    "informations": ("Métadonnées de la base.", {"cle": "nom", "valeur": "valeur"}),
}


# --------------------------------------------------------------------------- calculs (mêmes fonctions que le notebook)
def catalogue() -> pd.DataFrame:
    return fc.tous_les_signaux().set_index("signal")


def serie_du_signal(brut: pd.DataFrame, signal: str) -> pd.DataFrame | None:
    """Série brute d'un signal dans un tableau long (signal, date, valeur[, segment]). chute_x = cours de bourse_x."""
    source = "bourse_" + signal.split("_", 1)[1] if signal.startswith("chute_") else signal
    s = brut[brut["signal"] == source]
    if signal.startswith("chute_") and s.empty:
        s = brut[brut["signal"] == signal]
    if s.empty:
        return None
    cols = ["date", "valeur"] + (["segment"] if "segment" in s and s["segment"].notna().any() else [])
    return s[cols].sort_values("date").drop_duplicates("date").reset_index(drop=True)


def observations(signal: str, serie: pd.DataFrame, cat: pd.DataFrame) -> tuple[pd.DataFrame, float, np.ndarray]:
    """Indicateur, seuil, alerte et rang de chaque observation ; renvoie aussi le seuil et les valeurs de calibration."""
    p = cat.loc[signal]
    serie = serie.copy()
    serie["date"] = pd.to_datetime(serie["date"])
    ind = fc.indicateur(serie, p["mesure"], int(p["horizon"]))
    calib = np.sort(fc.periode_calibration(ind.dropna()).to_numpy())
    sl = fc.seuil(ind.dropna(), p["sens"], float(p["q"]))
    v = ind.to_numpy(dtype=float)
    if len(calib):
        pos = np.searchsorted(calib, v, side="right") / len(calib)
        rang = np.where(np.isnan(v), np.nan, pos if p["sens"] == "haut" else 1 - pos)
    else:
        rang = np.full(len(v), np.nan)
    alerte = (v >= sl) if p["sens"] == "haut" else (v <= sl)
    out = pd.DataFrame({"signal": signal, "date": serie["date"].dt.strftime("%Y-%m-%d").to_numpy(),
                        "valeur": serie["valeur"].round(4).to_numpy(), "indicateur": np.round(v, 3),
                        "seuil": np.nan if pd.isna(sl) else round(sl, 3),
                        "alerte": np.where(np.isnan(v) | pd.isna(sl), 0, alerte).astype(int), "rang": np.round(rang, 4)})
    return out, sl, calib


def episodes_de(obs: pd.DataFrame, cat: pd.DataFrame) -> pd.DataFrame:
    """Observations en alerte regroupées en épisodes (moins de 7 jours d'écart = même épisode)."""
    lignes = []
    for signal, g in obs[obs["alerte"] == 1].groupby("signal"):
        p = cat.loc[signal]
        extreme = max if p["sens"] == "haut" else min
        ecart = ECART_OBSERVATIONS[p["freq"]]
        courant = None
        for d, v in zip(pd.to_datetime(g["date"]), g["indicateur"]):
            if courant is not None and (d - courant["fin"]).days <= ecart:
                courant.update(fin=d, n=courant["n"] + 1, ext=extreme(courant["ext"], v))
            else:
                courant = {"signal": signal, "debut": d, "fin": d, "n": 1, "ext": v}
                lignes.append(courant)
    seuils = obs.groupby("signal")["seuil"].first() if len(obs) else pd.Series(dtype=float)
    return pd.DataFrame([{"signal": e["signal"], "nom": cat.loc[e["signal"], "nom"], "famille": cat.loc[e["signal"], "famille"],
                          "debut": e["debut"].strftime("%Y-%m-%d"), "fin": e["fin"].strftime("%Y-%m-%d"),
                          "nb_observations": e["n"], "indicateur_extreme": round(float(e["ext"]), 2),
                          "seuil": round(float(seuils.get(e["signal"], np.nan)), 2), "impact": cat.loc[e["signal"], "impact"]}
                         for e in lignes], columns=list(SCHEMA["episodes"][1]))


def score_quotidien(obs: pd.DataFrame, cat: pd.DataFrame, calibs: dict, fin=None) -> pd.DataFrame:
    """Calendrier quotidien commun : dernière valeur connue de chaque signal, rang, score = rang le plus extrême."""
    fin = pd.Timestamp(fin or datetime.now().date())
    cal = pd.date_range(DEBUT_SCORE, fin, freq="D")
    rangs, alertes = {}, {}
    for signal, g in obs.groupby("signal"):
        p = cat.loc[signal]
        g = g.dropna(subset=["indicateur"])
        if g.empty:
            continue
        idx = pd.to_datetime(g["date"])
        ind = pd.Series(g["indicateur"].to_numpy(), index=idx)
        ind = ind[~ind.index.duplicated(keep="last")].reindex(cal, method="ffill", limit=LIMITE_REPORT[p["freq"]])
        al = pd.Series(g["alerte"].to_numpy(), index=idx)
        alertes[signal] = al[~al.index.duplicated(keep="last")].reindex(cal, method="ffill", limit=LIMITE_REPORT[p["freq"]]).fillna(0)
        calib = calibs.get(signal)
        if calib is None or not len(calib):
            continue
        pos = np.searchsorted(calib, ind.to_numpy(), side="right") / len(calib)
        rangs[signal] = np.where(ind.isna(), np.nan, pos if p["sens"] == "haut" else 1 - pos)
    r = pd.DataFrame(rangs, index=cal)
    a = pd.DataFrame(alertes, index=cal).astype(bool)
    return pd.DataFrame({"date": cal.strftime("%Y-%m-%d"), "score_finance": r.max(axis=1).round(4).to_numpy(),
                         "nb_signaux_en_alerte": a.sum(axis=1).astype(int).to_numpy(),
                         "signaux_en_alerte": [", ".join(a.columns[row]) for row in a.to_numpy()]})


def tables_marche(brut: pd.DataFrame, fin=None) -> dict[str, pd.DataFrame]:
    """marche_obs, alertes, episodes, score_jour et seuils à partir des séries brutes (format long)."""
    cat = catalogue()
    morceaux, calibs, seuils = [], {}, {}
    for signal in cat.index:
        serie = serie_du_signal(brut, signal)
        if serie is None or len(serie) < 2:
            continue
        obs, sl, calib = observations(signal, serie, cat)
        morceaux.append(obs)
        calibs[signal], seuils[signal] = calib, sl
    obs = pd.concat(morceaux, ignore_index=True) if morceaux else pd.DataFrame(columns=list(SCHEMA["marche_obs"][1]))
    al = obs[obs["alerte"] == 1].copy()
    al["nom"] = al["signal"].map(cat["nom"])
    al["famille"] = al["signal"].map(cat["famille"])
    al["impact"] = al["signal"].map(cat["impact"])
    al["unite_indicateur"] = al["signal"].map(lambda s: "%" if cat.loc[s, "mesure"] == "variation" else cat.loc[s, "unite"])
    al = al[list(SCHEMA["alertes"][1])].round({"indicateur": 2, "seuil": 2})
    valides = obs.dropna(subset=["indicateur"])
    periode = {s: (g["date"].min(), g["date"].max()) for s, g in valides.groupby("signal")}
    return {"marche_obs": obs, "alertes": al, "episodes": episodes_de(obs, cat),
            "score_jour": score_quotidien(obs, cat, calibs, fin), "_seuils": seuils, "_periode": periode}


def table_signaux(seuils: dict, episodes: pd.DataFrame, periode: dict, synthese: pd.DataFrame | None) -> pd.DataFrame:
    """Catalogue des signaux. Bruit = épisodes d'alerte par an, rapportés à la période de données de chaque signal."""
    cat = catalogue().reset_index()
    cat = cat[cat["signal"].isin(seuils)]
    out = pd.DataFrame({"signal": cat["signal"], "nom": cat["nom"], "famille": cat["famille"], "source": cat["source"],
                        "frequence": cat["freq"], "mesure": cat["mesure"], "horizon": cat["horizon"], "sens": cat["sens"],
                        "quantile": cat["q"], "seuil": cat["signal"].map(seuils).round(2), "unite": cat["unite"],
                        "impact": cat["impact"]})
    annees = {s: max((pd.Timestamp(d1) - pd.Timestamp(d0)).days / 365.25, 1) for s, (d0, d1) in periode.items()}
    n_ep = episodes.groupby("signal").size() if len(episodes) else pd.Series(dtype=int)
    out["episodes_par_an"] = out["signal"].map(lambda s: round(n_ep.get(s, 0) / annees.get(s, 1), 2))
    for c, src in (("cas_testes", "cas_testes"), ("cas_detectes", "cas_detectes"), ("meilleure_avance_j", "meilleure_avance_jours")):
        out[c] = out["signal"].map(synthese.set_index("signal")[src]) if synthese is not None and src in synthese else np.nan
    return out


# --------------------------------------------------------------------------- lecture des sorties du notebook
def _lire(dossier: Path, nom: str, obligatoire: bool = True) -> pd.DataFrame | None:
    f = dossier / nom
    if not f.exists():
        if obligatoire:
            raise SystemExit(f"Fichier manquant : {f}. Exécutez d'abord le notebook finance_signaux.ipynb.")
        return None
    return pd.read_csv(f)


def _booleen(s: pd.Series) -> pd.Series:
    return s.astype(str).str.lower().isin(["true", "1", "vrai"]).astype(int)


def table_fournisseurs(resume: pd.DataFrame | None) -> pd.DataFrame:
    meta = fc.FOURNISSEURS.rename(columns={"nom": "fournisseur"})
    if resume is None or resume.empty:
        out = meta.assign(en_alerte=0)
    else:
        r = resume.rename(columns={"bourse_20j_%": "bourse_20j_pct", "bourse_5j_%": "bourse_5j_pct"})
        out = meta.merge(r.drop(columns=["pays"], errors="ignore"), on="fournisseur", how="left")
        out["en_alerte"] = _booleen(out["en_alerte"].fillna(False))
    return out.reindex(columns=list(SCHEMA["fournisseurs"][1]))


def completer_bourse(fournisseurs: pd.DataFrame, obs: pd.DataFrame) -> pd.DataFrame:
    """Variations sur 20 et 5 séances absentes du résumé : dernière observation des signaux bourse_ et chute_."""
    derniere = obs.dropna(subset=["indicateur"]).sort_values("date").groupby("signal")["indicateur"].last()
    for col, prefixe in (("bourse_20j_pct", "bourse_"), ("bourse_5j_pct", "chute_")):
        valeurs = fournisseurs["cle"].map(lambda c: derniere.get(prefixe + c))
        fournisseurs[col] = pd.to_numeric(fournisseurs[col], errors="coerce").fillna(pd.to_numeric(valeurs, errors="coerce")).round(1)
    return fournisseurs


def table_regles(regles: pd.DataFrame | None, regles_us: pd.DataFrame | None = None) -> pd.DataFrame | None:
    """Toutes les règles, plus les textes trouvés en cherchant un fournisseur (ex. « Wingtech ») au Federal Register."""
    morceaux = [r for r in (regles, regles_us) if r is not None]
    if not morceaux:
        return None
    r = pd.concat(morceaux, ignore_index=True)
    if "famille" in r and "terme" in r:
        r["famille"] = r["famille"].fillna(r["terme"].map(lambda t: "Entity List" if str(t).lower() == "entity list"
                                                         else "texte citant " + str(t)))
    if "regle" in r:
        r["titre"] = r["titre"].fillna(r["regle"])
    for c in ("publication", "entree_en_vigueur"):
        r[c] = pd.to_datetime(r[c], errors="coerce").dt.strftime("%Y-%m-%d")
    r = r.reindex(columns=list(SCHEMA["regles"][1]))
    return r.drop_duplicates(subset=["zone", "publication", "titre", "terme"]).sort_values("publication", ascending=False)


def ecrire(tables: dict, chemin_base: Path | None = None) -> None:
    """Écrit toutes les tables dans un fichier temporaire, puis le met en place d'un coup (jamais à moitié écrite)."""
    chemin_base = Path(chemin_base or CHEMIN_BASE)
    chemin_base.parent.mkdir(parents=True, exist_ok=True)
    temporaire = chemin_base.with_suffix(".tmp")
    temporaire.unlink(missing_ok=True)
    with closing(sqlite3.connect(temporaire)) as cx:      # closing() : sous Windows, un fichier ouvert ne se renomme pas
        for nom, df in tables.items():
            if df is not None and not nom.startswith("_"):
                df.to_sql(nom, cx, index=False)
        cx.execute("CREATE INDEX idx_obs_signal_date ON marche_obs(signal, date)")
        cx.execute("CREATE INDEX idx_alertes_signal_date ON alertes(signal, date)")
        cx.commit()
    temporaire.replace(chemin_base)


def construire(sorties: Path | None = None, chemin_base: Path | None = None) -> dict:
    """Construit (ou reconstruit entièrement) la base SQLite à partir du dossier sorties/."""
    sorties = Path(sorties or DOSSIER_SORTIES)
    chemin_base = Path(chemin_base or CHEMIN_BASE)
    brut = _lire(sorties, "finance_brut.csv")
    brut["date"] = pd.to_datetime(brut["date"])
    marche = tables_marche(brut)

    validation = _lire(sorties, "finance_validation_cas.csv", obligatoire=False)
    if validation is not None:
        validation["alerte_avant_impact"] = _booleen(validation["alerte_avant_impact"])
    gazole = _lire(sorties, "finance_gazole_pays.csv", obligatoire=False)
    if gazole is not None:
        gazole = gazole.rename(columns={"valeur": "prix_eur_l"})
        gazole["date"] = pd.to_datetime(gazole["date"]).dt.strftime("%Y-%m-%d")
    obs = marche["marche_obs"]
    infos = pd.DataFrame({"cle": ["construite_le", "premier_jour", "dernier_jour", "nb_signaux", "nb_fournisseurs", "sources", "methode"],
                          "valeur": [datetime.now().isoformat(timespec="seconds"), obs["date"].min(), obs["date"].max(),
                                     str(obs["signal"].nunique()), str(len(fc.FOURNISSEURS)),
                                     "yfinance, BCE, Banque mondiale, Weekly Oil Bulletin, NY Fed, Eurostat, Energy-Charts, "
                                     "Federal Register, sanctions UE et US, GLEIF, BODACC",
                                     "seuil propre à chaque signal : quantile 99 % (quotidien) ou 95 % (hebdo, mensuel) "
                                     "des variations 2010-2020"]})
    tables = {
        "signaux": table_signaux(marche["_seuils"], marche["episodes"], marche["_periode"],
                                 _lire(sorties, "finance_synthese_signaux.csv", obligatoire=False)),
        "marche_obs": obs, "score_jour": marche["score_jour"], "alertes": marche["alertes"], "episodes": marche["episodes"],
        "fournisseurs": completer_bourse(table_fournisseurs(_lire(sorties, "finance_fournisseurs.csv", obligatoire=False)), obs),
        "regles": table_regles(_lire(sorties, "finance_regles.csv", obligatoire=False),
                               _lire(sorties, "finance_regles_us.csv", obligatoire=False)),
        "validation_cas": validation, "gazole_pays": gazole,
        "transmission": _lire(sorties, "finance_transmission_brent_gazole.csv", obligatoire=False),
        "informations": infos,
    }
    ecrire(tables, chemin_base)
    return {"base": str(chemin_base), "signaux": int(obs["signal"].nunique()), "observations": len(obs),
            "alertes": len(marche["alertes"]), "episodes": len(marche["episodes"]),
            "periode": f"{obs['date'].min()} -> {obs['date'].max()}"}


def uri_lecture_seule(chemin: Path) -> str:
    """Adresse SQLite en lecture seule ; les accents du chemin sont encodés."""
    return "file:" + quote(Path(chemin).resolve().as_posix(), safe="/:") + "?mode=ro"


def decrire_schema(chemin_base: Path | None = None) -> str:
    """Description textuelle de la base (tables, colonnes présentes, sens), destinée au LLM."""
    chemin_base = Path(chemin_base or CHEMIN_BASE)
    if not chemin_base.exists():
        raise FileNotFoundError(f"Base absente ({chemin_base}) : lancez « python base_finance.py ».")
    lignes = []
    with closing(sqlite3.connect(uri_lecture_seule(chemin_base), uri=True)) as cx:
        for table, (description, colonnes) in SCHEMA.items():
            presentes = [r[1] for r in cx.execute(f"PRAGMA table_info({table})")]
            if not presentes:
                continue
            lignes.append(f"Table {table} : {description}")
            lignes += [f"  - {c} : {colonnes.get(c, '(pas de description)')}" for c in presentes]
        infos = dict(cx.execute("SELECT cle, valeur FROM informations").fetchall())
        signaux = cx.execute("SELECT signal, nom FROM signaux ORDER BY famille, signal").fetchall()
        fournisseurs = cx.execute("SELECT cle, fournisseur, pays FROM fournisseurs ORDER BY cle").fetchall()
    lignes.append(f"Période couverte : {infos.get('premier_jour')} au {infos.get('dernier_jour')}"
                  + (f" (dernière mise à jour : {infos['derniere_mise_a_jour']})" if infos.get("derniere_mise_a_jour") else "") + ".")
    lignes.append("Signaux : " + " ; ".join(f"{s} ({n})" for s, n in signaux) + ".")
    lignes.append("Fournisseurs : " + " ; ".join(f"{c} ({f}, {p})" for c, f, p in fournisseurs) + ".")
    return "\n".join(lignes)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Construire la base SQLite de l'agent finance")
    p.add_argument("--sorties", default=str(DOSSIER_SORTIES), help="dossier des résultats du notebook")
    p.add_argument("--base", default=str(CHEMIN_BASE), help="chemin de la base à créer")
    a = p.parse_args()
    print("Base construite :", construire(Path(a.sorties), Path(a.base)))
