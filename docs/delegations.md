# Delegations register (`Incarichi`)

The **Incarichi** view (`/delegations`) is a single, read-only view across all teams and cross-cutting assignments found in the vault's delegation register.

## Discovery and configuration

By default, Brain App discovers any Markdown file in the vault whose slug is `delegations` (for example `work/polinetwork/delegations.md`). You can also declare one or more explicit register paths in `.brain/schema.json`:

```json
{
  "delegations": "work/polinetwork/delegations.md"
}
```

or with multiple register files:

```json
{
  "delegations": ["work/polinetwork/delegations.md", "work/polinetwork/admin-delegations.md"]
}
```

Privacy rules (`private: true` frontmatter, `private` globs in `.brain/schema.json`, and private person cards) are enforced server-side before parsing.

## Teams and cross-cutting assignments

Teams are **completely dynamic**—there are no hardcoded teams and no separate per-team pages. Every lowercase team slug present in the `Team` column (such as `eventi`, `it`, `design`, `social`, or cross-cutting slugs like `amministrativo`, `amministrazione`, `trasversale`) automatically appears in the **Tutti i team** quick filter bar and team selector.

## Table format and backward-compatible `Assigned by` extension

### Required columns

| Column         | Purpose                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------- |
| `ID`           | Stable unique identifier for the assignment                                                 |
| `Team`         | Lowercase team or area slug (`eventi`, `it`, `design`, `social`, `amministrativo`, …)       |
| `Title`        | Short description of the assignment                                                         |
| `Lead`         | Single person wikilink (`[[slug]]` / `[[slug\|Alias]]`) or `self` — who leads/owns delivery |
| `Contributors` | Optional comma-separated person wikilinks or `self` — who contributes                       |
| `Status`       | One of `planned`, `in_progress`, `waiting`, `done`, `cancelled`                             |

### Optional columns

| Column        | Accepted header aliases                       | Purpose                                                                        |
| ------------- | --------------------------------------------- | ------------------------------------------------------------------------------ |
| `Assigned by` | `Assigned by`, `Assegnato da`, `Delegated by` | Single existing person wikilink or `self` — who assigned or initiated the work |
| `Due`         | `Due`                                         | ISO date `YYYY-MM-DD`                                                          |
| `Next step`   | `Next step`                                   | Short next action (supports inline `[[wikilinks]]`)                            |
| `Result`      | `Result`                                      | Outcome or interim progress note (supports inline `[[wikilinks]]`)             |
| `Result link` | `Result link`                                 | `http(s)` URL, Markdown link, `[[wikilink]]`, or plain text                    |

Columns are matched by header name and can appear in any order.

### Backward compatibility with existing 10-column tables

Existing registers without an `Assigned by` column (such as current rows in `work/polinetwork/delegations.md`) continue to parse without changes and without warnings:

```md
| ID       | Team   | Title                    | Lead              | Contributors     | Status  | Due        | Next step       | Result | Result link |
| -------- | ------ | ------------------------ | ----------------- | ---------------- | ------- | ---------- | --------------- | ------ | ----------- |
| ev-venue | eventi | Prenotazione aula evento | [[marta-quiroga]] | [[tomas-ekberg]] | planned | 2026-10-15 | Confermare aula |        |             |
```

To extend a table in place, append `Assigned by` to the header and a matching separator cell. Existing rows may omit that final cell. If you insert the column between existing fields, add an empty cell at that position in every old row to keep fields aligned.

When `Assigned by` is omitted—or when the column is present and a row leaves it empty (`| |`, `-`, `—`, `–`)—`assignedBy` is parsed as `null` (**unknown origin**). Brain App **never** attributes an empty `Assigned by` cell to `self` or to any default person.

### Extended 11-column example

```md
| ID          | Team           | Title                 | Lead              | Contributors     | Assigned by         | Status      | Due        | Next step            | Result | Result link |
| ----------- | -------------- | --------------------- | ----------------- | ---------------- | ------------------- | ----------- | ---------- | -------------------- | ------ | ----------- |
| des-kit     | design         | Restyling locandina   | [[tomas-ekberg]]  | [[lena-okafor]]  | [[priya-natarajan]] | in_progress | 2026-10-22 | Inviare bozza        |        |             |
| it-backup   | it             | Verifica backup DNS   | [[marta-quiroga]] |                  | [[marta-quiroga]]   | in_progress | 2026-10-25 | Controllare log      |        |             |
| adm-statuto | amministrativo | Aggiornamento verbale | [[marta-quiroga]] | [[tomas-ekberg]] |                     | planned     | 2026-10-30 | Condividere bozza    |        |             |
| it-self     | it             | Rotazione certificati | self              |                  | self                | planned     | 2026-11-02 | Pianificare finestra |        |             |
```

An unresolved assigner or a cell mixing a link with other text produces a warning. The assignment remains visible with an unknown origin and no workload card for the invalid reference.

Semantics of `Assigned by`:

- **Distinct from `Lead` and `Contributors`**: `Assigned by` records who originated or delegated the assignment; it does not make that person the lead or a contributor and does not add the assignment to the assigner's open execution load.
- **Assigned by another person**: set `Assigned by` to that person's existing wikilink (e.g. `[[priya-natarajan]]`) or `self`.
- **Taken on autonomously**: set `Assigned by` to the same person as `Lead` (e.g. `[[marta-quiroga]]` / `[[marta-quiroga]]`, or `self` / `self`). The UI labels this clearly as _Preso in carico autonomamente_.
- **Unknown origin**: leave the cell blank (`| |`, `-`, or `—`) or omit the column. Never guess or fill in a default owner.
- **No synthetic person cards**: unresolved links emit a non-blocking `unresolved-person` warning and never create new files in the vault.

## Per-person workload (`Carico per persona`)

Inside `/delegations`, switching to **Carico per persona** shows an alphabetical, informational overview—explicitly **not** a ranking or leaderboard:

- Aggregates open assignments (`planned`, `in_progress`, `waiting`) per person **across all teams**, so someone engaged on multiple teams (e.g. `Eventi` and `IT`) is visible with their combined load.
- Separates **Guida** (referente) from **Contribuisce** (collaboratore).
- Surfaces **Prossime scadenze** (nearest and overdue open deadlines).
- Visually distinguishes **Pianificato** (dashed badge, not yet started/accepted) from **In corso** and **In attesa**.
- Shows **`Nessun incarico aperto registrato`** (never _"Libero"_) when a person has no open assignments in the register, since teams such as IT or Design may have work not yet recorded in the personal vault.

## Read-only scope and future team-lead updates

This view is **read-only by design**. The vault remains the single source of truth updated through existing confirmation workflows (e.g. when Dot records confirmations, including for assignments originated by other leads). No accounts, invitations, shared writes, or automatic imports are added.

### Design note for future direct team-lead updates (out of scope)

If team leads ever need to update their own teams directly in the future, that workflow should be designed separately **without granting access to the personal vault**:

1. **Isolated intake boundary**: expose a dedicated, team-scoped submission surface (for example a lightweight form/endpoint or a separate team-shared repository/queue authenticated with per-team scoped tokens), completely separate from the personal vault repository and private notes.
2. **Structured proposals, not direct vault writes**: team leads submit structured assignment updates scoped strictly to their team slug (`it`, `design`, `social`, …) and referencing only public/team member identifiers.
3. **Explicit reconciliation into the personal vault**: an agent or owner-controlled review step validates and merges approved updates into `delegations.md` via normal vault commits, preserving auditability and ensuring private vault content is never readable or writable by external team leads.
