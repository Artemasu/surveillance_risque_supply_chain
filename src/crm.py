"""Suivi commercial des clients (back-office de l'équipe A.E.G.I.S.).

Un client est une entreprise qui utilise A.E.G.I.S. ou que l'équipe démarche. Deux cas :
  - client inscrit : il a créé son espace (src/onboarding.py). Sa fiche (data/clients/<id>.json) lui appartient :
    identité de l'entreprise, contact, consentements. Le back-office la lit sans jamais la modifier ;
  - prospect : entreprise saisie par l'équipe, sans espace ni compte.
Le suivi commercial (statut, offre, agents inclus, contrat, prochaine action, notes, journal des échanges) est rangé
à part, dans data/clients/suivi/<id>.json (hors Git, comme les fiches). Le client n'y a pas accès depuis
l'application ; il figure dans l'export de ses données (droit d'accès) et disparaît avec son espace (effacement).

Le back-office ne montre jamais la chaîne d'un client : seulement sa taille (nombre de maillons et de liens).
"""
from __future__ import annotations

import json
import re
import secrets
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal, Optional

import yaml
from pydantic import BaseModel, ConfigDict, Field

STATUTS = {
    "prospect": "Prospect",          # démarché, pas encore d'espace
    "essai": "Essai",                # espace ouvert, période d'essai ou pilote
    "actif": "Actif",                # client sous contrat
    "suspendu": "Suspendu",          # connexion fermée (impayé, pause...)
    "perdu": "Perdu",                # a refusé, résilié ou ne répond plus : connexion fermée
}
ACCES_FERME = {"suspendu", "perdu"}  # un client inscrit avec ce statut ne peut plus se connecter
OFFRES = {"decouverte": "Découverte", "standard": "Standard", "premium": "Premium", "sur_mesure": "Sur mesure"}
AGENTS = ("medias", "meteo", "finance")
TYPES_JOURNAL = {"appel": "Appel", "rdv": "Rendez-vous", "email": "E-mail", "demo": "Démo", "note": "Note",
                 "systeme": "Automatique"}
CONSERVATION_PROSPECT_JOURS = 3 * 365   # CNIL : 3 ans après le dernier contact avec un prospect
_ID = re.compile(r"[a-z0-9]{16}")
_Date = date                             # alias : le champ « date » de Action masquerait le type


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Action(Strict):
    date: Optional[_Date] = None
    texte: str = Field(default="", max_length=200)


class ContactProspect(Strict):
    prenom: str = Field(default="", max_length=60)
    nom: str = Field(default="", max_length=60)
    email: str = Field(default="", max_length=120)
    fonction: str = Field(default="", max_length=80)
    telephone: str = Field(default="", max_length=30)


class Suivi(Strict):
    """Champs modifiables par l'équipe."""
    statut: Literal["prospect", "essai", "actif", "suspendu", "perdu"] = "essai"
    offre: Optional[Literal["decouverte", "standard", "premium", "sur_mesure"]] = None
    agents: dict[str, bool] = Field(default_factory=lambda: {a: True for a in AGENTS})
    montant_annuel: Optional[float] = Field(default=None, ge=0, le=10_000_000)   # € HT
    contrat_debut: Optional[date] = None
    contrat_fin: Optional[date] = None
    origine: str = Field(default="", max_length=80)        # salon, recommandation, inscription sur le site...
    prochaine_action: Action = Field(default_factory=Action)
    notes: str = Field(default="", max_length=4000)


class Prospect(Strict):
    """Entreprise saisie par l'équipe (pas d'espace). L'identité est modifiable tant qu'elle ne s'est pas inscrite."""
    societe: str = Field(min_length=2, max_length=120)
    secteur: str = Field(default="", max_length=80)
    pays: str = Field(default="", max_length=120)
    taille: Optional[Literal["TPE", "PME", "ETI", "Grande entreprise"]] = None
    contact: ContactProspect = Field(default_factory=ContactProspect)


class MiseAJour(Suivi):
    identite: Optional[Prospect] = None                    # prospects uniquement


class Echange(Strict):
    type: Literal["appel", "rdv", "email", "demo", "note"] = "note"
    texte: str = Field(min_length=1, max_length=2000)


