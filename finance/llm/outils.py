"""
Outils que le LLM peut appeler. Le LLM ne touche jamais directement aux données :
il demande un outil, le code Python l'exécute sur la base en lecture seule, et le résultat lui est renvoyé.

Ajouter un outil = écrire une fonction et la décorer avec @outil(...) :

    @outil("nom_outil", "Ce que fait l'outil (le LLM lit cette phrase pour décider de l'utiliser).",
           {"signal": {"type": "string", "description": "identifiant du signal"}}, obligatoires=["signal"])
    def nom_outil(signal):
        return {...}          # un dict sérialisable en JSON

Puis ajouter son nom dans OUTILS_FINANCE (agent.py).

Outils actuels : situation_marches, lister_alertes, fiche_fournisseur, lister_regles, executer_sql, decrire_base.
"""
from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import base_finance

REGISTRE: dict[str, dict] = {}
MAX_LIGNES = 100          # lignes renvoyées au LLM au maximum (le reste est résumé)
DELAI_SQL_S = 5           # une requête plus longue est interrompue


def outil(nom: str, description: str, proprietes: dict, obligatoires: list[str] | None = None):
    def enregistrer(fonction):
        REGISTRE[nom] = {"nom": nom, "description": description, "fonction": fonction,
                         "parametres": {"type": "object", "properties": proprietes,
                                        "required": obligatoires or []}}
        return fonction
    return enregistrer


def schemas(noms: list[str]) -> list[dict]:
    return [{k: REGISTRE[n][k] for k in ("nom", "description", "parametres")} for n in noms]


def executer(nom: str, arguments: dict) -> dict:
    """Exécute un outil et renvoie toujours un dict (une erreur devient {"erreur": ...} que le LLM peut lire)."""
    if nom not in REGISTRE:
        return {"erreur": f"Outil inconnu : {nom}. Outils disponibles : {', '.join(REGISTRE)}"}
    try:
        return REGISTRE[nom]["fonction"](**(arguments or {}))
    except TypeError as e:
        return {"erreur": f"Arguments invalides pour {nom} : {e}"}
    except Exception as e:  # l'erreur est renvoyée au LLM, qui peut corriger sa requête
        return {"erreur": f"{type(e).__name__} : {e}"}


# --------------------------------------------------------------------------- accès à la base (lecture seule)
def _connexion() -> sqlite3.Connection:
    chemin = Path(base_finance.CHEMIN_BASE)
    if not chemin.exists():
        raise FileNotFoundError(f"Base absente ({chemin}) : lancez « python base_finance.py ».")
    cx = sqlite3.connect(base_finance.uri_lecture_seule(chemin), uri=True)
    cx.execute("PRAGMA query_only = ON")
    debut = time.monotonic()
    cx.set_progress_handler(lambda: int(time.monotonic() - debut > DELAI_SQL_S), 10_000)
    return cx


def _source_id(texte: str) -> str:
    return "base_finance:sql:" + hashlib.md5(texte.encode()).hexdigest()[:10]


def _lire(requete: str, parametres: tuple = ()) -> dict:
    with closing(_connexion()) as cx:
        curseur = cx.execute(requete, parametres)
        colonnes = [d[0] for d in curseur.description]
        lignes = curseur.fetchmany(MAX_LIGNES + 1)
    tronque = len(lignes) > MAX_LIGNES
    return {"colonnes": colonnes, "lignes": [list(l) for l in lignes[:MAX_LIGNES]],
            "nb_lignes": min(len(lignes), MAX_LIGNES), "tronque": tronque,
            "source_id": _source_id(requete + json.dumps(parametres, default=str)),
            **({"remarque": f"Résultat limité aux {MAX_LIGNES} premières lignes : agréger pour tout couvrir."}
               if tronque else {})}


