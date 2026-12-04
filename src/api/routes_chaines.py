"""Édition des entreprises et de leurs chaînes depuis l'interface (réglages) : lire, créer, enregistrer.

Droits : un compte équipe voit et modifie toutes les chaînes et peut créer des entreprises ; un compte client ne
voit et ne modifie que la sienne (src/auth.py, topologie_autorisee).
"""
from __future__ import annotations

from typing import Any, Optional

import yaml
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from src.auth import topologie_autorisee
from src.chaines import ecrire, ecrire_copie, normaliser, nouvelle, slug

router = APIRouter(prefix="/chaines", tags=["chaînes"])


class Document(BaseModel):
    meta: dict[str, Any] = {}
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []


class Creation(BaseModel):
    company: str
    name: Optional[str] = None
    sector: Optional[str] = None


def _svc(request: Request):
    return request.app.state.service


def _session(request: Request):
    return getattr(request.state, "session", None)


def _chemin(request: Request, ref: Optional[str]):
    if not topologie_autorisee(_session(request), ref):
        raise HTTPException(status_code=403, detail="chaîne réservée à un autre client")
    try:
        return _svc(request).resolve_topology(ref or None)
    except Exception:
        raise HTTPException(status_code=404, detail=f"chaîne introuvable : {ref!r}")


def _scenarios_lies(request: Request, ref: Optional[str]) -> list[str]:
    """Scénarios de démonstration construits sur cette chaîne (modifier ses maillons peut les dérégler)."""
    cible = ref or "topology.yaml"
    return [s["title"] for s in _svc(request).list_scenarios() if (s.get("topology") or "topology.yaml") == cible]


@router.get("/document")
def lire(request: Request, ref: Optional[str] = None) -> dict:
    """Chaîne telle que l'éditeur la montre : identité, maillons et liens."""
    chemin = _chemin(request, ref)
    topo = yaml.safe_load(chemin.read_text(encoding="utf-8")) or {}
    return {"ref": ref or None, "meta": topo.get("meta", {}), "nodes": topo.get("nodes", []), "edges": topo.get("edges", []),
            "scenarios": _scenarios_lies(request, ref)}


@router.put("/document")
def enregistrer(doc: Document, request: Request, ref: Optional[str] = None) -> dict:
    """Vérifie et enregistre la chaîne (ancienne version gardée). Erreur 422 en français si elle est incohérente."""
    chemin = _chemin(request, ref)
    base = yaml.safe_load(chemin.read_text(encoding="utf-8")) or {}
    try:
        topo = normaliser(doc.model_dump(), base)
    except (ValueError, TypeError) as e:
        raise HTTPException(status_code=422, detail=str(e))
    ecrire(chemin, topo)
    svc = _svc(request)
    if svc.topology_path == chemin.resolve():          # chaîne chargée : le moteur repart de la nouvelle version
        svc.topology_path = None
        svc.use_topology(chemin)
    return {"ref": ref or None, "meta": topo["meta"], "nodes": topo["nodes"], "edges": topo["edges"],
            "scenarios": _scenarios_lies(request, ref)}


@router.post("", status_code=201)
def creer(c: Creation, request: Request) -> dict:
    """Nouvelle entreprise : chaîne vide dans data/topologies/, à compléter dans l'éditeur. Compte équipe."""
    session = _session(request)
    if session is not None and session.get("role") != "equipe":
        raise HTTPException(status_code=403, detail="création réservée à l'équipe A.E.G.I.S.")
    try:
        topo = nouvelle(c.company, c.name, c.sector)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    dossier = _svc(request).data_dir / "topologies"
    dossier.mkdir(parents=True, exist_ok=True)
    base, k = slug(c.company), 2
    chemin = dossier / f"{base}.yaml"
    while chemin.exists():
        chemin, k = dossier / f"{base}_{k}.yaml", k + 1
    ecrire(chemin, topo)
    ref = f"topologies/{chemin.name}"
    return {"ref": ref, "meta": topo["meta"], "nodes": [], "edges": [], "scenarios": []}


@router.delete("")
def supprimer(request: Request, ref: str) -> dict:
    """Supprime une entreprise et sa chaîne (copie gardée dans data/topologies/.versions/). Compte équipe.

    Refusé pour la chaîne par défaut, pour une chaîne qui porte un scénario de démonstration (le scénario ne
    fonctionnerait plus) et pour l'espace d'un client inscrit (sa suppression passe par le droit à l'effacement).
    """
    session = _session(request)
    if session is not None and session.get("role") != "equipe":
        raise HTTPException(status_code=403, detail="suppression réservée à l'équipe A.E.G.I.S.")
    if not ref:
        raise HTTPException(status_code=409, detail="la chaîne par défaut ne peut pas être supprimée")
    chemin = _chemin(request, ref)
    svc = _svc(request)
    if chemin.resolve() == svc.default_topology:
        raise HTTPException(status_code=409, detail="la chaîne par défaut ne peut pas être supprimée")
    if chemin.name.startswith("client_"):
        raise HTTPException(status_code=409, detail="espace d'un client inscrit : utilisez la suppression de son espace (droit à l'effacement)")
    lies = _scenarios_lies(request, ref)
    if lies:
        raise HTTPException(status_code=409, detail=f"cette chaîne porte le scénario de démonstration « {' », « '.join(lies)} » : supprimez d'abord le scénario")
    sauvegarde = ecrire_copie(chemin)
    chemin.unlink()
    if svc.topology_path == chemin.resolve():          # chaîne chargée : retour à la chaîne par défaut
        svc.use_topology(svc.default_topology)
    for cle in [k for k in svc._live_cache if k[0] == ref]:
        svc._live_cache.pop(cle, None)
    return {"supprime": ref, "copie": sauvegarde.name}


@router.get("/lieu")
def lieu(q: str, request: Request) -> dict:
    """Coordonnées d'une ville (géocodage Open-Meteo), pour placer un maillon sur la carte sans les saisir."""
    from src.connectors.openmeteo import geocoder
    try:
        r = geocoder(q)
    except Exception:
        raise HTTPException(status_code=404, detail=f"lieu introuvable : « {q} »")
    return {"place": r.get("nom"), "country": r.get("pays"), "lat": r["lat"], "lon": r["lon"]}
