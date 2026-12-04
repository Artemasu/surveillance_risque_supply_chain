"""Édition des chaînes d'approvisionnement depuis l'interface (sans toucher au YAML à la main).

L'interface envoie la chaîne telle que l'utilisateur la voit (maillons, liens) ; ce module la complète et la
rend valide pour le moteur de graphe :
  - identifiants des nouveaux maillons tirés de leur type et de leur nom (sup_bosch, port_anvers...) ;
  - rang (tier) et criticité par défaut selon le type ;
  - parts d'intrant : pour chaque usine (ou maillon) cible et chaque catégorie d'intrant, les parts des liens
    actifs sont ramenées à 100 % (au prorata de ce qui a été saisi, ou à parts égales si rien n'est saisi) ;
  - liens de secours : part nulle (ils ne propagent pas), capacité activable par défaut 30 % ;
  - liaisons météo / finance vers des maillons supprimés : retirées.
Le résultat est vérifié par OntologyEngine (cycle, maillon inconnu, parts) avant tout enregistrement.
"""
from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

import yaml

from src.graph.ontology_engine import OntologyEngine

TYPES = ("matiere_premiere", "fournisseur", "port", "hub", "usine", "produit_fini")
PREFIXE = {"matiere_premiere": "rm", "fournisseur": "sup", "port": "port", "hub": "hub", "usine": "plant", "produit_fini": "prod"}
RANG = {"matiere_premiere": 4, "fournisseur": 2, "port": 2, "hub": 2, "usine": 1, "produit_fini": 0}
CHAMPS_NOEUD = ("id", "name", "type", "tier", "criticality", "country", "place", "lat", "lon", "stock_days", "aliases",
                "company", "weather_watch", "keywords")
CHAMPS_LIEN = ("source", "target", "input", "dependency", "lead_time_days", "backup", "capacity")
PROVISOIRE = "nouveau_"                     # préfixe des identifiants donnés par l'interface aux maillons pas encore enregistrés