def _filtres(couples) -> tuple[str, list]:
    """[(condition SQL avec ?, valeur), ...] -> clause WHERE et paramètres, en ignorant les valeurs vides."""
    conditions, params = [], []
    for condition, valeur in couples:
        if valeur not in (None, ""):
            conditions.append(condition)
            params.append(valeur)
    return (" WHERE " + " AND ".join(conditions)) if conditions else "", params


_INTERDIT = re.compile(r"\b(insert|update|delete|drop|alter|create|attach|detach|pragma|vacuum|replace)\b", re.I)


# --------------------------------------------------------------------------- les outils
@outil("decrire_base",
       "Décrit les tables et colonnes de la base finance, la période couverte, la liste des signaux et des "
       "fournisseurs. À utiliser en cas de doute sur un nom de colonne, de signal ou de fournisseur.", {})
def decrire_base():
    return {"schema": base_finance.decrire_schema()}


@outil("executer_sql",
       "Exécute UNE requête SQL SELECT (SQLite) sur la base finance et renvoie le résultat "
       f"(au plus {MAX_LIGNES} lignes : agréger avec GROUP BY, MAX, AVG, COUNT plutôt que tout lister).",
       {"requete": {"type": "string", "description": "requête SELECT en SQLite"}}, ["requete"])
def executer_sql(requete: str):
    requete = requete.strip().rstrip(";").strip()
    if ";" in requete:
        return {"erreur": "Une seule requête à la fois."}
    if not re.match(r"^(select|with)\b", requete, re.I) or _INTERDIT.search(requete):
        return {"erreur": "Seules les requêtes de lecture (SELECT) sont autorisées."}
    resultat = _lire(requete)
    resultat["requete"] = requete
    return resultat


@outil("situation_marches",
       "État de tous les signaux à une date : dernière valeur connue à cette date (jamais après), indicateur, "
       "seuil, alerte et rang, plus le score finance du jour. C'est l'outil principal pour « où en sont les "
       "marchés », « qu'est-ce qui est en alerte », ou pour rejouer une date passée.",
       {"date": {"type": "string", "description": "date AAAA-MM-JJ (facultatif : la dernière date de la base)"},
        "famille": {"type": "string", "description": "énergie, fret, change, métaux, prix fournisseurs ou "
                                                     "fournisseurs (facultatif)"}})
def situation_marches(date=None, famille=None):
    jour = date or "9999-12-31"
    filtre, params = _filtres([("s.famille = ? COLLATE NOCASE", famille)])
    requete = (
        "SELECT s.signal, s.nom, s.famille, o.date AS date_valeur, o.valeur, s.unite, o.indicateur, "
        "s.mesure, s.horizon, o.seuil, o.alerte, o.rang, s.impact "
        "FROM signaux s JOIN marche_obs o ON o.signal = s.signal "
        "AND o.date = (SELECT MAX(m.date) FROM marche_obs m WHERE m.signal = s.signal AND m.date <= ? "
        "AND m.indicateur IS NOT NULL)" + filtre + " ORDER BY o.alerte DESC, o.rang DESC")
    resultat = _lire(requete, (jour, *params))
    score = _lire("SELECT date, score_finance, nb_signaux_en_alerte, signaux_en_alerte FROM score_jour "
                  "WHERE date <= ? ORDER BY date DESC LIMIT 1", (jour,))
    resultat["score_du_jour"] = dict(zip(score["colonnes"], score["lignes"][0])) if score["lignes"] else None
    resultat["remarque_lecture"] = ("indicateur = variation en % sur l'horizon (niveau pour le GSCPI) ; alerte = 1 si "
                                    "l'indicateur dépasse le seuil ; rang 0,99 = parmi les 1 % les plus extrêmes de 2010-2020. "
                                    "Une série mensuelle est datée en fin de mois.")
    return resultat


