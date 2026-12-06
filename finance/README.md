# Agent finance et marchés – Projet 6

Objectif : repérer à l'avance qu'un fournisseur va coûter plus cher, livrer en retard ou ne plus livrer du tout.

## Les cinq familles de signaux

| Famille | Sources | Accès |
| --- | --- | --- |
| 1. Marchés | Brent, cuivre, aluminium (yfinance) ; gaz Europe, zinc, nickel (Banque mondiale) ; gazole UE (Weekly Oil Bulletin) ; GSCPI ; EUR/USD, EUR/CNY (BCE) ; prix de production UE (Eurostat) | Automatique |
| 1. Marchés | Électricité de gros en Allemagne (Energy-Charts, Fraunhofer ISE, données ENTSO-E) | Automatique ; repli : fichier Ember dans `data/manuel/electricite_DE.csv` |
| 1. Marchés | Carbone EU ETS (ICAP) | Fichier CSV placé dans `data/manuel/carbone_eua.csv` (colonnes date, valeur) |
| 2. Fournisseurs cotés | Cours de bourse (yfinance), mesuré sur 20 séances (`bourse_`) et sur 5 séances (`chute_`) | Automatique |
| 3. Santé des fournisseurs | Procédures collectives (BODACC, entreprises françaises) | Automatique |
| 4. Règles et taxes | Federal Register (Entity List, droits de douane US, textes qui citent un fournisseur suivi) ; règles UE (tableau `REGLES_UE`, sourcé) | Automatique / suivi manuel |
| 5. Sanctions et propriété | Sanctions UE, Consolidated Screening List (US), maisons mères (GLEIF) | Automatique |

Les fournisseurs du cas d'étude sont décrits dans le tableau `FOURNISSEURS` de `finance_collecte.py` (nom légal, ticker s'il est coté, SIREN s'il est français).

**Deux mesures de la bourse.** La baisse sur 20 séances repère une difficulté qui s'installe (Wolfspeed avant sa faillite). La chute sur 5 séances repère un choc soudain : les 13 et 14/10/2025, l'action Wingtech perd deux séances de suite au plancher de −10 % (−21,8 % en 5 séances, seuil −18,4 %), alors que sur 20 séances la hausse de septembre masque la chute (−11,4 %, seuil −34,1 %). L'alerte part le 14/10/2025, 13 jours avant l'arrêt chez Honda. En contrepartie, la mesure sur 5 séances est plus bruyante : environ 1 à 1,8 épisode d'alerte par an et par action, contre 0,4 à 0,5 sur 20 séances.

## Contenu

| Fichier | Rôle |
| --- | --- |
| `finance_collecte.py` | Collecte avec cache ; tools `contexte_finance(date, pays, fournisseurs)` et `fiche_fournisseur(cle, date)` au format JSON commun |
| `finance_signaux.ipynb` | Les cinq familles, seuils, validation sur quatre crises de fournisseurs, bruit, délai Brent → gazole, fiche de chaque fournisseur, exports |
| `presentation_finance.ipynb` | Présentation des résultats en sept étapes, fil rouge Nexperia ; lit les fichiers de `sorties/` |
| `finance_dashboard.py` | Tableau de bord Streamlit des résultats (`streamlit run finance_dashboard.py`) |
| `base_finance.py` | Base SQLite `data/finance.db` construite à partir de `sorties/` (observations, alertes, épisodes, score, fournisseurs, règles) |
| `assistant_finance.py`, `llm/` | Agent finance : questions en langage naturel sur la base, réponses sourcées (voir `LLM_README.md`) |
| `mise_a_jour.py` | Mise à jour quotidienne de la base, planifiable sous Windows et macOS |
| `sorties/` | Résultats exportés par `finance_signaux.ipynb` |

## Exécution

```bash
pip install -r requirements.txt
python finance_collecte.py verifier          # état de chaque source : ✓ ok, ⚠ historique court, – fichier manuel absent, ✗ erreur
jupyter lab                                  # finance_signaux.ipynb, puis presentation_finance.ipynb
python finance_collecte.py contexte --date 2024-12-10 --pays NL --fournisseurs nexperia
jupyter nbconvert --to html --no-input presentation_finance.ipynb   # présentation sans le code

python base_finance.py                       # base SQLite à partir de sorties/
python assistant_finance.py demander "Quels fournisseurs sont en alerte, et pourquoi ?"
python mise_a_jour.py                        # ajoute les jours manquants à la base
```

Dans l'application A.E.G.I.S., `python -m src.jobs import-notebooks` lit `finance/sorties/` (à la racine du dépôt) quand ce dossier existe.

## Limites connues

- Wolfspeed : les anciennes actions ont été annulées à la sortie de faillite (29/09/2025) et Yahoo n'a plus l'historique d'avant. La validation s'appuie sur la baisse publiée dans la presse ; un historique complet placé dans `data/manuel/bourse_wolfspeed.csv` est utilisé en priorité.
- Les prix mensuels (gaz, zinc, nickel, prix de production) sont publiés quelques jours après la fin du mois : l'avance réelle est un peu plus courte que l'avance affichée.
- Les règles UE sont suivies à la main ; seules les règles américaines sont collectées automatiquement.
- Le carbone EU ETS n'a pas d'API gratuite : sans fichier déposé dans `data/manuel/`, le signal reste vide.
- Quatre crises de fournisseurs montrent que la méthode peut fonctionner, pas qu'elle est fiable en toutes circonstances.
