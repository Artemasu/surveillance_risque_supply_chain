"""Back-office commercial : droits, prospects, suivi, journal, suspension et RGPD."""
import json

from src import auth
from tests.test_auth import app, entete  # noqa: F401  (fixture partagée)
from tests.test_onboarding import inscription


def equipe(c, data):
    auth.creer_compte_equipe("equipe@aegis.fr", "Léonie", "Demo-Aegis-2027", data)
    return entete(c, "equipe@aegis.fr", "Demo-Aegis-2027")[0]


def test_reserve_a_l_equipe_et_sans_la_chaine(app):
    c, data = app
    a = c.post("/clients/inscription", json=inscription()).json()
    h_client, _ = entete(c, "c.martin@orvane-sante.fr", "Chaine-2026-sure")
    assert c.get("/admin/clients", headers=h_client).status_code == 403
    h = equipe(c, data)
    liste = c.get("/admin/clients", headers=h).json()
    assert len(liste) == 1
    fiche = liste[0]
    assert fiche["id"] == a["client_id"] and fiche["inscrit"] and fiche["statut"] == "essai"
    assert fiche["societe"] == "Orvane Santé" and fiche["chaine"]["maillons"] == a["noeuds"]
    assert fiche["derniere_connexion"]                         # connexion du client enregistrée
    texte = json.dumps(c.get(f"/admin/clients/{a['client_id']}", headers=h).json())
    assert "scrypt" not in texte and "Deccan" not in texte     # ni mot de passe, ni contenu de la chaîne


def test_prospect_suivi_journal_et_suppression(app):
    c, data = app
    h = equipe(c, data)
    r = c.post("/admin/clients", headers=h, json={"societe": "Valdor Industrie", "secteur": "Automobile",
                                                  "contact": {"prenom": "Lou", "nom": "Bernard", "email": "lou@valdor.fr"}})
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["statut"] == "prospect" and not p["inscrit"] and p["journal"][0]["texte"] == "Prospect créé"
    maj = {"statut": "essai", "offre": "standard", "montant_annuel": 12000, "contrat_fin": "2027-06-30",
           "agents": {"medias": True, "meteo": False, "finance": True},
           "prochaine_action": {"date": "2027-01-15", "texte": "Démo avec les achats"}}
    d = c.put(f"/admin/clients/{p['id']}", headers=h, json=maj).json()
    assert d["statut"] == "essai" and d["agents"]["meteo"] is False and d["prochaine_action"]["texte"] == "Démo avec les achats"
    assert "Prospect → Essai" in d["journal"][0]["texte"]
    d = c.post(f"/admin/clients/{p['id']}/journal", headers=h, json={"type": "appel", "texte": "Intéressés par la finance"}).json()
    assert d["nb_echanges"] == 1 and d["journal"][0]["auteur"] == "Léonie"
    assert c.put(f"/admin/clients/{p['id']}", headers=h, json={"statut": "inconnu"}).status_code == 422
    assert c.delete(f"/admin/clients/{p['id']}", headers=h).status_code == 200
    assert c.get(f"/admin/clients/{p['id']}", headers=h).status_code == 404


def test_suspension_ferme_la_connexion(app):
    c, data = app
    a = c.post("/clients/inscription", json=inscription()).json()
    h = equipe(c, data)
    assert c.put(f"/admin/clients/{a['client_id']}", headers=h, json={"statut": "prospect"}).status_code == 422
    assert c.delete(f"/admin/clients/{a['client_id']}", headers=h).status_code == 409     # effacement RGPD à part
    c.put(f"/admin/clients/{a['client_id']}", headers=h, json={"statut": "suspendu"})
    r = c.post("/auth/connexion", json={"email": "c.martin@orvane-sante.fr", "mot_de_passe": "Chaine-2026-sure"})
    assert r.status_code == 401 and "suspendu" in r.json()["detail"]
    c.put(f"/admin/clients/{a['client_id']}", headers=h, json={"statut": "actif"})
    entete(c, "c.martin@orvane-sante.fr", "Chaine-2026-sure")


def test_prospect_qui_s_inscrit_et_droits_rgpd(app):
    c, data = app
    h = equipe(c, data)
    p = c.post("/admin/clients", headers=h, json={"societe": "Orvane", "contact": {"email": "C.Martin@orvane-sante.fr"}}).json()
    c.post(f"/admin/clients/{p['id']}/journal", headers=h, json={"type": "rdv", "texte": "Salon Supply Chain"})
    a = c.post("/clients/inscription", json=inscription()).json()
    liste = c.get("/admin/clients", headers=h).json()
    assert [x["id"] for x in liste] == [a["client_id"]]            # le prospect est devenu le client inscrit
    d = c.get(f"/admin/clients/{a['client_id']}", headers=h).json()
    assert d["statut"] == "essai" and d["nb_echanges"] == 1 and d["societe"] == "Orvane Santé"
    h_client, _ = entete(c, "c.martin@orvane-sante.fr", "Chaine-2026-sure")
    export = c.get(f"/clients/{a['client_id']}/export", headers=h_client).json()
    assert export["suivi_commercial"]["journal"]                    # droit d'accès : le suivi est inclus
    c.delete(f"/clients/{a['client_id']}", headers=h_client)
    assert not (data / "clients" / "suivi" / f"{a['client_id']}.json").exists()
    assert c.get("/admin/clients", headers=h).json() == []
