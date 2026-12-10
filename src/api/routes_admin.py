"""Back-office commercial : liste des clients et prospects, fiche, suivi et journal des échanges.

Réservé aux comptes équipe (ROUTES_EQUIPE dans src/auth.py, vérifié aussi ici). Le back-office ne montre ni la
chaîne d'un client ni ses analyses : seulement son identité déclarée, son contrat et l'historique commercial.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException, Request

from src.crm import AGENTS, OFFRES, STATUTS, TYPES_JOURNAL, Clientele, Echange, MiseAJour, Prospect, Suivi

router = APIRouter(prefix="/admin/clients", tags=["back-office"])


def _clientele(request: Request) -> tuple[Clientele, str]:
    session = getattr(request.state, "session", None)
    if session is not None and session.get("role") != "equipe":
        raise HTTPException(status_code=403, detail="réservé à l'équipe A.E.G.I.S.")
    auteur = (session or {}).get("nom") or (session or {}).get("email") or "équipe"
    return Clientele(request.app.state.service.data_dir), auteur


class NouveauProspect(Prospect):
    suivi: Optional[Suivi] = None


@router.get("/parametres")
def parametres() -> dict:
    """Listes de valeurs du formulaire."""
    return {"statuts": STATUTS, "offres": OFFRES, "agents": list(AGENTS), "types_journal": TYPES_JOURNAL}


@router.get("")
def lister(request: Request) -> list[dict]:
    clientele, _ = _clientele(request)
    return clientele.lister()


@router.post("", status_code=201)
def creer(p: NouveauProspect, request: Request) -> dict:
    clientele, auteur = _clientele(request)
    suivi = p.suivi
    cid = clientele.creer_prospect(Prospect(**p.model_dump(exclude={"suivi"})), suivi, auteur)
    return clientele.detail(cid)


@router.get("/{client_id}")
def detail(client_id: str, request: Request) -> dict:
    clientele, _ = _clientele(request)
    try:
        return clientele.detail(client_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="client introuvable")


@router.put("/{client_id}")
def mettre_a_jour(client_id: str, maj: MiseAJour, request: Request) -> dict:
    clientele, auteur = _clientele(request)
    try:
        return clientele.mettre_a_jour(client_id, maj, auteur)
    except KeyError:
        raise HTTPException(status_code=404, detail="client introuvable")
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.post("/{client_id}/journal", status_code=201)
def ajouter_echange(client_id: str, e: Echange, request: Request) -> dict:
    clientele, auteur = _clientele(request)
    try:
        return clientele.ajouter_echange(client_id, e, auteur)
    except KeyError:
        raise HTTPException(status_code=404, detail="client introuvable")


@router.delete("/{client_id}")
def supprimer(client_id: str, request: Request) -> dict:
    """Prospects seulement : un client inscrit passe par l'effacement de son espace (DELETE /clients/{id})."""
    clientele, _ = _clientele(request)
    try:
        clientele.supprimer_prospect(client_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="prospect introuvable")
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e))
    return {"supprime": client_id}
