# Audit della Dashboard (cockpit)

Ambito: la home (`/`) e gli spazi (`/d/<nome>`): `web/src/components/cockpit/**`, `web/src/lib/cockpit.tsx`,
`web/src/styles/cockpit.css`, più ciò che i widget usano. Verificato sul vault d'esempio con server e Vite
reali, in Chromium (Playwright) a 1440, 820 e 390 px.

Baseline prima delle modifiche: `pnpm check` pulito, `pnpm test` 980/980, `pnpm build` riuscito ma con
3 avvisi di chunk > 500 kB. Nessun errore in console sulla home.

Dopo le modifiche: `pnpm check` pulito, `pnpm test` 986/986 (6 test nuovi sulla Dashboard),
`pnpm build` senza avvisi, `pnpm e2e` 25 passati e 1 saltato (lo stesso di prima), nessun errore in
console né scroll orizzontale a 1440, 820 e 390 px. Ogni flusso qui sotto è stato riprovato in browser.

Legenda: **[B]** bug logico · **[V]** bug visivo / responsive · **[S]** stato mancante (loading, empty,
error, hover, focus) · **[A]** accessibilità · **[Q]** qualità del codice / build · **[F]** funzione nuova.
Ogni punto ha lo stato finale: ✅ risolto · ⏳ aperto (con motivo).

## Bug logici

1. ✅ **[B]** Il dialog "Rename, icon and description" non si resetta quando si riapre: il draft veniva
   aggiornato solo da `onOpenChange(true)`, che Radix non chiama quando l'apertura è controllata dal
   genitore. Un titolo scritto e annullato ricompariva alla riapertura; una rinomina fatta altrove
   (editor, agente) non si vedeva. (Riprodotto in browser.)
2. ✅ **[B]** "Undo" nel toast di rimozione usa la lista di blocchi catturata al momento della rimozione:
   ogni modifica fatta prima di premere Undo (un altro widget spostato o ridimensionato) veniva annullata.
3. ✅ **[B]** Quick capture: con il bersaglio "Task" il testo veniva svuotato prima dell'esito; se il
   salvataggio falliva il testo andava perso (il widget Tasks invece lo ripristina).
4. ✅ **[B]** Focus timer: premendo Start il tempo rimanente si calcolava con un `now` vecchio
   (fermo da quando il timer era in pausa): per un istante il quadrante mostrava un tempo sbagliato.
5. ✅ **[B]** Le scorciatoie della pagina (`E`, `Esc`) agivano anche con un dialog o un pannello aperto
   sopra la dashboard (gallery, impostazioni widget, sorgente).
6. ✅ **[B]** Vault health mostrava "All clear / The vault is consistent" mentre i problemi erano ancora
   in caricamento o se la richiesta falliva: un'affermazione falsa.
7. ✅ **[B]** Counter e Breakdown mostravano `0` durante il caricamento e in caso di errore.
8. ✅ **[B]** Il bottone "Ask" di Getting stale compariva anche con la chat disattivata sul server: apriva
   un pannello inutilizzabile.
9. ✅ **[B]** Le voci della legenda di Breakdown erano link alla collezione intera, non al gruppo
   indicato: ora aprono la collezione filtrata (`?filter=<campo>&value=<valore>`).
10. ✅ **[B]** Il titolo di un task nel widget Tasks portava genericamente a `/tasks`; ora apre il task
    stesso nel suo dialog di modifica, come nella pagina Tasks.
11. ✅ **[B]** Habits e Goals: due righe con lo stesso nome generavano chiavi React duplicate (warning e
    righe che si scambiavano lo stato).
12. ✅ **[B]** Hero: "0 dates in the next two weeks" e "2 tasks due" quando i task sono in ritardo: frasi
    imprecise. Ora distingue in ritardo / oggi / aperti e dice "Nothing dated in the next two weeks". Se
    i numeri non si possono leggere, la riga viene omessa invece di restare in caricamento.
13. ✅ **[B]** Un widget con `title: ""`, o il cui titolo automatico era vuoto (Counter o Collection senza
    collezione valida), mostrava un'intestazione vuota e una regione senza nome: ora ricade sul nome
    del tipo di widget.

## Stati mancanti

14. ✅ **[S]** Nessun widget aveva uno stato di caricamento: Graph, Pinned note, Resurface, Countdown,
    Activity, Agenda, Getting stale, Collection e Tasks restavano vuoti (o mostravano un riquadro nero)
    finché i dati non arrivavano. Ora tutti hanno uno skeleton coerente.
15. ✅ **[S]** Nessun widget gestiva gli errori di rete: restavano vuoti o in caricamento per sempre. Ora
    mostrano il messaggio e un bottone Retry.
16. ✅ **[S]** Errore di caricamento della dashboard: solo una riga di testo, senza Retry.
17. ✅ **[S/V]** Lo skeleton della pagina aveva sempre 3 colonne, anche a 390 px.
18. ✅ **[S]** Gli stati vuoti non offrivano un'azione: in modifica ora si apre direttamente la
    configurazione del widget ("Choose a collection", "Pick a note"…), fuori dalla modifica i messaggi
    spiegano cosa fare.
