---
title: Lire la demande d'un territoire, la méthode et ses erreurs mesurées
description: Les sources de la page « Demande » de GTFS Express, ce qu'elle compte, et l'erreur de ses lectures, mesurée sur les réseaux publiés.
updated: 2026-12-28
slug: lire-la-demande-d-un-territoire
---

La page « Demande » du lecteur pose un réseau publié en GTFS sur les statistiques publiques du territoire qu'il dessert. Elle dit qui habite, travaille ou étudie près d'un arrêt, où vont les gens, en combien de temps le réseau les y emmène, et ce que l'offre laisse de côté. Elle ne demande rien à l'exploitant ni à la collectivité.

Cette page donne ses sources, sa manière de compter et, partout où une autre source permet de la vérifier, l'erreur mesurée avant d'afficher un chiffre. Les mesures datent de décembre 2026.

## Les vérifications en un tableau

| Ce que dit la page | Comparé à | Confirmé |
|---|---|---|
| [Des habitants hors de portée d'un arrêt](#qui-est-a-portee-d-un-arret) | la base nationale des adresses, sur 22 réseaux | 571 poches sur 573 |
| [Un quartier prioritaire moins bien desservi que son territoire](#qui-est-a-portee-d-un-arret) | les mêmes adresses | 51 fois sur 52 |
| [Le temps d'un trajet entre deux communes](#le-temps-de-trajet-par-le-reseau) | le même calcul sur tous les carreaux, sur 40 réseaux | à une demi-minute près, en moyenne |
| [Un trajet peu ou pas desservi](#les-trajets-que-l-offre-laisse-de-cote) | les horaires complets des trains, des cars et des réseaux voisins | 531 trajets sur 531 |
| [Un trajet lent](#les-trajets-que-l-offre-laisse-de-cote) | les mêmes horaires | 293 trajets sur 295 |
| [La part des transports en commun attendue](#la-part-des-transports-en-commun-attendue) | le recensement, sur des réseaux que la règle n'avait pas vus | pour 76 à 87 % des trajets |
| [La distance d'un étudiant à son campus](#les-etudiants-et-leur-campus) | la distance déclarée dans 18 enquêtes ménages | 0,98 fois cette distance, en moyenne |
| [Les déplacements entre deux secteurs](#tous-les-deplacements-d-un-jour-de-semaine) | le recensement, sur 227 liaisons | pour 84 % des liaisons |
| [Une ligne peu ou très chargée](#les-lignes-peu-ou-tres-chargees) | les comptages par ligne de 15 réseaux | 74 lignes sur 78 |
| [Ce qu'une ligne apporte seule](#ce-que-chaque-ligne-apporte-seule) | l'horaire relu sans elle, pour 742 lignes | au dixième de personne près |
| [Le même compte, lu sur un échantillon de domiciles](#ce-que-chaque-ligne-apporte-seule) | tous les domiciles, sur 310 réseaux | à 0,2 % près au réseau médian |

## Les sources

Tout vient de données publiques, lues sur nos serveurs, avec leur année affichée à côté des chiffres :

- les habitants : les [carreaux de 200 m](https://www.insee.fr/fr/statistiques/8735243) de l'INSEE ;
- les trajets vers le travail et vers les études : le [recensement](https://www.insee.fr/fr/statistiques/9004842), de commune à commune ;
- les emplois : le [répertoire des établissements](https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret), placé à l'adresse et ramené au compte du recensement ;
- les lieux (santé, commerces, services publics, gares) : la [base permanente des équipements](https://www.insee.fr/fr/statistiques/8217525) de l'INSEE ;
- les collèges et les lycées, avec leurs élèves : l'[annuaire](https://data.education.gouv.fr/explore/dataset/fr-en-annuaire-education/) et les effectifs du ministère de l'Éducation nationale ;
- les étudiants : le [recensement par quartier](https://www.insee.fr/fr/statistiques/9054820) pour leur domicile, et [Parcoursup](https://data.education.gouv.fr/explore/dataset/fr-esr-parcoursup/) pour les campus et leurs admis en première année ;
- les quartiers prioritaires : les [contours de 2024](https://www.data.gouv.fr/datasets/5a561801c751df42d7fca9b6) et les habitants que l'INSEE y compte ;
- tous les déplacements d'un jour de semaine : les enquêtes ménages que le [Cerema](https://www.data.gouv.fr/organizations/cerema) publie en données ouvertes, là où l'une d'elles couvre le territoire ;
- les jours d'école : le [calendrier scolaire](https://data.education.gouv.fr/explore/dataset/fr-en-calendrier-scolaire/) du ministère de l'Éducation nationale, zone par zone, outre-mer compris ;
- les autres réseaux du territoire (trains, cars, réseaux voisins) : les horaires publiés au [point d'accès national](https://transport.data.gouv.fr/datasets?type=public-transit).

Le réseau est lu sur un jour précis, celui où il fait rouler le plus de courses pendant les semaines d'école. Un autre jour se choisit en haut de la page : les trajets comptés restent ceux d'un jour d'école ordinaire, et la page le dit.

## Qui est à portée d'un arrêt

Un habitant, un emploi ou un lieu est à portée d'un arrêt quand il se trouve à 400 m au plus, à vol d'oiseau. La distance se règle de 200 m à un kilomètre, pour tous les arrêts, pour les seuls arrêts fréquents, pour ceux du soir ou ceux du dimanche.

Un arrêt est fréquent quand, de 7 h à 19 h, le prochain passage est à moins de 15 minutes plus de 95 % du temps, et jamais à plus de 30 minutes. Seuls comptent les passages que l'on peut prendre : l'arrivée d'un bus à son terminus n'en est pas un.

**L'erreur.** Un carreau de 200 m est lu en son centre. Sur 22 réseaux, nous l'avons comparé avec la base nationale des adresses. Des 573 poches d'habitants dites hors de portée, 2 ont la plupart de leurs adresses à moins de 400 m d'un arrêt. Dans 308 quartiers prioritaires, la part des habitants à portée d'un arrêt s'écarte de celle des adresses de 0,1 point en moyenne, et de 1,6 point pour les seuls arrêts fréquents. Un quartier dit moins bien desservi que son territoire l'est de 20 points au moins ; les adresses l'ont confirmé 51 fois sur 52.

## Le temps de trajet par le réseau

Pour chaque trajet, la page lit vingt-cinq départs entre 7 h et 9 h, un toutes les cinq minutes, avec toutes leurs correspondances, de porte à porte, marche et attente comprises. Elle garde le temps du milieu : la moitié des départs font mieux, l'autre moitié moins bien. Ce calcul est exact pour l'horaire publié : il a été comparé, arrêt par arrêt, à une seconde recherche écrite séparément.

Qui habite à moins de 800 m de son travail ou de son établissement, à vol d'oiseau, peut y aller à pied. La page le compte à part : elle ne dit jamais que le réseau le dessert, et ses temps sont ceux des autres.

**L'erreur.** Entre deux communes, le temps affiché est une moyenne, lue sur 128 groupes de logements et 128 groupes d'emplois par commune au plus. Sur quarante réseaux, elle s'écarte en moyenne d'une demi-minute au plus de celle de tous les carreaux.

Ce qui reste une hypothèse est écrit à côté des temps : une marche à 4,5 km/h avec 30 % de détour, deux minutes pour changer de véhicule. Les retards et les correspondances manquées n'y sont pas.

## Les trajets que l'offre laisse de côté

Un trajet est dit peu ou pas desservi quand aucun réseau n'y emmène les gens une fois sur deux, et lent quand il prend plus de temps que trois trajets sur quatre de la même distance dans les réseaux publiés.

Les totaux comptent tous les trajets, même ceux de quelques personnes. La liste nomme ceux d'au moins 50 actifs et 2 km, sauf là où le recensement montre que des gens prennent déjà les transports en commun (10 actifs et 5 % au moins) : un service que personne ne publie les emmène sans doute.

**L'erreur.** Un horaire que la page ne lit pas peut répondre. Sur les mêmes 22 réseaux, nous avons relu les horaires complets de tous les trains, cars et réseaux voisins publiés. Des 531 trajets dits peu ou pas desservis, aucun n'avait de réponse ailleurs ; des 295 dits lents, 2. Quand un autre réseau répond, la page le dit et nomme la ligne.

Le recensement confirme les deux seuils. Entre deux communes distantes de 5 à 20 km, 1,7 % des actifs prennent les transports en commun quand il n'y a aucun départ le matin, 1,7 % avec un ou deux départs, 13,9 % quand le trajet se fait au moins une fois sur deux. Et les trajets dits lents qu'aucun autre réseau ne raccourcit ont un tiers de voyageurs de moins que ne le laissent attendre leur distance et leurs actifs sans voiture.

## La part des transports en commun attendue

La page place à côté de la part observée au recensement celle que l'offre laisse attendre, d'après le temps par le réseau, la distance et les actifs sans voiture. Elle dit seulement si un trajet a moins de voyageurs que prévu, autant ou plus.

**L'erreur.** La règle est calée sur une moitié de 379 réseaux et jugée sur l'autre. La part observée tombe dans la fourchette annoncée pour 76 à 87 % des trajets, selon leur taille.

## Les élèves avant la sonnerie

Les collégiens et les lycéens du recensement sont menés jusqu'aux établissements de la commune où ils étudient. Parmi ceux qui habitent trop loin pour y aller à pied, la page dit combien ont un trajet qui arrive avant la sonnerie.

**Ce que nous ne pouvons pas mesurer.** Aucune source publique ne donne l'heure des sonneries. La page la lit sur l'horaire quand des cars arrivent ensemble près d'un établissement, et garde 8 h sinon. L'heure retenue est écrite avec chaque établissement.

## Les étudiants et leur campus

Les étudiants de 18 ans et plus sont lus là où le recensement les compte, dans leur quartier, et menés jusqu'aux campus de la commune où ils étudient, ou de la commune voisine quand la ville en déclare plus que ses campus n'en accueillent. Parmi ceux qui habitent trop loin pour y aller à pied, la page dit combien ont un trajet de 45 minutes ou moins le matin, et combien en ont encore un pour rentrer entre 20 h 30 et 22 h 30.

**L'erreur.** Les carreaux de 200 m rattachent beaucoup d'étudiants au foyer de leurs parents ; le recensement les compte là où ils vivent. La distance entre le domicile et le campus qui en résulte est 0,98 fois celle que les étudiants ont déclarée dans 18 enquêtes ménages. D'une enquête à l'autre, ce rapport va de 0,75 à 1,28. La page compte à vol d'oiseau et l'enquête en kilomètres parcourus : l'écart entre les deux est lu sur les trajets domicile-travail de la même enquête.

**Ce que nous ne pouvons pas mesurer.** Le recensement dit dans quelle commune on étudie, jamais sur quel campus. La page partage les étudiants d'une commune entre ses campus selon leurs admis en première année : un site de master ou de recherche y pèse moins que dans la réalité. Beaucoup d'étudiants déclarent la ville alors que leur campus est dans la commune voisine : le recensement compte dix étudiants pour un admis à Grenoble, un pour deux à Gières. Quand une ville compte plus d'étudiants que ses campus n'en accueillent à la mesure de son pôle, la page lit le surplus sur les campus des communes voisines, à moins de 8 km, qui en comptent moins, et le dit dans ses sources. Sur les 1 423 communes qui ont un campus, le nombre d'étudiants par admis varie alors presque deux fois moins d'un pôle à l'autre. Un étudiant dont le recensement place la résidence à plus de 100 km de son lieu d'études ne fait pas ce trajet chaque jour : la page le compte à part.

## Tous les déplacements d'un jour de semaine

Aller au travail ou en cours ne fait qu'une partie des déplacements. Là où une enquête ménages couvre le territoire (46 réseaux), la page lit aussi les achats, les soins, les loisirs et les visites : comment les gens se déplacent entre les secteurs de l'enquête, et ce que le réseau en relie le matin, à midi, le soir et en soirée.

**L'erreur.** Une enquête interroge un échantillon. Chaque nombre est donc donné entre deux bornes, faites pour tenir huit fois sur dix, et une liaison trop peu enquêtée n'est pas montrée seule. Le recensement, qui compte les mêmes trajets entre le domicile et le travail, tombe entre ces bornes pour 84 % de 227 liaisons. Pour la part des transports en commun, c'est 65 % de 71 liaisons, et 80 % une fois chaque enquête ramenée à son propre niveau : les deux sources ne posent pas la même question.

Ce que la page dit relié se retrouve dans ce que font les gens. Sur 1 723 liaisons, le réseau urbain porte 2,5 % des déplacements faits autrement qu'à pied là où il ne relie presque rien, et 19,6 % là où il relie presque tout.

## Les lignes peu ou très chargées

La page place les actifs, les élèves et les étudiants du recensement sur le trajet que l'horaire leur donne, puis compare chaque ligne à la ligne médiane de son réseau. Elle ne donne jamais un nombre de voyageurs : elle dit d'une ligne que ses courses portent peu, ou beaucoup.

**L'erreur.** Quinze réseaux publient leurs comptages par ligne, de Lille et Marseille à Laon et Quimperlé. Sur les 371 lignes comparées, 78 sont dites peu ou très chargées. Les comptages en placent 74 du même côté de la médiane, 4 de l'autre.

## Ce que chaque ligne apporte seule

Chaque ligne est retirée de l'horaire à son tour, et la matinée relue sans elle : qui n'a plus aucun trajet, qui met dix minutes de plus, qui un autre réseau emmène quand même.

**L'erreur.** Nous avons vraiment retiré 742 lignes de 393 réseaux, une à la fois, et relu chaque trajet du matin par un second calcul. Les deux comptes donnent les mêmes personnes, au dixième près.

Un grand réseau est lu sur un échantillon de domiciles, un pour chaque groupe de voisins desservis de la même façon. Nous avons relu 310 réseaux sur tous leurs domiciles. Ligne par ligne, les écarts font ensemble 0,2 % des personnes laissées sans trajet au réseau médian, 2,5 % au plus dans neuf réseaux sur dix, 9,9 % au pire.

Nous avons aussi essayé d'en tirer une prévision, sur 164 lignes que 42 réseaux ont supprimées. Le nombre de courses d'une ligne annonce mieux sa suppression que notre lecture. La page présente donc un fait de l'horaire, jamais une liste de lignes à supprimer.

## Se comparer à d'autres réseaux

270 réseaux publiés sont lus avec les mêmes règles. Le vôtre est placé parmi les dix à vingt plus proches de lui par la population et par la densité. Les kilomètres mis en regard des habitants sont ceux que le réseau parcourt entre deux arrêts du territoire : un fichier publié pour une partie seulement de ce qu'il dessert, une ligne qui sort du territoire ou un arrêt mal placé ne les gonflent pas.

**L'erreur.** Pour les villes de 10 000 à 20 000 habitants, ces voisins ne ressemblent pas plus au réseau que l'ensemble. Au-dessus de 100 000 habitants, ils sont presque deux fois plus proches. L'ordre des réseaux par kilomètres suit celui que les autorités ont déclaré à l'enquête nationale (corrélation de rang de 0,92) ; celui des habitants à portée d'un arrêt fréquent suit celui des voyages par habitant (0,81).

## Ce que la page ne dit pas

- Le nombre de voyageurs. Aucune donnée publique ne le donne pour toutes les villes, et la page ne l'estime pas.
- Les achats, les soins et les loisirs là où aucune enquête ménages ouverte ne couvre le territoire.
- Les déplacements des personnes que ces enquêtes n'interrogent pas : résidences universitaires, internats, foyers, maisons de retraite médicalisées.
- Les horaires que personne ne publie, surtout ceux des cars scolaires. Un trajet dit sans réponse est un trajet qu'aucun réseau publié ne fait.
- La décision. Un constat est à vérifier sur le terrain avant de changer une ligne.

## Vérifier vous-même

La page « Demande » est ouverte à tous dans le lecteur, sans compte, pour les réseaux français dont le territoire est couvert. Ouvrez le vôtre et comparez ses chiffres à ceux que vous connaissez : chaque chiffre porte sa source et chaque lecture ses hypothèses. Avec la licence, la même lecture s'exporte en un rapport à remettre, un classeur et des couches cartographiques.

- [Modifier un GTFS](/guides/modifier-un-gtfs)
- [Choisir un outil pour modifier un GTFS](/guides/choisir-un-outil-pour-modifier-un-gtfs)
