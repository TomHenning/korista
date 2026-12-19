# Personvernerklæring for [korets navn]

> Mal: bytt ut alt i [hakeparenteser] og tilpass teksten til koret ditt før den publiseres.

Sist oppdatert: [dato]

Denne personvernerklæringen gjelder for behandlingen av personopplysninger i korappen
[korets navn] (en installbar webapp, PWA). Appen brukes av medlemmene i koret til planlegging,
kommunikasjon og øving.

## 1. Behandlingsansvarlig

[korets navn] er behandlingsansvarlig for behandlingen av personopplysninger i appen.

Kontakt: [kontaktperson og e-postadresse]

## 2. Hva vi lagrer

Vi lagrer følgende opplysninger om medlemmene:

- navn og e-postadresse (hentet fra innloggingen)
- telefonnummer (valgfritt, kan legges inn i profilen)
- stemme (for eksempel S, A, T eller B), rolle i koret (medlem, redaktør eller administrator) og status som medlem
- fremmøte og kommentarer til øvelser og konserter
- meldinger du skriver i gruppene, og hvilke meldinger du har lest
- personlige og delte notater på noter (PDF)
- avstemningsstemmer i avstemninger
- push-abonnement (nettleserens varselsnøkkel og endepunkt – ikke innholdet i varslene)
- filer som lastes opp av redaktører: noter (PDF) og lydfiler/øvefiler
- innloggingsinformasjon fra Google, Microsoft eller e-postlenke. Vi lagrer aldri passord.

## 3. Formål

Opplysningene brukes til å:

- administrere medlemskapet i koret
- planlegge øvelser, konserter og andre arrangementer, og holde oversikt over fremmøte
- kommunisere med medlemmene i grupper (meldinger, avstemninger)
- gi tilgang til repertoar, noter, øvefiler og sangtekster
- sende varsler om nye meldinger og kommende øvelser

## 3a. Hvem ser hva

- Alle aktive medlemmer ser navn, stemme, e-postadresse og telefonnummer (hvis du har lagt det inn)
  til de andre medlemmene, slik at korets medlemmer kan nå hverandre.
- Meldinger og delte notater ser medlemmene i gruppen de er skrevet i eller delt med. Personlige
  notater ser bare du.
- Fremmøte og kommentarer ser du selv og korets redaktører og administratorer. De andre
  medlemmene ser bare hvor mange som kommer per stemme, aldri hvem. En stemme med færre enn tre
  medlemmer telles sammen med andre, men i en liten stemme kan tallene likevel gi et hint.
- I avstemninger kan medlemmene i gruppen se hvem som har stemt på hva.
- Øvefiler for én stemme ser bare medlemmene med den stemmen og redaktørene.

## 4. Rettslig grunnlag

Behandlingen er basert på:

- **medlemsavtalen** (personvernforordningen artikkel 6 nr. 1 bokstav b) – for å administrere
  medlemskapet og gi deg tilgang til korets felles tjenester
- **berettiget interesse** (artikkel 6 nr. 1 bokstav f) – for kommunikasjon og samarbeid i koret
- **samtykke** (artikkel 6 nr. 1 bokstav a) – for push-varsler. Samtykket kan trekkes tilbake
  når som helst ved å slå av varsler i profilsiden.

## 5. Databehandlere

Vi bruker følgende databehandlere, som behandler opplysninger på våre vegne:

- **Supabase** – database, innlogging og sanntidsoppdateringer. Data lagres i en EU-region
  (eu-north-1 Stockholm eller eu-central-1 Frankfurt). En funksjon hos Supabase (Edge Functions)
  krypterer og sender push-varslene; den lagrer ikke innholdet.
- **Cloudflare** – nettside (Pages), fil- og varslingstjeneste (Workers) og fillagring (R2),
  i EU-region der det er mulig.
- **push-tjenestene i nettleseren** (for eksempel Google, Apple, Microsoft eller Mozilla) – leverer
  push-varsler til enheten din.

Koret skal ha godtatt databehandleravtalene (DPA) til disse leverandørene før appen tas i bruk.

## 6. Lagringstid

Opplysningene lagres så lenge du er medlem av koret. Inaktive medlemmer (for eksempel på permisjon
eller som har sluttet) kan logge inn, men ser bare sin egen profil. Ved utmelding eller sletting
fjernes opplysningene dine. Kopier i sikkerhetskopiene forsvinner når kopiene slettes, senest etter 30 dager. Sikkerhetskopier (en JSON-kopi av alle tabellene i databasen) lagres i
R2-bøtten under `backups/` og slettes automatisk etter 30 dager.

## 7. Dine rettigheter

Du har rett til:

- **innsyn** – du kan eksportere egne data fra profilsiden i appen
- **retting** – du kan rette navn, telefonnummer og språk i profilsiden
- **sletting** – du kan slette kontoen din selv i profilsiden
- **begrensning** av behandlingen
- **innsigelse** mot behandling basert på berettiget interesse
- **dataportabilitet** der det er teknisk mulig
- å **klage til Datatilsynet** på [datatilsynet.no](https://www.datatilsynet.no) hvis du mener
  behandlingen er i strid med personvernreglene

For å bruke rettighetene dine, kontakt oss på [kontaktperson og e-postadresse].

## 8. Sikkerhet

- All trafikk går kryptert over HTTPS.
- Databasen har tilgangskontroll på radnivå (Row Level Security), slik at du bare ser data du har
  tilgang til.
- Filer (noter og lydfiler) er bare tilgjengelige via signerte, tidsbegrensede lenker fra
  fil-tjenesten vår.
- Appen er beskyttet med sikkerhetshoder (CSP og andre) definert i `public/_headers`.

## 9. Endringer i denne erklæringen

Vi kan oppdatere denne personvernerklæringen ved behov. Vesentlige endringer gir vi beskjed om i appen
eller på e-post. Den nyeste versjonen ligger alltid på denne siden.
