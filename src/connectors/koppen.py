"""Classe climatique de Köppen-Geiger (facultative) — repris de `meteo_collecte.py`.

Demande les cartes à 1 km de Beck et al. (2023) (archive koppen_geiger_tif.zip sur figshare) et le paquet
`rasterio`. Emplacement : variables KOPPEN_TIF (carte 1991-2020) et KOPPEN_LEGENDE (legend.txt), sinon
meteo/1991_2020/ et meteo/legend.txt du dépôt. Sans carte, `classe_climatique` renvoie None et tout le reste
fonctionne ; la classe peut aussi être écrite dans la topologie (`weather_sites[].climat`).
"""
from __future__ import annotations

import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Optional


# Emplacement par défaut dans le dépôt (carte 1991-2020 à 1 km, ~12 Mo, non versionnée) : évite de régler
# KOPPEN_TIF et KOPPEN_LEGENDE sur une machine où le notebook météo a déjà téléchargé la carte.
RACINE = Path(__file__).resolve().parents[2]
TIF_DEFAUT = RACINE / "meteo" / "1991_2020" / "koppen_geiger_0p00833333.tif"
LEGENDE_DEFAUT = RACINE / "meteo" / "legend.txt"


@lru_cache(maxsize=4)
def _legende(chemin: str) -> dict:
    out = {}
    for ligne in Path(chemin).read_text(encoding="utf-8", errors="ignore").splitlines():
        m = re.match(r"^\s*(\d+)\s*[:=]?\s+([A-Z][A-Za-z]{0,2})\b\s*(.*?)\s*(\[.*\])?\s*$", ligne)
        if m:
            out[int(m.group(1))] = f"{m.group(2)} – {m.group(3)}".strip(" –")
    return out


def _code_terrestre(carte, lat: float, lon: float, rayon: float = 0.15, pas: float = 0.025) -> tuple[int, float]:
    """Code du pixel ; sur l'eau (code 0, ex. un port en mer comme Yangshan), classe la plus fréquente des
    pixels terrestres dans un carré de ±rayon degrés. Renvoie (code, distance en degrés du point retenu)."""
    code = int(next(carte.sample([(lon, lat)]))[0])
    if code:
        return code, 0.0
    n = int(round(rayon / pas))
    pts = [(lon + i * pas, lat + j * pas) for i in range(-n, n + 1) for j in range(-n, n + 1)]
    trouves = [(int(v[0]), max(abs(x - lon), abs(y - lat))) for (x, y), v in zip(pts, carte.sample(pts)) if int(v[0])]
    if not trouves:
        return 0, 0.0
    codes = [c for c, _ in trouves]
    meilleur = max(set(codes), key=codes.count)
    return meilleur, min(d for c, d in trouves if c == meilleur)


@lru_cache(maxsize=512)
def _classe(lat: float, lon: float, tif: str, legende: Optional[str]) -> Optional[dict]:
    try:
        import rasterio
    except ImportError:
        return None
    with rasterio.open(tif) as carte:
        code, ecart = _code_terrestre(carte, lat, lon)
    if not code:
        return None
    libelle = _legende(legende).get(code) if legende and Path(legende).exists() else None
    return {"code": code, "classe": libelle.split(" – ")[0] if libelle else None, "libelle": libelle,
            "terre_voisine_deg": round(ecart, 3) or None, "source": "Beck et al. (2023), Köppen-Geiger 1 km"}


def classe_climatique(lat: float, lon: float, tif: Optional[str] = None, legende: Optional[str] = None) -> Optional[dict]:
    tif = tif or os.environ.get("KOPPEN_TIF") or (str(TIF_DEFAUT) if TIF_DEFAUT.exists() else None)
    legende = legende or os.environ.get("KOPPEN_LEGENDE") or (str(LEGENDE_DEFAUT) if LEGENDE_DEFAUT.exists() else None)
    if not tif or not Path(tif).exists():
        return None
    try:
        return _classe(round(float(lat), 4), round(float(lon), 4), str(tif), legende)
    except Exception:          # carte illisible : le climat reste facultatif
        return None