def slug(texte: str) -> str:
    texte = unicodedata.normalize("NFKD", texte or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", texte.lower()).strip("_")[:40] or "maillon"


def _liste(v: Any) -> list[str]:
    if isinstance(v, str):
        v = v.split(",")
    return [str(x).strip() for x in (v or []) if str(x).strip()]


def _noeud(raw: dict, pris: set[str]) -> dict:
    type_ = raw.get("type")
    if type_ not in TYPES:
        raise ValueError(f"type de maillon inconnu : {type_!r}")
    nom = str(raw.get("name") or "").strip()
    if not nom:
        raise ValueError("un maillon n'a pas de nom")
    nid = str(raw.get("id") or "").strip()
    if not nid:
        base = f"{PREFIXE[type_]}_{slug(nom)}"
        nid, k = base, 2
        while nid in pris:
            nid, k = f"{base}_{k}", k + 1
    pris.add(nid)
    n: dict[str, Any] = {"id": nid, "name": nom, "type": type_,
                         "tier": int(raw["tier"]) if raw.get("tier") is not None else RANG[type_],
                         "criticality": float(raw["criticality"]) if raw.get("criticality") is not None else 0.6}
    for champ in ("country", "place"):
        if raw.get(champ):
            n[champ] = str(raw[champ]).strip()
    for champ in ("lat", "lon"):
        if raw.get(champ) not in (None, ""):
            n[champ] = round(float(raw[champ]), 4)
    if raw.get("stock_days") not in (None, "", 0):
        n["stock_days"] = float(raw["stock_days"])
    # un site géolocalisé est surveillé par l'agent météo ; un fournisseur ou une usine est cherché par nom dans la presse
    n["weather_watch"] = bool(raw.get("weather_watch", "lat" in n and type_ != "produit_fini"))
    if raw.get("company", type_ in ("fournisseur", "usine")):
        n["company"] = True
    n["aliases"] = _liste(raw.get("aliases"))
    if _liste(raw.get("keywords")):
        n["keywords"] = _liste(raw.get("keywords"))
    return n


def _parts(liens: list[dict]) -> None:
    """Parts des liens actifs ramenées à 1 par (cible, intrant) ; arrondi exact sur le dernier lien."""
    groupes: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for e in liens:
        if not e["backup"]:
            groupes[(e["target"], e["input"])].append(e)
    for groupe in groupes.values():
        total = sum(e["dependency"] for e in groupe)
        for e in groupe:
            e["dependency"] = round(e["dependency"] / total if total > 0 else 1 / len(groupe), 4)
        groupe[-1]["dependency"] = round(1 - sum(e["dependency"] for e in groupe[:-1]), 4)


def normaliser(doc: dict, base: dict | None = None) -> dict:
    """Chaîne saisie dans l'interface -> topologie complète et valide (lève ValueError en français sinon).

    `base` : topologie actuelle, dont on garde les sections que l'interface n'édite pas (gazetteer, liaisons météo
    et finance, surveillance des marchés) en retirant ce qui visait un maillon supprimé.
    """
    base = dict(base or {})
    # identifiant provisoire de l'interface (« nouveau_… ») : remplacé par un identifiant lisible, liens compris
    provisoire = lambda i: str(i or "").startswith(PROVISOIRE)
    donnes = [str(n.get("id")) for n in doc.get("nodes", []) if n.get("id") and not provisoire(n.get("id"))]
    doublons = {i for i in donnes if donnes.count(i) > 1}
    if doublons:
        raise ValueError(f"maillons en double : {', '.join(sorted(doublons))}")
    pris: set[str] = set(donnes)                       # les nouveaux maillons prennent un identifiant libre
    noeuds, renomme = [], {}
    for raw in doc.get("nodes", []):
        n = _noeud({**raw, "id": None} if provisoire(raw.get("id")) else raw, pris)
        if provisoire(raw.get("id")):
            renomme[raw["id"]] = n["id"]
        noeuds.append(n)
    par_id = {n["id"]: n for n in noeuds}

    liens, vus = [], set()
    for raw in doc.get("edges", []):
        src, cib = renomme.get(raw.get("source"), raw.get("source")), renomme.get(raw.get("target"), raw.get("target"))
        if src not in par_id or cib not in par_id:
            continue                                    # lien vers un maillon supprimé : retiré
        if src == cib:
            raise ValueError(f"« {par_id[src]['name']} » ne peut pas se fournir lui-même")
        secours = bool(raw.get("backup"))
        # catégorie d'intrant gardée telle que saisie (minuscules, espaces réduits) : elle s'affiche dans l'interface
        texte = re.sub(r"\s+", " ", str(raw.get("input") or "")).strip().lower()
        intrant = texte or ("production" if par_id[cib]["type"] == "produit_fini" else par_id[src]["name"].lower())
        cle = (src, cib, intrant, secours)
        if cle in vus:
            continue
        vus.add(cle)
        e = {"source": src, "target": cib, "input": intrant,
             "dependency": 0.0 if secours else max(0.0, float(raw.get("dependency") or 0)),
             "lead_time_days": max(0.0, float(raw.get("lead_time_days") or 0))}
        if secours:
            e["backup"] = True
            e["capacity"] = min(1.0, max(0.0, float(raw.get("capacity") if raw.get("capacity") not in (None, "") else 0.3)))
        elif raw.get("capacity") not in (None, "", 0):
            e["capacity"] = min(1.0, max(0.0, float(raw["capacity"])))
        liens.append(e)
    for e in liens:
        e["backup"] = e.get("backup", False)
    _parts(liens)
    for e in liens:
        if not e["backup"]:
            e.pop("backup")

    meta = dict(base.get("meta") or {})
    for champ in ("name", "company", "sector"):
        if (doc.get("meta") or {}).get(champ) is not None:
            meta[champ] = str(doc["meta"][champ]).strip()
    if not meta.get("name"):
        meta["name"] = meta.get("company") or "Chaîne sans nom"

    out: dict[str, Any] = {"meta": meta, "nodes": noeuds, "edges": liens}
    garde = set(par_id)
    if base.get("gazetteer"):
        out["gazetteer"] = base["gazetteer"]
    mw = [{**m, "nodes": [x for x in m.get("nodes", []) if x in garde]} for m in base.get("market_watch", [])]
    if [m for m in mw if m["nodes"]]:
        out["market_watch"] = [m for m in mw if m["nodes"]]
    ws = [w for w in base.get("weather_sites", []) if w.get("node") in garde]
    if ws:
        out["weather_sites"] = ws
    ms = [{**m, "nodes": [x for x in m.get("nodes", []) if x in garde]} for m in base.get("market_signals", [])]
    if ms:
        out["market_signals"] = ms
    su = [s for s in base.get("suppliers", []) if s.get("node") in garde]
    if su:
        out["suppliers"] = su
    OntologyEngine(out)                                 # cycle, parts, maillon inconnu : ValueError explicite
    return out


ENTETE = ("# Chaîne d'approvisionnement modifiée depuis l'interface A.E.G.I.S. le {quand}.\n"
          "# Sens des liens : source -> target = « source fournit target ». Les parts (dependency) d'une même\n"
          "# catégorie d'intrant valent 100 % par cible ; un lien de secours (backup) a une part nulle.\n\n")


def ecrire_copie(chemin: Path) -> Path:
    """Copie datée de la topologie dans data/topologies/.versions/ (avant modification ou suppression)."""
    dossier = chemin.parent / ".versions" if chemin.parent.name == "topologies" else chemin.parent / "topologies" / ".versions"
    dossier.mkdir(parents=True, exist_ok=True)
    copie = dossier / f"{chemin.stem}-{datetime.now():%Y%m%d-%H%M%S}.yaml"
    copie.write_text(chemin.read_text(encoding="utf-8"), encoding="utf-8")
    return copie


def ecrire(chemin: Path, topo: dict) -> Path | None:
    """Enregistre la topologie ; l'ancienne version est gardée dans data/topologies/.versions/."""
    sauvegarde = ecrire_copie(chemin) if chemin.exists() else None
    corps = yaml.safe_dump(topo, allow_unicode=True, sort_keys=False, default_flow_style=None, width=1000)
    chemin.write_text(ENTETE.format(quand=f"{datetime.now():%d/%m/%Y à %H:%M}") + corps, encoding="utf-8")
    return sauvegarde


def nouvelle(company: str, name: str | None = None, sector: str | None = None) -> dict:
    """Chaîne vide d'une nouvelle entreprise, à compléter dans l'éditeur."""
    company = (company or "").strip()
    if not company:
        raise ValueError("le nom de l'entreprise est obligatoire")
    return {"meta": {"name": (name or "").strip() or f"Chaîne de {company}", "company": company,
                     "sector": (sector or "").strip() or "autre"}, "nodes": [], "edges": []}
