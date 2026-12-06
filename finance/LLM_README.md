# Agent finance : interroger la base en langage naturel

## Principe

```
notebook (sorties/*.csv)  ->  base SQLite (base_finance.py)  ->  outils  ->  LLM  ->  réponse + sources
```

Le LLM ne lit jamais les données directement et n'a pas accès à Internet. Il choisit un **outil**, le code Python
l'exécute sur la base interne **en lecture seule**, puis le LLM rédige la réponse à partir du résultat. Chaque réponse
indique les requêtes utilisées (`source_id`) : on peut toujours vérifier d'où vient un chiffre.

| Outil | Ce qu'il renvoie |
| --- | --- |
| `situation_marches` | l'état de tous les signaux à une date (dernière valeur connue, jamais après), et le score du jour |
| `lister_alertes` | les épisodes d'alerte d'un signal ou d'une famille, avec la valeur la plus extrême |
| `fiche_fournisseur` | maisons mères, sanctions, procédures collectives, bourse sur 20 et 5 séances, règles qui le citent (lui ou sa maison mère), résultats sur les crises |
| `lister_regles` | règles US (Entity List, droits de douane) et UE, avec le délai entre publication et entrée en vigueur |
| `executer_sql` | toute autre question chiffrée (une requête SELECT) |
| `decrire_base` | tables, colonnes, signaux et fournisseurs |

## Fichiers

| Fichier | Rôle | Quand le modifier |
|---|---|---|
| `base_finance.py` | construit `data/finance.db` à partir du dossier `sorties/` ; décrit les tables (`SCHEMA`) | nouvelle colonne ou table |
| `llm/config.py` | choix du fournisseur et du modèle | nouveau fournisseur |
| `llm/fournisseurs.py` | dialogue avec les API (format OpenAI et format Anthropic) | rarement |
| `llm/outils.py` | les outils appelables par le LLM | nouvel outil |
| `llm/prompts/agent_finance.md` | la consigne de l'agent | ajuster le comportement |
| `llm/agent.py` | la boucle question -> outils -> réponse ; `creer_agent_finance()` | nouvel outil à autoriser |
| `assistant_finance.py` | ligne de commande | - |
| `mise_a_jour.py` | mise à jour quotidienne de la base, et planification | - |
| `.env` | fournisseur, modèle, clés (copie de `env_exemple.txt`, **jamais sur GitHub**) | - |

## Mise en route

```bash
# toutes les commandes se lancent depuis le dossier finance
python base_finance.py                       # 1. base SQLite (à relancer après chaque exécution du notebook)
cp env_exemple.txt .env                      # 2. configuration (Windows : copy env_exemple.txt .env), puis compléter .env
python assistant_finance.py tester           # 3. vérification de la base et du LLM
python assistant_finance.py demander "Quels fournisseurs sont en alerte aujourd'hui, et pourquoi ?"
python assistant_finance.py demander "Que disaient les marchés le 15 octobre 2025 sur Wingtech ?"
python assistant_finance.py discuter         # conversation
```

Options : `--journal` (affiche les outils appelés), `--json` (format commun des agents),
`--fournisseur mistral` / `--modele ...` (changer de LLM sans toucher au .env).

Exemples de questions : « Le gaz est-il en alerte ? Depuis quand ? », « Combien d'alertes par an donne la bourse de
Valeo ? », « Quelles règles américaines ont été publiées depuis janvier ? », « La méthode aurait-elle vu venir la crise
Nexperia ? ».

## Mise à jour quotidienne

```bash
python mise_a_jour.py                        # mise à jour immédiate
python mise_a_jour.py --planifier 18:30      # automatique chaque jour à 18 h 30 (Windows : tâche planifiée ; macOS : launchd)
python mise_a_jour.py --deplanifier          # arrêter l'automatisation
```

Chaque mise à jour recharge tous les signaux (avec le cache de `finance_collecte.py`), recalcule indicateurs, seuils,
alertes, épisodes et score avec les fonctions du notebook, puis met à jour les fiches fournisseurs, les règles du
Federal Register et le gazole par pays. Une source qui ne répond pas garde ses valeurs précédentes. Les résultats de
validation sur les crises restent ceux du notebook. Suivi dans `data/mise_a_jour.log`.

Si l'ordinateur est éteint ou en veille à l'heure prévue, la mise à jour se fait à son réveil.

## Choisir le LLM

| Fournisseur | Coût | Avantages | Inconvénients |
|---|---|---|---|
| `ollama` (défaut, `qwen3:8b`) | gratuit | local : aucune donnée ne sort de l'ordinateur | lent sur processeur ; 5 Go à télécharger |
| `mistral` | payant à l'usage (offre gratuite limitée) | entreprise européenne, rapide | clé API |
| `anthropic` (Claude) | payant à l'usage | très bon en SQL et en raisonnement | clé API |

Ollama : installer depuis ollama.com, puis `ollama pull qwen3:8b` (ou `qwen3:4b`, plus léger). Le modèle doit savoir
appeler des outils (« tools ») : c'est le cas de Qwen3, Llama 3.1+, Mistral.

## Sécurité

- connexion à la base en lecture seule, une seule requête SELECT à la fois, arrêt après 5 s ;
- 100 lignes au plus renvoyées au LLM ;
- les clés sont lues dans `.env` et jamais affichées ; `.env` et `data/finance.db` sont exclus de GitHub (`.gitignore`).