def _maintenant() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Clientele:
    """Lecture des fiches d'inscription et lecture / écriture du suivi commercial."""

    def __init__(self, data_dir: Path):
        self.data_dir = Path(data_dir)
        self.fiches = self.data_dir / "clients"
        self.dossier = self.fiches / "suivi"

    # ------------------------------------------------------------------ fichiers
    def _verifier(self, client_id: str) -> str:
        if not _ID.fullmatch(client_id or ""):
            raise KeyError(client_id)
        return client_id

    def _fiche(self, client_id: str) -> Optional[dict]:
        f = self.fiches / f"{self._verifier(client_id)}.json"
        if not f.exists():
            return None
        fiche = json.loads(f.read_text(encoding="utf-8"))
        fiche.pop("authentification", None)                # l'empreinte du mot de passe ne sort jamais d'ici
        return fiche

    def _suivi_brut(self, client_id: str) -> Optional[dict]:
        f = self.dossier / f"{self._verifier(client_id)}.json"
        return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None

    def _ecrire(self, client_id: str, doc: dict) -> None:
        self.dossier.mkdir(parents=True, exist_ok=True)
        (self.dossier / f"{client_id}.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1, default=str),
                                                        encoding="utf-8")

    def _ids(self) -> list[str]:
        ids = {f.stem for f in self.fiches.glob("*.json") if _ID.fullmatch(f.stem)}
        if self.dossier.exists():
            ids |= {f.stem for f in self.dossier.glob("*.json") if _ID.fullmatch(f.stem)}
        return sorted(ids)

    def _doc(self, client_id: str, fiche: Optional[dict]) -> dict:
        """Suivi enregistré, ou suivi par défaut d'un client qui vient de s'inscrire."""
        doc = self._suivi_brut(client_id)
        if doc is None:
            if fiche is None:
                raise KeyError(client_id)
            doc = {"suivi": Suivi().model_dump(mode="json"), "journal": [], "cree_le": fiche.get("cree_le"),
                   "derniere_connexion": None}
        return doc

    def _chaine(self, fiche: Optional[dict]) -> Optional[dict]:
        """Taille de la chaîne déclarée (jamais son contenu)."""
        if not fiche or not fiche.get("topologie"):
            return None
        f = self.data_dir / fiche["topologie"]
        try:
            topo = yaml.safe_load(f.read_text(encoding="utf-8")) or {}
        except (OSError, yaml.YAMLError):
            return None
        return {"maillons": len(topo.get("nodes") or []), "liens": len(topo.get("edges") or []),
                "gabarit": bool((topo.get("meta") or {}).get("simulated_suppliers"))}

    # ------------------------------------------------------------------ lecture
    def resume(self, client_id: str) -> dict:
        fiche = self._fiche(client_id)
        doc = self._doc(client_id, fiche)
        if fiche:
            e, c = fiche["entreprise"], fiche["contact"]
            identite = {"societe": e["raison_sociale"], "secteur": e["secteur"], "pays": e["pays"], "taille": e["taille"],
                        "contact": {"prenom": c["prenom"], "nom": c["nom"], "email": c["email"],
                                    "fonction": c.get("fonction") or "", "telephone": ""}}
        else:
            identite = doc["identite"]
        journal = doc.get("journal", [])
        dernier_contact = max((j["date"] for j in journal if j.get("type") != "systeme"), default=None)
        return {
            "id": client_id,
            "inscrit": fiche is not None,
            **identite,
            **doc["suivi"],
            "cree_le": fiche["cree_le"] if fiche else doc.get("cree_le"),
            "derniere_connexion": doc.get("derniere_connexion"),
            "dernier_contact": dernier_contact,
            "nb_echanges": sum(1 for j in journal if j.get("type") != "systeme"),
            "chaine": self._chaine(fiche),
            "conservation_jusqu_au": fiche.get("conservation_jusqu_au") if fiche else doc.get("conservation_jusqu_au"),
        }

    def lister(self) -> list[dict]:
        sortie = []
        for cid in self._ids():
            try:
                sortie.append(self.resume(cid))
            except (KeyError, OSError, ValueError):
                continue                                   # fichier illisible : ignoré plutôt que de tout bloquer
        return sorted(sortie, key=lambda c: c.get("cree_le") or "", reverse=True)

    def detail(self, client_id: str) -> dict:
        r = self.resume(client_id)
        fiche = self._fiche(client_id)
        doc = self._doc(client_id, fiche)
        r["journal"] = list(reversed(doc.get("journal", [])))          # le plus récent d'abord (ajouts chronologiques)
        if fiche:
            r["espace"] = {"consentements": fiche.get("consentements"), "topologie": fiche.get("topologie"),
                           "scenario": fiche.get("scenario")}
        return r

    # ------------------------------------------------------------------ écriture
    def creer_prospect(self, p: Prospect, suivi: Optional[Suivi], auteur: str) -> str:
        client_id = secrets.token_hex(8)
        s = (suivi or Suivi(statut="prospect")).model_dump(mode="json")
        maintenant = _maintenant()
        doc = {"identite": p.model_dump(mode="json"), "suivi": s, "cree_le": maintenant, "derniere_connexion": None,
               "journal": [{"id": secrets.token_hex(4), "date": maintenant, "type": "systeme",
                            "texte": "Prospect créé", "auteur": auteur}]}
        doc["conservation_jusqu_au"] = self._conservation()
        self._ecrire(client_id, doc)
        return client_id

    @staticmethod
    def _conservation() -> str:
        return (date.today() + timedelta(days=CONSERVATION_PROSPECT_JOURS)).isoformat()

    def mettre_a_jour(self, client_id: str, maj: MiseAJour, auteur: str) -> dict:
        fiche = self._fiche(client_id)
        doc = self._doc(client_id, fiche)
        avant = doc["suivi"].get("statut")
        nouveau = maj.model_dump(mode="json", exclude={"identite"})
        nouveau["agents"] = {a: bool(nouveau["agents"].get(a, False)) for a in AGENTS}
        if fiche and nouveau["statut"] == "prospect":
            raise ValueError("un client inscrit a déjà un espace : il ne peut pas redevenir prospect")
        if maj.identite is not None:
            if fiche:
                raise ValueError("l'identité d'un client inscrit vient de sa fiche : elle ne se modifie pas ici")
            doc["identite"] = maj.identite.model_dump(mode="json")
        doc["suivi"] = nouveau
        if avant != nouveau["statut"]:
            doc.setdefault("journal", []).append({"id": secrets.token_hex(4), "date": _maintenant(), "type": "systeme",
                                                  "texte": f"Statut : {STATUTS.get(avant, avant)} → {STATUTS[nouveau['statut']]}",
                                                  "auteur": auteur})
        self._ecrire(client_id, doc)
        return self.detail(client_id)

    def ajouter_echange(self, client_id: str, e: Echange, auteur: str) -> dict:
        fiche = self._fiche(client_id)
        doc = self._doc(client_id, fiche)
        doc.setdefault("journal", []).append({"id": secrets.token_hex(4), "date": _maintenant(), "type": e.type,
                                              "texte": e.texte, "auteur": auteur})
        if not fiche:
            doc["conservation_jusqu_au"] = self._conservation()   # le délai repart du dernier contact
        self._ecrire(client_id, doc)
        return self.detail(client_id)

    def supprimer_prospect(self, client_id: str) -> None:
        if self._fiche(client_id) is not None:
            raise ValueError("client inscrit : sa suppression passe par l'effacement de son espace")
        f = self.dossier / f"{self._verifier(client_id)}.json"
        if not f.exists():
            raise KeyError(client_id)
        f.unlink()

    # ------------------------------------------------------------------ liens avec l'inscription et la connexion
    def rattacher_inscription(self, client_id: str, email: str) -> Optional[str]:
        """Un prospect qui s'inscrit avec la même adresse : son suivi passe sur son nouvel espace (statut essai)."""
        email = (email or "").lower()
        if not self.dossier.exists() or not email:
            return None
        for f in self.dossier.glob("*.json"):
            if f.stem == client_id or (self.fiches / f.name).exists():
                continue
            doc = json.loads(f.read_text(encoding="utf-8"))
            if (doc.get("identite", {}).get("contact", {}).get("email") or "").lower() != email:
                continue
            doc.pop("identite", None)
            doc.pop("conservation_jusqu_au", None)
            if doc["suivi"].get("statut") == "prospect":
                doc["suivi"]["statut"] = "essai"
            doc.setdefault("journal", []).append({"id": secrets.token_hex(4), "date": _maintenant(), "type": "systeme",
                                                  "texte": "Inscription sur le site : espace client créé", "auteur": "A.E.G.I.S."})
            self._ecrire(client_id, doc)
            f.unlink()
            return f.stem
        return None

    def statut(self, client_id: str) -> Optional[str]:
        doc = self._suivi_brut(client_id)
        return doc["suivi"].get("statut") if doc else None

    def noter_connexion(self, client_id: str) -> None:
        fiche = self._fiche(client_id)
        doc = self._doc(client_id, fiche)
        doc["derniere_connexion"] = _maintenant()
        self._ecrire(client_id, doc)
