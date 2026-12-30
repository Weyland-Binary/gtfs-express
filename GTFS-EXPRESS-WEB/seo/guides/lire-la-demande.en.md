---
title: Reading a territory's travel demand, the method and its measured errors
description: The sources behind the "Demand" page of GTFS Express, what it counts, and the error of its readings, measured on published French networks.
updated: 2026-12-28
slug: reading-travel-demand
---

The reader's "Demand" page lays a French network published as GTFS over the public statistics of the territory it serves. It says who lives, works or studies near a stop, where people go, how long the network takes to get them there, and what the service leaves aside. It asks nothing of the operator or the authority.

This page gives its sources, how it counts and, wherever another source can check it, the error measured before a figure is shown. The measures date from December 2026.

## The checks in one table

| What the page says | Checked against | Confirmed |
|---|---|---|
| [Residents out of reach of a stop](#who-is-within-reach-of-a-stop) | the national address database, on 22 networks | 571 of 573 pockets |
| [A priority district less well served than its territory](#who-is-within-reach-of-a-stop) | the same addresses | 51 times in 52 |
| [The time of a trip between two communes](#the-travel-time-by-the-network) | the same count over every cell, on 40 networks | to half a minute, on average |
| [A trip poorly served or not served](#the-trips-the-service-leaves-aside) | the whole timetables of the trains, coaches and neighbouring networks | 531 of 531 trips |
| [A slow trip](#the-trips-the-service-leaves-aside) | the same timetables | 293 of 295 trips |
| [The expected share of public transport](#the-expected-share-of-public-transport) | the census, on networks the rule had not seen | for 76 to 87% of the trips |
| [How far a student lives from their campus](#students-and-their-campus) | the distance told to 18 household travel surveys | 0.98 times that distance, on average |
| [The trips between two sectors](#every-trip-of-a-weekday) | the census, on 227 pairs | for 84% of the pairs |
| [A line that carries little or much](#the-lines-that-carry-little-or-much) | the counts by line of 15 networks | 74 of 78 lines |
| [What a line alone offers](#what-each-line-alone-offers) | the timetable read again without it, for 742 lines | to a tenth of a person |
| [The same count, read from a sample of homes](#what-each-line-alone-offers) | every home, on 310 networks | to within 0.2% at the median network |

## The sources

Everything comes from public data read on our own servers, each with its year shown beside the figures:

- residents: the [200 m grid](https://www.insee.fr/fr/statistiques/8735243) of INSEE, the French statistics office;
- trips to work and to school: the [census](https://www.insee.fr/fr/statistiques/9004842), from one commune to another;
- jobs: the national [register of establishments](https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret), placed at the address and brought to the census's count;
- places (health, shops, public services, stations): INSEE's [permanent database of facilities](https://www.insee.fr/fr/statistiques/8217525);
- secondary schools with their pupils: the [directory](https://data.education.gouv.fr/explore/dataset/fr-en-annuaire-education/) and the enrolments of the Ministry of Education;
- students: the [census by neighbourhood](https://www.insee.fr/fr/statistiques/9054820) for where they live, and [Parcoursup](https://data.education.gouv.fr/explore/dataset/fr-esr-parcoursup/), the national admission platform, for the campuses and their first-years;
- priority districts: the State's [outlines of 2024](https://www.data.gouv.fr/datasets/5a561801c751df42d7fca9b6) and the residents INSEE counts in them;
- every trip of a weekday: the household travel surveys that [Cerema](https://www.data.gouv.fr/organizations/cerema) publishes as open data, where one of them covers the territory;
- school days: the Ministry of Education's [school calendar](https://data.education.gouv.fr/explore/dataset/fr-en-calendrier-scolaire/), zone by zone, the overseas départements included;
- the territory's other networks (trains, coaches, neighbouring networks): the timetables published at the [national access point](https://transport.data.gouv.fr/datasets?type=public-transit).

The network is read on one precise day, the one with the most runs during school weeks. Another day can be chosen at the top of the page: the journeys counted remain those of an ordinary school day, and the page says so.

## Who is within reach of a stop

A resident, a job or a place is within reach of a stop when it stands 400 m away at most, as the crow flies. The distance can be set from 200 m to one kilometre, for every stop, for frequent stops only, for those served late in the evening or on a Sunday.

A stop is frequent when, from 7:00 to 19:00, the next departure is less than 15 minutes away more than 95% of the time, and never more than 30 minutes away. Only the departures one can take count: a bus that ends its run there is none.

**The error.** A 200 m cell is read at its centre. On 22 networks we compared it with the national address database. Of the 573 pockets of residents said to be out of reach, 2 have most of their addresses within 400 m of a stop. In 308 priority districts, the share of residents within reach of a stop is 0.1 points away from the addresses' share on average, and 1.6 points for frequent stops only. A district said to be less well served than its territory is so by 20 points at least; the addresses bore it out 51 times in 52.

## The travel time by the network

For each trip, the page reads twenty-five departures between 7:00 and 9:00, one every five minutes, with all their connections, door to door, walking and waiting included. It keeps the time in the middle: half of the departures do better, half do worse. That count is exact for the published timetable: it was compared, stop by stop, with a second search written separately.

Whoever lives within 800 m of their work or their school, as the crow flies, can walk there. The page counts them apart: it never says that the network serves them, and its times are those of the others.

**The error.** Between two communes, the time shown is a mean, read on 128 groups of homes and 128 groups of jobs a commune at most. On forty networks it stands half a minute at most, on average, from the mean over every cell.

What remains an assumption is written beside the times: walking at 4.5 km/h with 30% of detour, two minutes to change vehicle. Delays and missed connections are not in it.

## The trips the service leaves aside

A trip is said to be poorly served, or not served, when no network gets people there half of the time, and slow when it takes longer than three trips in four of the same distance on the published networks.

The totals count every trip, even those of a few people. The list names those of at least 50 workers and 2 km, except where the census shows that people already use public transport (at least 10 workers and 5%): a service nobody publishes most likely takes them.

**The error.** A timetable the page does not read may answer. On the same 22 networks we read again the whole timetables of every published train, coach and neighbouring network. Of the 531 trips said to be poorly served or not served, none had an answer elsewhere; of the 295 said to be slow, 2. When another network answers, the page says so and names the line.

The census bears both thresholds out. Between two communes 5 to 20 km apart, 1.7% of workers use public transport when there is no departure in the morning, 1.7% with one or two departures, 13.9% when the trip can be made at least half of the time. And the trips said to be slow that no other network shortens carry a third fewer riders than their distance and their workers without a car let expect.

## The expected share of public transport

Beside the share the census observed, the page sets the one the service lets expect, from the time by the network, the distance and the workers without a car. It only says whether a trip has fewer riders than expected, as many or more.

**The error.** The rule is fitted on one half of 379 networks and judged on the other. The observed share falls within the range announced for 76 to 87% of the trips, depending on their size.

## Pupils before the bell

The census's collège and lycée pupils, aged 11 to 17, are taken to the schools of the commune where they study. Among those who live too far to walk there, the page says how many have a journey that arrives before the bell.

**What we cannot measure.** No public source gives the hour of a school's bell. The page reads it on the timetable when coaches arrive together near a school, and keeps 8:00 otherwise. The hour it keeps is written with each school.

## Students and their campus

Students aged 18 and over are read where the census counts them, in their neighbourhood, and taken to the campuses of the commune where they study, or of the commune beside it when the town declares more of them than its campuses take. Among those who live too far to walk there, the page says how many have a journey of 45 minutes or less in the morning, and how many still have one home between 20:30 and 22:30.

**The error.** The 200 m grid attaches many students to their parents' household; the census counts them where they live. The distance from home to campus that follows is 0.98 times the one students told 18 household travel surveys. From one survey to another, that ratio goes from 0.75 to 1.28. The page counts as the crow flies and a survey in kilometres travelled: what separates the two is read on the home-to-work trips of the same survey.

**What we cannot measure.** The census says in which commune people study, never on which campus. The page shares a commune's students among its campuses by the first-years they admit: a site for master's degrees or research weighs less than it does in reality. Many students write the town when their campus stands in the commune beside it: the census counts ten students for one admitted in Grenoble, one for two in Gières. When a town counts more students than its campuses hold at the measure of its pole, the page reads the surplus on the campuses of the communes beside it, within 8 km, that count fewer, and says so in its sources. Over the 1,423 communes with a campus, the number of students per admitted then varies almost half as much from one pole to another. A student whose home the census places more than 100 km from where they study does not make that journey every day: the page counts them apart.

## Every trip of a weekday

Going to work or to school is only a part of what people do. Where a household travel survey covers the territory (46 networks), the page also reads shopping, care, leisure and visits: how people travel between the survey's sectors, and what the network links of it in the morning, at midday, in the evening and late.

**The error.** A survey asks a sample. So each number is given between two bounds, made to hold eight times in ten, and a pair of sectors too little surveyed is not shown by itself. The census, which counts the same trips between home and work, falls between those bounds for 84% of 227 pairs. For the share of public transport it does for 65% of 71 pairs, and 80% once each survey is brought to its own level: the two sources do not ask the same question.

What the page says is linked shows in what people do. Over 1,723 pairs, the urban network carries 2.5% of the trips made otherwise than on foot where it links almost nothing, and 19.6% where it links almost everything.

## The lines that carry little or much

The page puts the census's workers, pupils and students on the journey the timetable gives them, then compares each line with the median line of its network. It never gives a number of riders: it says that a line's runs carry little, or much.

**The error.** Fifteen networks publish their counts by line, from Lille and Marseille to Laon and Quimperlé. Of the 371 lines compared, 78 are said to carry little or much. The counts put 74 of them on the same side of the median, 4 on the other.

## What each line alone offers

Each line is taken out of the timetable in turn, and the morning read again without it: who has no journey left, who needs ten minutes more, who another network still takes.

**The error.** We really took 742 lines of 393 networks out of their feed, one at a time, and read every journey of the morning again by a second count. Both give the same people, to a tenth of a person.

A large network is read from a sample of homes, one for each group of neighbours served the same way. We read 310 networks again from every home. Line by line, the gaps add up to 0.2% of the people left without a journey at the median network, 2.5% at most on nine networks in ten, and 9.9% at worst.

We also tried to draw a forecast from it, on 164 lines that 42 networks withdrew. A line's number of runs announces its withdrawal better than our reading does. So the page presents a fact of the timetable, never a list of lines to withdraw.

## Comparing with other networks

270 published networks are read by the same rules. Yours is set among the ten to twenty nearest to it in population and in density. The kilometres set beside the residents are those the network runs between two stops of the territory: a file published for a part only of what it serves, a line that leaves the territory or a misplaced stop do not swell them.

**The error.** For towns of 10,000 to 20,000 residents, these neighbours are no more like the network than the whole set. Above 100,000 residents they are almost twice as close. The networks' order by kilometres follows the one the authorities declared to the national survey (rank correlation 0.92); their order by residents within reach of a frequent stop follows that of trips per resident (0.81).

## What the page does not say

- The number of riders. No public data gives it for every town, and the page does not estimate it.
- Shopping, care and leisure where no open household survey covers the territory.
- The trips of the people those surveys do not ask: student residences, boarding schools, hostels, nursing homes.
- Timetables that nobody publishes, mostly those of school coaches. A trip said to have no answer is a trip no published network makes.
- The decision. A finding is to be checked on the ground before a line is changed.

## Check it yourself

The "Demand" page is open to everyone in the reader, without an account, for the French networks whose territory is covered. Open yours and compare its figures with the ones you know: each figure carries its source and each reading its assumptions. With the licence, the same reading is exported as a report to hand over, a workbook and map layers.

- [Modify a GTFS feed](/en/guides/modify-a-gtfs-feed)
- [Choose a tool to modify a GTFS feed](/en/guides/choosing-a-tool-to-modify-a-gtfs-feed)