19. ✅ **[S]** Eliminare uno spazio usava `window.confirm`, fuori stile e senza stato di attesa né errore:
    ora è un dialog di conferma con stato "Deleting…" ed errore in linea.

## Visivo e responsive

20. ✅ **[V]** Con il saluto in testa, i bottoni Edit / ⋯ galleggiavano in una fascia vuota sopra il
    saluto (≈50 px sprecati, non allineati alla riga della data). Ora stanno sulla riga della data.
21. ✅ **[V]** Un blocco Markdown "titolo + testo" (es. "## Memory" + una riga) veniva reso come prosa:
    il titolo appariva diverso dagli altri separatori di sezione. Ora il titolo diventa il separatore e
    il testo resta sotto.
22. ✅ **[V]** In modifica, il textarea delle sezioni Markdown aveva `padding-right: 11rem` anche su
    telefono, lasciando ~150 px di larghezza utile.
23. ✅ **[V]** Activity: heatmap senza mesi, giorni della settimana né legenda; difficile da leggere.
24. ✅ **[V]** Intestazioni dei widget prive di un collegamento alla pagina completa: alcuni widget
    avevano link sparsi in posizioni diverse (Graph in basso a destra, Tasks un contatore accanto
    all'input). Ora ogni widget che ha una pagina mostra "Open" nello stesso punto dell'intestazione.

## Accessibilità

25. ✅ **[A]** I nodi del mini-grafo erano cliccabili solo con il mouse (nessun focus, nessun nome
    accessibile): ora sono raggiungibili da tastiera e attivabili con Invio.
26. ✅ **[A]** Heatmap Activity: centinaia di `<span title>` senza nome accessibile; ora la griglia ha un
    riepilogo testuale e le celle restano decorative.
27. ✅ **[A]** I bottoni della barra di modifica erano 28 px: troppo piccoli su schermi touch. Ora 40 px
    (azioni) e 36 px (larghezza / altezza) con puntatore touch.
28. ✅ **[A]** I bottoni di modifica non avevano un anello di focus visibile.

## Qualità del codice e build

29. ✅ **[Q]** `useMemo` con dipendenze instabili (`strings(...)`, `record(...)` e liste filtrate
    ricreate a ogni render) in Agenda, Graph, Resurface, Counter e Collection: il memo non serviva a
    nulla e il layout del grafo veniva ricalcolato a ogni render della pagina (ogni salvataggio,
    ogni passaggio in modifica).
30. ✅ **[Q]** `pnpm build` emetteva 3 avvisi di chunk > 500 kB. React, router e query sono ora in un chunk
    vendor; i due moduli caricati solo su richiesta (grafo 3D, editor CodeMirror) restano grandi per
    natura e la soglia è dichiarata per loro.

## Funzioni aggiunte

31. ✅ **[F]** Nuovo widget **Recent changes** (`type: changes`): gli ultimi commit del vault con
    origine, file, età relativa e Undo per quelli annullabili. Documentato in `docs/cockpit.md` e
    nelle istruzioni dell'agente.
32. ✅ **[F]** Barra di modifica: altezza 1–4 regolabile direttamente sul widget, non solo dalle
    impostazioni.
33. ✅ **[F]** Hero: i numeri del giorno sono pillole cliccabili (in ritardo, oggi, aperti, date in
    arrivo, problemi) che portano alla pagina giusta.
34. ✅ **[F]** In modifica, un clic su un widget ne apre le impostazioni (prima servivano il piccolo
    bottone a ingranaggio); la barra di modifica sta a cavallo del bordo superiore e non copre più il
    titolo, e sui widget stretti mostra solo i controlli che ci stanno.
35. ✅ **[F]** Focus timer: il tempo rimanente compare nel titolo della scheda mentre gira.
36. ✅ **[F]** Tasks widget: il conteggio dei task aperti è nell'intestazione; i task in ritardo sono
    annunciati come tali agli screen reader (prima solo il colore lo diceva).

## Rimasto aperto

- ✅ (chiuso in `docs/audit-ui-ux.md`, punto 4) Tutti i dialog dell'app (non solo quelli della Dashboard) mettono il primo focus sul viewport
  scrollabile di `ScrollArea`, che mostra un anello di focus attorno al contenuto. Nei dialog della
  Dashboard il focus iniziale ora va sul controllo giusto (Cancel, il primo filtro della gallery); la
  correzione generale tocca il primitivo condiviso `dialog.tsx` / `scroll-area.tsx` e le altre pagine,
  fuori dall'ambito di questo lavoro.
- ⏳ Il vault d'esempio ha tutte le date fra settembre e ottobre 2026: con la data di oggi Agenda e
  Countdown mostrano correttamente lo stato vuoto. Non è un bug dell'app; non ho cambiato i dati di
  esempio perché i test server li usano come fixture.
- ✅ (chiuso in `docs/audit-ui-ux.md`, punto 3) Le chiavi React dei blocchi derivano da tipo + titolo + occorrenza: rimuovere il primo di due widget
  identici fa ereditare la chiave al secondo (nessun effetto visibile oggi, perché lo stato persistente
  vive nel file o in `localStorage`). Un id stabile richiederebbe di scriverlo nel Markdown.