@outil("lister_alertes",
       "Liste les épisodes d'alerte (jours où un signal a dépassé son seuil, regroupés) avec la valeur la plus "
       "extrême et la conséquence pour la supply chain. Pour repérer quand et sur quoi les marchés ou la bourse "
       "d'un fournisseur ont alerté.",
       {"signal": {"type": "string", "description": "identifiant du signal, ex. brent, chute_wingtech (facultatif)"},
        "famille": {"type": "string", "description": "énergie, fret, change, métaux, prix fournisseurs ou fournisseurs (facultatif)"},
        "debut": {"type": "string", "description": "date de début AAAA-MM-JJ (facultatif)"},
        "fin": {"type": "string", "description": "date de fin AAAA-MM-JJ (facultatif)"}})
def lister_alertes(signal=None, famille=None, debut=None, fin=None):
    filtre, params = _filtres([("signal = ? COLLATE NOCASE", signal), ("famille = ? COLLATE NOCASE", famille),
                               ("fin >= ?", debut), ("debut <= ?", fin)])
    requete = ("SELECT signal, nom, famille, debut, fin, nb_observations, indicateur_extreme, seuil, impact "
               "FROM episodes" + filtre + " ORDER BY debut DESC")
    resultat = _lire(requete, tuple(params))
    if resultat["tronque"]:   # trop d'épisodes : résumé par signal
        resume = _lire("SELECT signal, COUNT(*) AS episodes, MIN(debut) AS premier, MAX(debut) AS dernier "
                       "FROM episodes" + filtre + " GROUP BY signal ORDER BY episodes DESC", tuple(params))
        resultat["resume"] = {"colonnes": resume["colonnes"], "lignes": resume["lignes"]}
    return resultat


@outil("lister_fournisseurs",
       "Vue d'ensemble de tous les fournisseurs suivis en un seul appel : en alerte ou non, raisons de l'alerte, "
       "variation de l'action sur 20 et 5 séances, sanctions, procédures collectives. À utiliser pour toute question "
       "sur plusieurs fournisseurs (lesquels sont en alerte, lequel baisse le plus...).",
       {"en_alerte_seulement": {"type": "boolean", "description": "true pour ne garder que les fournisseurs en alerte"}})
def lister_fournisseurs(en_alerte_seulement=False):
    filtre = " WHERE en_alerte = 1" if en_alerte_seulement in (True, "true", "True", 1, "1") else ""
    resultat = _lire("SELECT cle, fournisseur, pays, produit, en_alerte, alertes, bourse_20j_pct, bourse_5j_pct, "
                     "maisons_meres, sanctions, procedures_collectives, donnees_manquantes FROM fournisseurs"
                     + filtre + " ORDER BY en_alerte DESC, cle")
    resultat["nb_en_alerte"] = sum(1 for ligne in resultat["lignes"] if ligne[4])

    def variation(v):
        return "non coté" if v is None else f"{v:+.1f} %"
    # une phrase toute faite par fournisseur : un petit modèle la recopie sans mélanger les colonnes
    resultat["resume"] = [
        f"{l[1]} ({l[2]}, {l[3]}) : {'EN ALERTE — ' + l[5] if l[4] else 'normal'} ; "
        f"action sur 20 séances {variation(l[6])}, sur 5 séances {variation(l[7])}"
        + (f" ; maison mère {l[8]}" if l[8] and l[8] != "-" else "")
        for l in resultat["lignes"]]
    return resultat


@outil("fiche_fournisseur",
       "Fiche d'un fournisseur suivi : pays, produit, maisons mères, sanctions (sur lui ou sa maison mère), "
       "procédures collectives, raisons de l'alerte, dernière variation de l'action sur 20 et 5 séances, ses "
       "épisodes d'alerte boursière récents et les règles qui le citent.",
       {"fournisseur": {"type": "string", "description": "clé (wingtech, nexperia...) ou nom du fournisseur"}},
       ["fournisseur"])
