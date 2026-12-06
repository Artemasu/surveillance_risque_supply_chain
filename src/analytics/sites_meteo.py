"""Sites météo d'une topologie, au format du notebook météo (une ligne par site physique).

Une seule source de vérité : les nœuds `weather_watch` et la section `weather_sites` du YAML de la chaîne. Le
notebook `meteo/meteo-supply-chain/meteo_supply_chain.ipynb` lit cette table au lieu de redéfinir sa propre liste :
ajouter un site au graphe l'ajoute au notebook, et les identifiants restent ceux que l'application calibre.

Volontairement léger (PyYAML et pandas) pour tourner dans l'environnement du notebook.
"""
from __future__ import annotations

from pathlib import Path
from typing import Optional

import pandas as pd
import yaml

from src.analytics.weather_indicators import default_indicators

RACINE = Path(__file__).resolve().parents[2]
TOPOLOGIES = RACINE / "data" / "topologies"
COLONNES = ["site", "pays", "lat", "lon", "role", "fluvial", "indicateurs", "climat", "site_id", "noeuds"]


def sites_meteo(topologie: str = "semis_reels", climat_auto: bool = True) -> pd.DataFrame:
    """Une ligne par site météo de la topologie (fichier data/topologies/<topologie>.yaml ou chemin).

    - Sites listés dans `weather_sites` : dans l'ordre du YAML ; plusieurs nœuds peuvent partager un site
      (port et usine de Hambourg) : le premier donne les coordonnées et le nom affiché, les rôles s'ajoutent.
    - Autres nœuds `weather_watch` : un site chacun, indicateurs par défaut du type ajustés au climat.
    - `indicateurs` : liste du YAML si elle existe, sinon défaut type + climat.
    - `climat` : classe de Köppen-Geiger du YAML, sinon lue sur la carte si `climat_auto` et la carte est là."""
    chemin = Path(topologie)
    if not chemin.suffix:
        chemin = TOPOLOGIES / f"{topologie}.yaml"
    topo = yaml.safe_load(chemin.read_text(encoding="utf-8"))
    noeuds = {n["id"]: n for n in topo.get("nodes", [])}

    def _climat(n: dict, cfg: dict) -> Optional[str]:
        if cfg.get("climat"):
            return cfg["climat"]
        if climat_auto and n.get("lat") is not None:
            from src.connectors.koppen import classe_climatique
            return (classe_climatique(n["lat"], n["lon"]) or {}).get("classe")
        return None

    lignes: dict[str, dict] = {}
    for cfg in topo.get("weather_sites", []):
        n = noeuds.get(cfg.get("node"))
        if n is None or n.get("lat") is None:
            continue
        sid = cfg.get("site") or n["id"]
        if sid in lignes:                                    # site partagé : on ajoute le nœud et son rôle
            lignes[sid]["noeuds"].append(n["id"])
            role = cfg.get("role") or n.get("type")
            if role and role.lower() not in lignes[sid]["role"].lower():
                lignes[sid]["role"] += f" · {role[0].lower()}{role[1:]}"
            continue
        fluvial = bool(cfg.get("fluvial", False))
        climat = _climat(n, cfg)
        lignes[sid] = {"site": cfg.get("label") or n.get("place") or n["name"], "pays": cfg.get("pays") or n.get("country"),
                       "lat": n["lat"], "lon": n["lon"], "role": cfg.get("role") or n.get("type"), "fluvial": fluvial,
                       "indicateurs": list(cfg.get("indicators") or default_indicators(n.get("type", ""), fluvial, climat)),
                       "climat": climat, "site_id": sid, "noeuds": [n["id"]]}
    declares = {nid for ligne in lignes.values() for nid in ligne["noeuds"]}
    for n in noeuds.values():
        if not n.get("weather_watch") or n["id"] in declares or n.get("lat") is None:
            continue
        climat = _climat(n, {})
        lignes[n["id"]] = {"site": n.get("place") or n["name"], "pays": n.get("country"), "lat": n["lat"], "lon": n["lon"],
                           "role": n.get("type"), "fluvial": False,
                           "indicateurs": default_indicators(n.get("type", ""), False, climat),
                           "climat": climat, "site_id": n["id"], "noeuds": [n["id"]]}
    return pd.DataFrame(list(lignes.values()), columns=COLONNES)