def fiche_fournisseur(fournisseur: str):
    motif = f"%{fournisseur.strip()}%"
    fiche = _lire("SELECT * FROM fournisseurs WHERE cle = ? COLLATE NOCASE OR fournisseur LIKE ? OR nom_legal LIKE ? "
                  "ORDER BY cle = ? COLLATE NOCASE DESC LIMIT 1", (fournisseur.strip(), motif, motif, fournisseur.strip()))
    if not fiche["lignes"]:
        noms = _lire("SELECT cle, fournisseur FROM fournisseurs ORDER BY cle")["lignes"]
        return {"erreur": f"Fournisseur inconnu : {fournisseur}. Fournisseurs suivis : "
                          + ", ".join(f"{c} ({n})" for c, n in noms)}
    infos = dict(zip(fiche["colonnes"], fiche["lignes"][0]))
    cle = infos["cle"]
    episodes = _lire("SELECT signal, debut, fin, indicateur_extreme, seuil FROM episodes "
                     "WHERE signal IN (?, ?) AND debut >= '2024-01-01' ORDER BY debut DESC", (f"bourse_{cle}", f"chute_{cle}"))
    # le fournisseur et ses maisons mères : une règle qui vise la maison mère touche aussi la filiale
    noms = [cle, str(infos.get("nom_legal") or "")] + str(infos.get("maisons_meres") or "").split(";")
    mots = sorted({n.strip().split(",")[0].split(" ")[0] for n in noms if n and n.strip() not in ("-", "")})
    mots = [m for m in mots if len(m) >= 4]
    regles = _lire("SELECT DISTINCT zone, famille, publication, entree_en_vigueur, titre, url FROM regles WHERE "
                   + " OR ".join("(titre LIKE ? OR terme LIKE ?)" for _ in mots) + " ORDER BY publication DESC",
                   tuple(x for m in mots for x in (f"%{m}%", f"%{m}%"))) if mots else {"colonnes": [], "lignes": []}
    validation = _lire("SELECT cas, signal, type, impact, alerte_avant_impact, debut_episode, jours_avance FROM validation_cas "
                       "WHERE cas LIKE ? OR signal LIKE ?", (f"%{infos['fournisseur'].split(' ')[0]}%", f"%{cle}%"))
    return {"fournisseur": infos,
            "episodes_bourse_depuis_2024": {"colonnes": episodes["colonnes"], "lignes": episodes["lignes"]},
            "regles_qui_le_citent": {"colonnes": regles["colonnes"], "lignes": regles["lignes"]},
            "validation_sur_crises": {"colonnes": validation["colonnes"], "lignes": validation["lignes"]},
            "source_id": fiche["source_id"],
            "nb_lignes": 1 + episodes["nb_lignes"] + len(regles["lignes"]) + validation["nb_lignes"]}


@outil("lister_regles",
       "Liste les règles suivies (Federal Register américain : Entity List, droits de douane ; règles UE : CBAM, "
       "droits antidumping, sanctions) avec leur date de publication, d'entrée en vigueur et le délai pour réagir.",
       {"zone": {"type": "string", "enum": ["US", "UE"], "description": "US ou UE (facultatif)"},
        "depuis": {"type": "string", "description": "publiées depuis cette date AAAA-MM-JJ (facultatif)"},
        "mot_cle": {"type": "string", "description": "mot à chercher dans le titre, ex. Wingtech, tariff (facultatif)"}})
def lister_regles(zone=None, depuis=None, mot_cle=None):
    filtre, params = _filtres([("zone = ?", zone), ("publication >= ?", depuis),
                               ("(titre LIKE ? OR terme LIKE ?)", f"%{mot_cle}%" if mot_cle else None)])
    if mot_cle:
        params.append(f"%{mot_cle}%")     # le même mot pour titre et terme
    return _lire("SELECT DISTINCT zone, famille, publication, entree_en_vigueur, delai_jours, titre, effet, url FROM regles"
                 + filtre + " ORDER BY publication DESC", tuple(params))
