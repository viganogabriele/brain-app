# Build an AI-ready second brain

A practical guide and prompt pack for building a Markdown second brain from scratch, structured to work with AI coding agents (Claude Code, Codex, or any LLM with repo access) and with `brain`.

Instead of repeating background context in every chat or dumping unstructured notes into a folder, you maintain a private git repository with four core pieces:

1. A **routing index** (`index.md`) that tells any agent which exact files to open and which to ignore for each task.
2. A **hard split between facts (`memories.md`) and voice (`about_me.md`)**, built through structured AI interviews (inspired by the 100-question interview format, then adapted to projects, work, people, events, and writing).
3. **Language-specific anti-AI style guards** (`anti-ai/`) applied only when drafting public text.
4. A **machine-readable schema** (`.brain/schema.json`), a **declarative home dashboard** (`.brain/dashboards/home.md`), and a **stdlib-only checker** (`tools/brain.py`) so `brain` and agents share the same rules without hardcoded logic.

## Contents

- [Setup order](#setup-order)
- [Vault architecture](#vault-architecture)
  - [Core principles](#core-principles)
  - [Directory layout](#directory-layout)
  - [Frontmatter, wikilinks, and epistemic hygiene](#frontmatter-wikilinks-and-epistemic-hygiene)
  - [Privacy layers](#privacy-layers)
  - [How it works with brain and git](#how-it-works-with-brain-and-git)
  - [Validation and context export (`tools/brain.py`)](#validation-and-context-export-toolsbrainpy)
- [Prompt pack](#prompt-pack)
  - [Prompt 1: Bootstrap the repository](#prompt-1-bootstrap-the-repository)
  - [Prompt 2: 100-question voice interview (`about_me.md`)](#prompt-2-100-question-voice-interview-about_memd)
  - [Prompt 3: Facts, history, and constraints interview (`memories.md`)](#prompt-3-facts-history-and-constraints-interview-memoriesmd)
  - [Prompt 4: Anti-AI style guards (`anti-ai/`)](#prompt-4-anti-ai-style-guards-anti-ai)
  - [Prompt 5: Category interviews](#prompt-5-category-interviews)
  - [Prompt 6: Recurring workflow prompts (`prompts.md`)](#prompt-6-recurring-workflow-prompts-promptsmd)
- [Starting small and common mistakes](#starting-small-and-common-mistakes)

---

## Setup order

Do not try to fill the whole vault in one sitting. Follow this order:

1. **Scaffold the repo** ([Prompt 1](#prompt-1-bootstrap-the-repository)): run it in an empty git repository with an agent that can write files.
2. **Capture your voice** ([Prompt 2](#prompt-2-100-question-voice-interview-about_memd)): run the 100-question interview across 2-4 sessions (voice dictation helps) to generate `about_me.md`.
3. **Capture your facts** ([Prompt 3](#prompt-3-facts-history-and-constraints-interview-memoriesmd)): run the structured facts interview to generate `memories.md`.
4. **Set up anti-AI guards** ([Prompt 4](#prompt-4-anti-ai-style-guards-anti-ai)): add an English baseline and, if you publish in another language, build a native guard for that language.
5. **Fill one category at a time** ([Prompt 5](#prompt-5-category-interviews)): start with your 3 most active projects, then add people, events, organisations, and writing as they come up.
6. **Keep it alive** ([Prompt 6](#prompt-6-recurring-workflow-prompts-promptsmd)): save the daily prompts in `prompts.md` for braindumps, drafting, gap-filling interviews, and periodic integrity checks.

---

## Vault architecture

### Core principles

- **One file, one job.** If a fact fits cleanly in two files, one of them has the wrong scope.
- **Routing over broad search.** Every agent starts with `AGENTS.md` (with `CLAUDE.md` containing a single line: `Read AGENTS.md`), then reads `index.md`. `index.md` contains a routing table (`Task | Open | Do not open`) and approximate token budgets so agents never scan the whole repo "for context". A file unreachable from `index.md` is a file no agent will ever open.
- **Facts and voice never mix.**
  - `memories.md` holds facts: current situation, history, skills, constraints, sensitive areas. Never style rules.
  - `about_me.md` holds form and behaviour: voice fingerprint, writing laws, communication laws, hard refusals, real writing samples. Never biography.
- **Explicit conflict order.** Document this at the top of `index.md`:
  `Current user instruction > about_me.md > anti-ai-<lang>.md > everything else`.
- **Extract, never transcribe.** Every line costs tokens and attention. Record facts, decisions and their reasons, current state, next steps, and contacts. Leave out meeting play-by-play, individual opinions, and details of work someone else owns. Prefer updating an existing line over appending a new one.
- **Frozen CV (`work/cv.md`).** If you keep your CV in the vault, mark it read-only in `.brain/schema.json`. It records what you actually sent; track newer roles or projects in `index.md` as known divergences rather than quietly editing the snapshot.

### Directory layout

Adapt folder names to your own life and work. `brain` infers collections from folders and `.brain/schema.json`, so nothing below is hardcoded.

```text
second-brain/
├── AGENTS.md                  # Universal rules for every AI agent
├── CLAUDE.md                  # Single line: "Read AGENTS.md"
├── index.md                   # Only file always read: routing table, file map, global rules
├── conventions.md             # Per-folder rules (opened only when creating or editing a file)
├── about_me.md                # Voice and behavioural spec (XML sections, ~3-4k tokens)
├── memories.md                # Facts, timeline, skills, constraints, sensitive areas (XML)
├── prompts.md                 # Prompts you paste to agents (never opened as context)
├── .gitignore                 # e.g. .obsidian/workspace*.json
├── .brain/
│   ├── schema.json            # Collections, fields, staleness, views, privacy, check command
│   ├── theme.md               # Optional: brain visual theme (generated by the app if omitted)
│   ├── dashboards/
│   │   └── home.md            # Declarative home page widgets for brain
│   └── issues/                # Optional: internal per-project issues managed by brain/agents
├── anti-ai/
│   ├── anti-ai-eng.md         # Public-text anti-AI guard for English
│   └── anti-ai-<lang>.md      # Optional: native guard for any other language you publish in
├── people/
│   ├── _template.md
│   └── jane-doe.md            # One file per contact you work with or want to stay in touch with
├── events/
│   ├── _template.md
│   └── sample-conf-2026.md    # Conferences, hackathons, workshops, milestones
├── work/
│   ├── cv.md                  # Optional read-only CV snapshot
│   ├── projects/
│   │   ├── _template.md
│   │   ├── context.md         # Small tools not worth a dedicated file (4 lines each)
│   │   └── sample-project.md
│   └── orgs/                  # Optional: clients, partners, teams, or associations
│       ├── _template.md
│       └── sample-org.md
├── writing/                   # Optional: LinkedIn, blog, or newsletter pipeline
│   ├── calendar.md            # Single index of ideas and posts (with Claim and Story columns)
│   ├── insights.md            # What metrics say, voice reference posts, open promises
│   ├── ideas/
│   │   └── _template.md       # Unwritten ideas only (deleted once published)
│   └── posts/
│       └── template.md        # Exact published text + metrics
└── tools/
    └── brain.py               # Stdlib-only validator (`check`) and context bundler (`export`)
```

### Frontmatter, wikilinks, and epistemic hygiene

- **Flat YAML frontmatter.** Every file in a collection starts with flat YAML: strings, numbers, booleans, dates (`YYYY`, `YYYY-MM`, or `YYYY-MM-DD`), and flat lists. Quote values containing `: ` or starting with `[`. Do not add a `type` field (the folder defines the collection).
- **Globally unique slugs and wikilinks.** Every filename (without `.md`) must be unique across the entire vault so `[[slug]]` (and `  - "[[slug]]"` in YAML lists) always resolves unambiguously for agents, `brain.py`, Obsidian, and `brain`'s graph. Whenever a note mentions a person, event, project, or post that has its own file, link it once.
- **XML sections for long files.** Files like `about_me.md` and `memories.md` wrap sections in XML tags (such as `<current_state>`, `<voice_fingerprint>`, `<do_not_infer>`) so `index.md` can route an agent to a single section instead of loading thousands of extra tokens.
- **Strict epistemic hygiene (anti-hallucination).**
  - Unknown frontmatter value: leave it **empty**. Never put `"TODO"` or `"[verify]"` in a YAML field (it breaks sorting, filters, and `brain.py check`).
  - Unconfirmed facts in the body: put them in `## To verify` (people, events, orgs), a `TODO:` line (projects), or `[verify]` inline (ideas). Agents must never state them as fact.
  - Empty stubs: prefix the filename with `TODO-` so agents skip them until filled, then drop the prefix.
  - Exact wording for numbers: sign-ups are not attendees; estimates are never written as measurements.

### Privacy layers

1. **Schema `private` globs** in `.brain/schema.json`: hides entire files or folders (e.g. `memories.md`, `work/orgs/**`) in `brain` unless "Show private" is enabled. `private` and `readonly` globs also match folder names: `work/orgs` covers everything inside that folder. If the schema breaks, `brain` keeps the last rules it could read; if it is already broken when the server starts, every file is private and read-only until you fix it. The same happens if a schema with `private` globs is deleted: to remove the rules for good, leave a `.brain/schema.json` that only contains `{}`.
2. **Frontmatter `private: true`**: marks an individual item (such as a contact who must never be named in public writing or suggested as an intro). A note whose frontmatter does not parse is treated as private too, until you fix it.
3. **Inline `[private]` tag**: marks sensitive lines inside mixed files. `brain` filters them server-side in public mode, and `tools/brain.py export --no-private` strips them automatically.
4. **`<sensitive_areas>` and `<do_not_infer>`**: explicit guardrails in `memories.md` and `about_me.md` telling agents what topics to keep off-limits and what false assumptions to avoid.

### How it works with `brain` and git

`brain` reads the vault directly from its git clone with zero vault-specific code. Files over 1 MiB are skipped and listed as problems.

- **Schema-driven views (`.brain/schema.json`).** Collections, labels, icons, required fields, enums, table/board/calendar views, saved filtered views, aliases (`alias: true`), and staleness thresholds (`stale_after_days`, either a single number or per closeness level like `{ "by": "closeness", "close": 30, "friendly": 45, "know": 90 }`) all live in `.brain/schema.json`. See [`docs/network-views.md`](network-views.md) and [`SPEC.md`](../SPEC.md) §2.3 for all supported keys.
- **Declarative home page (`.brain/dashboards/home.md`).** Define widgets (`hero`, `tasks`, `agenda`, `stat`, `breakdown`, `collection`, `stale`, `resurface`, `graph`, `activity`, `changes`, `capture`, `problems`, etc.) in plain Markdown. See [`docs/cockpit.md`](cockpit.md) for the full widget and theme reference.
- **Project GitHub activity and internal issues.** Add `repository: owner/name` to a project's frontmatter so its page in `brain` shows open GitHub PRs and issues. Set `"issues": true` on your projects collection in `.brain/schema.json` to enable private, vault-backed internal issues under `.brain/issues/<project-slug>/`, readable by both `brain` and AI agents.
- **Tasks stay out of the vault.** Tasks and task lists live in `brain`'s SQLite database (`DATA_PATH/app.db`), never as Markdown files. Keeping day-to-day checkboxes out of git keeps commit history and AI context clean.
- **Git workflow.**
  - Edits made in `brain` create surgical commits automatically (`app:` prefix) and push if `GIT_REMOTE` is configured.
  - External agents should sync before editing when an upstream exists, edit, then run `python3 tools/brain.py check`. Review the diff before committing and push only to an approved private remote.
- **Problems view.** To see validation issues in the app's Problems page, put a reviewed copy of `tools/brain.py` on the server, outside the vault, and set `BRAIN_CHECK_COMMAND=python3 -I /etc/brain/brain.py check` (see [`docs/deploy.md`](deploy.md), "Vault check command"). The script takes the vault from the working directory. Do not point the command at the copy inside the vault: everyone who can push could then run code on the server. `ALLOW_VAULT_CHECK=true`, which runs the `check` command of `.brain/schema.json`, has the same problem.

### Validation and context export (`tools/brain.py`)

Keep one zero-dependency Python script in `tools/brain.py` with two subcommands:

- `python3 tools/brain.py check`: validates flat YAML syntax, required fields, enum values, zero placeholders in frontmatter, globally unique filenames, broken `[[slug]]` links, writing calendar consistency, and whether `memories.md`'s `Last verified: YYYY-MM-DD` date is older than 90 days.
- `python3 tools/brain.py export <preset> [--idea <slug>] [--add <path>] [--no-private] [-o bundle.md]`: bundles a preset of vault files inside `<file path="...">...</file>` tags so you can paste clean context into web chats (ChatGPT, Claude web, Gemini) that have no repo access.

---

## Prompt pack

Paste these prompts in order. Prompts 1, 5, and 6 work best in an agent with repository access (Claude Code, Codex). Prompts 2, 3, and 4 also work in any web chat: save the final output into the corresponding file in your vault.

### Prompt 1: Bootstrap the repository

Run this inside an empty git repository (already connected to a private remote if you plan to sync across machines).

```markdown
I want to build an AI-ready second brain in this git repository, designed to work with coding agents and with `brain` (a Markdown-over-git dashboard).

Before creating any files, ask me these 5 short questions all at once and wait for my answers:

1. What is my name (for titles and git attribution rules)?
2. What language should the vault files be written in (English is recommended), and in which languages do I publish public writing?
3. Do I want a writing/content pipeline folder (e.g. LinkedIn, blog, or newsletter)?
4. Do I have a main company, team, or organisation that deserves its own folder under `work/`, or are `work/projects/` and `work/orgs/` enough?
5. Which starting collections do I want enabled in `.brain/schema.json` (default: `people`, `events`, `projects`, `orgs`, plus `ideas` and `posts` if writing is enabled)?

Once I answer, scaffold the full repository following this exact architecture:

1. `AGENTS.md` and `CLAUDE.md`
   - `CLAUDE.md` contains a single line: `Read AGENTS.md`.
   - `AGENTS.md` sets universal rules for every agent:
     1. Read `index.md` first and follow its routing table; open only the files it names.
     2. `.brain/schema.json` is the schema. Keep frontmatter flat YAML; start new items from each folder's `_template.md`; leave unknown values empty, never use placeholders.
     3. Link with `[[slug]]` (globally unique filenames; YAML lists use `  - "[[slug]]"`).
     4. Run `python3 tools/brain.py check` after editing and fix what you broke.
     5. `work/cv.md` (if present) is read-only.
     6. If an upstream exists, sync before editing. Commit and push only with my permission, after checking the diff and confirming the remote is private.
     7. Tasks do not live in this vault (they live in `brain`'s SQLite database). Never create task files.
     8. Keep only what helps the user reason: facts, decisions and reasons, current state, next steps, contacts. Extract, never transcribe; prefer updating a line over adding one.

2. `index.md`
   - `<usage>` block stating this is the only file always read; no broad search, no reading "for context".
   - Routing table (`Task | Open | Do not open`) covering: public writing, private messages/DMs/emails, who I am & advice, CV/applications, writing calendar & post drafting (if enabled), projects, people, events, organisations, tasks (open nothing), creating/editing vault files (`conventions.md` + `_template.md`), and pure technical work.
   - Conflict order: `current user instruction > about_me.md > anti-ai/anti-ai-<lang>.md > everything else`.
   - Explicit rule: `memories.md` holds facts; `about_me.md` holds form. They never overlap.
   - `## Files` table listing each file/folder with its purpose and notes, plus `## Rules that apply to every task` (skip `.obsidian/`, `.base`, and `TODO-` files; never state `[verify]`, `TODO:`, or `## To verify` as fact).

3. `conventions.md`
   - Modular sections: general rules, unknown/unconfirmed facts, flat frontmatter & wikilinks, and one section per collection folder.
   - `people/`: `closeness` (`never-met`, `acquaintance`, `know`, `friendly`, `close`, based on how well I actually know them, not usefulness), `want_to_meet`, `aliases`, `private: true` (never named in public), no sensitive facts about third parties.
   - `work/projects/`: `state` (`active`, `paused`, `done`, `abandoned`), `start`, `end`, `repository` (`owner/name` for GitHub PR/issue integration in `brain`), `related`. Qualitative `Contribution` line (human role vs AI-written work; no commit counts). Body sections: What it is, Why I built it, What I did, Problems and fixes, Numbers, What I'd do differently.

4. `.brain/schema.json` and `.brain/dashboards/home.md`
   - `.brain/schema.json`: declare the chosen `collections` with `folder`, `title`, `summary`, `fields` (`required`, `type`: `date`/`enum`/`boolean`/`list`/`text`, `values`, `stale_after_days`, `agenda`, `alias`), `views` (`table`, `board`, `calendar`, plus saved filtered views for `people` like "Network" and "To meet"), `issues: true` on `projects`, `order`, `ignore` (`["tools/**", "*.base"]`), `private` (`["memories.md", "work/orgs/**"]`), `readonly` (`["work/cv.md"]`), and `check` (`"python3 tools/brain.py check"`).
   - `.brain/dashboards/home.md`: frontmatter (`title: Home`, `icon: sparkles`, `order: 0`) and valid `brain` widget blocks (`hero`, `tasks`, `agenda`, `stat`, `breakdown`, `collection`, `stale`, `resurface`, `graph`, `activity`, `changes`, `problems`).

5. Collection folders, templates, and starter stubs
   - Create each chosen folder with a `_template.md` matching `.brain/schema.json` and `conventions.md` (use empty lists `[]` in template frontmatter, no fake wikilinks).
   - Create `TODO-about_me.md`, `TODO-memories.md`, `work/projects/context.md`, `anti-ai/` directory, `prompts.md`, and (if writing is enabled) `writing/calendar.md` (with `Schedule` and `Backlog` tables: `Date | Status | Slug | Title | Claim | Story`) and `writing/insights.md`.

6. `tools/brain.py`
   - Python 3 standard-library-only CLI that takes the vault's root from the working directory (never from the script's own path), with:
     - `check`: reads `.brain/schema.json`, validates flat YAML, required fields, enums, bans placeholders (`[verify]`, `TODO`, `TBD`) in frontmatter, enforces globally unique filenames (ignoring `_template` and `template`), reports broken `[[slug]]` links (stripping inline backticks first), validates writing calendar/ideas/posts consistency if enabled, and flags if `Last verified: YYYY-MM-DD` in `memories.md` is older than 90 days.
     - `export <preset> [--list] [--idea <slug>] [--add <path>] [--no-private] [-o <file>]`: bundles curated presets (`voice`, `advice`, `cv`, `writing`, `all`) wrapped in `<file path="...">...</file>` tags. With `--no-private`, exclude files matching schema `private` globs, files with `private: true`, and lines containing `[private]` (case-insensitive). Apply these rules to every input, including `--idea` and `--add`. Reject paths outside the vault and stop if privacy settings cannot be parsed. Test each exclusion with synthetic data before using real notes.

7. `.gitignore`
   - Ignore `.obsidian/workspace*.json`.

Finish by running `python3 tools/brain.py check` to confirm 0 errors, then give me a short summary of what was created.
```

---

### Prompt 2: 100-question voice interview (`about_me.md`)

Adapted from the 100-question "Voice DNA" interview method. Answer out loud with dictation if possible, and split across multiple sessions whenever you like.

```markdown
I want to create `about_me.md` for my second brain: a behavioural instruction manual for any AI writing, speaking, or judging text in my name.

Non-negotiable rule:

- `about_me.md` contains ONLY voice, tone, writing laws, communication laws, hard refusals, taste, decision rules, and real writing examples.
- It contains ZERO biography or project history (those belong in `memories.md`).

Interview me in ~100 questions split into 10 blocks of 10:

1. Registers and audience (how my tone shifts between public posts, colleagues/teams, and close friends/DMs)
2. Rhythm, sentence texture, and human imperfections that must be preserved
3. Writing laws (openings, structure, concrete details vs abstractions, formatting)
4. Communication laws (giving critique, disagreeing privately, saying no, admitting ignorance, handling breach of trust)
5. Hard refusals (what makes me delete a draft on sight, unearned postures, off-limits public topics)
6. Taste: what I love reading and what immediately disgusts me
7. Phrase bank (words/expressions I actually use vs expressions I would never say) and signature tells
8. Decision rules and productive contradictions (tensions in how I communicate and how I balance them)
9. Golden examples (I will paste 3-5 real messages, emails, or posts I wrote without AI; analyse what I actually do rather than what I think I do)
10. Anti-inference (`do_not_infer`: common wrong assumptions an AI makes about my tone or style)

Interview rules:

- Ask **one short question at a time** (or ask if I prefer batches of 3, and follow my preference), then wait.
- Push for concrete examples instead of vague adjectives ("Don't tell me you're 'direct'; show me how you tell a teammate their proposal is weak").
- I may answer by voice and ramble: extract what matters without making me repeat myself.
- If I say "skip" or "don't know", move on without guessing.
- At the end of each block, tell me the progress (e.g. "End of block 2/10, continue or pause?") so I can resume across sessions.

When all 10 blocks are done (or when I say "generate the file now"), output `about_me.md` in dense, actionable prose (~3,000-4,000 tokens max) using this exact XML structure (keep real quotes and examples in their original language):

<about_me>
<usage>How an AI should read and apply this file.</usage>
<priority>Conflict priority order.</priority>
<identity_context>Minimal role/audience context needed to calibrate register (no biography).</identity_context>
<voice_fingerprint>High-level summary of voice and registers (e.g. HIGH/public vs LOW/private).</voice_fingerprint>
<writing_laws>List of <law> tags in "Do: ... Avoid: ... Example: ..." format.</writing_laws>
<communication_laws>List of <law> tags for people, teams, conflict, refusals, and chat.</communication_laws>
<hard_refusals>List of <never> tags with strict bans and bad/good contrasts.</hard_refusals>
<taste_loves>What I respect in writing and why.</taste_loves>
<taste_disgusts>What I reject immediately.</taste_disgusts>
<phrase_bank>Subtags <use> (real expressions) and <avoid> (alien expressions).</phrase_bank>
<signature_tells>Authentic quirks an AI must NOT polish away.</signature_tells>
<decision_rules>Practical heuristics for what to include or cut.</decision_rules>
<productive_contradictions>Healthy tensions in my voice and how to hold both sides.</productive_contradictions>
<golden_examples>3-5 <example> blocks with real writing + 1 line on why each works.</golden_examples>
<do_not_infer>List of <no> tags in "Do not assume X. Actually: Y." format.</do_not_infer>
<final_instruction>Final self-check before delivering any text in my name.</final_instruction>
</about_me>

Do not write the file yet. First ask whether I prefer 1 or 3 questions at a time, then start Block 1.
```

---

### Prompt 3: Facts, history, and constraints interview (`memories.md`)

The factual counterpart to `about_me.md`. Structured in XML sections so agents can open only what a task requires (for example `<technical_environment>` + `<do_not_infer>` for pure coding work).

```markdown
I want to create `memories.md` for my second brain: the single source of truth for **facts** about my life, history, skills, constraints, and current state.

Non-negotiable rules:

- `memories.md` holds ONLY facts, history, constraints, patterns, and sensitive areas.
- ZERO writing or tone rules (those live in `about_me.md`).
- ZERO deep project breakdowns (those live in `work/projects/<project>.md`; keep only high-level references here).

Run a structured interview across 8 blocks (~60-80 questions total, adjusting depth as we go):

1. Current state (`current_state`): where I am right now, priorities for the next 3-6 months, real constraints (time, energy, location, commitments).
2. Background and timeline (`identity_facts`, `timeline`, `formative_experiences`): key milestones in education, work, and life, plus experiences that shaped how I think.
3. Real vs perceived skills (`skills`, `learning_patterns`, `technical_environment`): what I can do independently, what I direct with AI or tools, what is dormant, how I learn, and my daily hardware/OS/tooling.
4. Responsibilities, pressures, and operating patterns (`responsibilities_and_pressures`, `operating_patterns`): what I own, what drains or energises me, how I work on good days and bad days.
5. Decisions, mistakes, and lessons (`decision_patterns`, `mistakes_and_lessons`): how I make hard choices and concrete mistakes that changed my behaviour.
6. Values, motivations, fears, interests, and tensions (`values_and_nonnegotiables`, `motivations_and_fears`, `interests`, `recurring_tensions`).
7. Key relationships and sensitive areas (`people_and_relationships`, `sensitive_areas`): high-level map of important relationships (without duplicating `people/` files) + sensitive topics with explicit **Handling:** rules (e.g. never public, practical not clinical, never raise unprompted).
8. Anti-inference (`do_not_infer`): wrong assumptions an AI would naturally make from my profile.

Interview rules:

- One short question at a time (or 3 at a time if I ask), then wait.
- Never turn a guess or "maybe" into a fact. Put missing details in `<open_gaps>`.
- No motivational pep talk or flattery.
- When I mention something sensitive, ask before recording it and agree on its `Handling:` rule.
- Report progress at the end of each block so I can pause and resume.

When I say "generate the file now", output `memories.md` using this exact XML structure:

<memories>
  <usage>How to read by section without wasting tokens.</usage>
  <priority>Facts only; never used for style.</priority>
  <current_state>Start with "Last verified: YYYY-MM-DD" (today's date), then current state and priorities.</current_state>
  <identity_facts>Stable background facts.</identity_facts>
  <timeline>Concise chronological milestones.</timeline>
  <formative_experiences>Key experiences and what they changed.</formative_experiences>
  <skills>Honest split: independent / directed / AI-assisted / dormant.</skills>
  <learning_patterns>How I learn and what does not work for me.</learning_patterns>
  <technical_environment>Hardware, OS, daily stack, infrastructure.</technical_environment>
  <responsibilities_and_pressures>Real commitments and their weight.</responsibilities_and_pressures>
  <decision_patterns>How I actually make decisions.</decision_patterns>
  <mistakes_and_lessons>Concrete mistakes and what I learned.</mistakes_and_lessons>
  <values_and_nonnegotiables>Hard principles.</values_and_nonnegotiables>
  <motivations_and_fears>Drivers and friction points.</motivations_and_fears>
  <interests>Genuine interests.</interests>
  <people_and_relationships>High-level relational context needed for reasoning.</people_and_relationships>
  <operating_patterns>Rhythms, habits, blockers, and flow triggers.</operating_patterns>
  <recurring_tensions>Persistent trade-offs.</recurring_tensions>
  <sensitive_areas><sensitive> tags with topic + "Handling: ..." rules.</sensitive_areas>
  <do_not_infer><no> tags in "Do not assume X. Actually: Y." format.</do_not_infer>
  <open_gaps>Facts still missing or needing confirmation.</open_gaps>
  <maintenance>Review `current_state` every 60-90 days and update `Last verified`.</maintenance>
  <changelog>Initial entry with today's date.</changelog>
  <final_instruction>Short closing reminder for the AI.</final_instruction>
</memories>

Ask whether I prefer 1 or 3 questions at a time, then start Block 1.
```

---

### Prompt 4: Anti-AI style guards (`anti-ai/`)

Public-text filters live in `anti-ai/`, one file per output language, loaded only when drafting or editing public text (never load two languages together).

- **English (`anti-ai/anti-ai-eng.md`)**: you do not have to write this from scratch. Start from a solid English anti-AI / Voice DNA ruleset (for example, Rubén Hassid's Substack anti-AI voice guide or Wikipedia's _Signs of AI writing_ field guide) and trim anything that clashes with your natural phrasing.
- **Any other language (`anti-ai/anti-ai-<lang>.md`, e.g. Italian, Spanish, French, German)**: only create this if you actually publish in that language. **Never translate the English banned-word list.** Structural AI tells (negative parallelisms like _"It's not just X, it's Y"_, rule of three, metronome rhythm, puffery, formatting clutter) happen in every language, but dead vocabulary and clichés are language-specific and must be built from real model output in that language.

Use this prompt either to tailor your English baseline or to build a native guard for another language:

```markdown
Help me build/tailor my `anti-ai/` style guard(s). These files are loaded ONLY for public text (posts, bios, articles, READMEs).

If we are creating or tailoring `anti-ai/anti-ai-eng.md`:

- Keep it structured into 5 parts:
  1. Writing rules (pacing, short paragraphs, active voice, specific details, natural contractions)
  2. Formatting rules (no decorative bold/emoji, no em-dash overuse, sentence case headers)
  3. Banned list: dead AI vocabulary (delve, tapestry, leverage, seamless, pivotal, landscape, etc.), dead phrases ("In today's...", "It's worth noting..."), dead transitions, engagement bait, hype language, and FATAL negative parallelisms ("It's not just X, it's Y", "Forget X, this is Y", "While X..., Y is actually...")
  4. Structural AI patterns to avoid (puffery, rule of three, false ranges, elegant variation, meta commentary, trailing "-ing" analysis clauses, metronome rhythm, copulative avoidance like "serves as")
  5. Anti-overfitting guide (hard rules vs tendencies so the text stays natural rather than stiff)
- Show me each banned list before saving so I can remove words I genuinely use.

If we are building a guard for another language (`anti-ai/anti-ai-<lang>.md`, e.g. Italian):

- Do NOT translate `anti-ai-eng.md`.
- Keep the structural failure modes (negative parallelisms, rule of three, metronome rhythm, puffery, formatting): those happen in every language.
- Rewrite every vocabulary, phrase, and transition list from scratch based on real LLM output in `<lang>`.
- Show me every list before writing the file so I can cut anything I naturally say myself.

Ask me which language file(s) I want to create or tune first.
```

---

### Prompt 5: Category interviews

Run these **one file per session**. Write plain notes, not prose: nobody reads these files except you and an AI.

#### 5A. A project (`work/projects/<slug>.md`)

```markdown
Interview me to fill one project file: `work/projects/<slug>.md` (from `work/projects/_template.md`).

Rules:

- One short question at a time, then wait.
- Push for decisions, trade-offs, what broke and how it was fixed, real numbers, and what I would do differently. A feature list is worthless.
- Get the `Contribution` line straight: what I specified, designed, reviewed, and tested vs what an AI agent or teammates wrote. No commit counts.
- For every technical claim ask: "Could you defend this out loud in an interview with follow-up questions?" If not, write the honest version.
- Leave unknown frontmatter fields empty; put missing details as `TODO:` lines in the relevant section. Never invent numbers.
- Keep the file under ~60 lines. Cut anything that does not change what I would say about the project.
- Fill `repository: owner/name` in frontmatter if it has a GitHub repo (so `brain` shows its open PRs/issues) and link related people/events with `[[slug]]`.
- When done, update the project row in `index.md` and run `python3 tools/brain.py check`.

Start with your first question.
```

#### 5B. Work, role, and organisations (`work/orgs/` or `work/<org>/`)

```markdown
Help me document my work / main organisation while keeping three confidentiality layers strictly separate:

1. Portable organisation profile (shareable facts about the org/team; nothing personal, nothing about negotiations).
2. My own role (private: mandate, decisions, outcomes; mark sensitive internal politics `[private]` so nothing leaks into a CV or public post).
3. External organisations / clients / partners (`work/orgs/<slug>.md`, private): in every meeting note keep three things visibly separated:
   - What they said (reported, unverified)
   - What was agreed (facts/commitments)
   - Our read (judgement, labelled as such)

Ask one question at a time, create or update one file at a time following `conventions.md`, leave unknown fields empty, and list gaps under `## To verify`.
```

#### 5C. People (`people/`) and events (`events/`)

```markdown
Let's run a short interview to populate `people/` and `events/` one item at a time.

Rules:

- One short question at a time. I may answer by voice.
- For each person (`people/<first-last>.md`): role/org, how we met, `closeness` (`never-met`, `acquaintance`, `know`, `friendly`, `close` — how well I actually know them, not how useful they are), `last_contact`, what they are good at / what I could ask or offer them, `want_to_meet`, and `private: true` if they must stay out of public content.
  - Never record sensitive private information about another person (health, politics, religion, personal life).
  - Link projects and events with `[[slug]]`; do not retell them inside a person's file.
- For each event (`events/<slug>.md`): date, kind (`event`, `hackathon`, `conference`, `partnership`, `assembly`, `milestone`), my role, place, exact numbers (sign-ups are not attendees), who was there (`people` list with `[[slug]]`), what happened, and what changed from last time.
- If voice transcription mangles a name or company, spell it back and confirm.
- Save after each item and tell me in 1-2 lines what you wrote. Run `python3 tools/brain.py check` at the end.

Ask who or which event we should start with.
```

#### 5D. Writing pipeline (`writing/` or `linkedin/`)

```markdown
Help me populate my writing pipeline (`calendar.md`, `insights.md`, `ideas/`, `posts/`).

System rules:

- `calendar.md` is the single index of all posts (two tables: `Schedule` for dated/published rows and `Backlog` for undated ideas). Columns: `Date | Status | Slug | Title | Claim | Story`.
- Anti-repetition rule: two posts may share a topic, never the same `Claim` or the same `Story`.
- `posts/` holds ONLY published posts, pasted verbatim as published (no cleanup) plus frontmatter metrics.
- `ideas/` holds ONLY unwritten ideas (`Claim`, `Standing`, `Details`, `Shape`, `Do not merge with`, `Missing`, `## Draft`). Once a post is published, delete its idea file and move its `related` links to the post file.

I will paste past published posts or dictate new ideas. File each one using the templates, extract a one-line `Claim` and `Story`, update `calendar.md`, and run `python3 tools/brain.py check`.
```

---

### Prompt 6: Recurring workflow prompts (`prompts.md`)

Save these inside your vault's `prompts.md` so you can paste them into any agent session.

#### 6A. Voice braindump to vault filing

```markdown
I am going to dump raw thoughts at you, unstructured, jumping between topics.
Do not write anything yet. Do not tidy my thinking prematurely.

Listen, then route everything to the right place:

- Post ideas: split into separate ideas (one dump is usually more than one post). Ask only what is missing to make each writable, one question at a time, then create `writing/ideas/<slug>.md` from `_template.md` and add a Backlog row in `writing/calendar.md` linking `[[<slug>]]`.
- Project facts: file them in the right `work/projects/<project>.md` (ideas are not a dumping ground for facts).
- People or events mentioned: update existing files or ask before creating new ones in `people/` or `events/`, linking everything with `[[slug]]`.
- Changes to my general situation (`memories.md > current_state`): tell me, and do not edit `memories.md` without asking.

Keep my concrete details word for word (names, numbers, tools, what broke, what I felt). Mark uncertainties with `[verify]` in ideas or `## To verify` elsewhere; never smooth a guess into a fact. Run `python3 tools/brain.py check` at the end.
```

#### 6B. Draft a public post in your voice

```markdown
Write the post for `<slug>`.

Read in this exact order and nothing else:

1. `writing/calendar.md`: check the `Claim` and `Story` columns of every row. If this repeats a claim or reuses a story, stop and tell me before writing.
2. `writing/ideas/<slug>.md`, plus files in its `related` list ONLY for a missing detail.
3. `about_me.md`: set the public register first.
4. `anti-ai/anti-ai-<lang>.md` for the single language I am publishing in.
5. At most 2 published posts from `writing/posts/` as voice references (never scan the whole folder).

Before showing the draft, silently audit it against `anti-ai/anti-ai-<lang>.md` (especially negative parallelisms and AI patterns) and `about_me.md > hard_refusals`. Fix what you find without mentioning the audit.

Show me ONLY the draft and one line stating its `Claim`. No preamble, no multiple options.
```

#### 6C. Gap-filling voice interview

```markdown
Interview me to fill gaps in this second brain, then file my answers immediately.

Setup before the first question:

- Pull latest `main` (`git pull --rebase`) if working locally.
- Read `AGENTS.md` and `index.md`. Open `conventions.md` only for the folder you are about to edit.
- Find gaps cheaply with `grep` (do not read whole files): `TODO:` lines in `work/projects/`, `## To verify` sections, people with empty `closeness`, events missing numbers, `[verify]` in ideas, `TODO-` files, and open items from `python3 tools/brain.py check`.
- Show me counts by area (e.g. "People: 6 without closeness. Projects: 10 TODOs.") and let me pick where to start.

Interview and filing rules:

- One short question at a time, then wait. I answer by voice, so extract facts from rambling answers.
- Never ask what the vault already says; if something looks stale, read it back and ask if it still holds.
- "Don't know" or "skip": leave empty and move on. Never guess or round numbers.
- Save after each person, event, or project and tell me in 1-2 lines what you wrote so nothing is lost if we stop early.
- Run `python3 tools/brain.py check` after editing.
- At the end of each area, show me the diff and ask before committing or pushing to a private remote.
- If you do not have repo access, output one file-by-file Markdown block at the end that I can paste into a local agent.
```

#### 6D. Periodic integrity check (every 1-2 months)

```markdown
Check this second brain for drift. Report only; change nothing until I approve.

1. Start with `python3 tools/brain.py check` (catches broken links, invalid frontmatter, missing required fields, calendar mismatches, and stale `Last verified`).
2. Then check what the script cannot catch:
   - Every file on disk: is it reachable from `index.md`? (Deliberate exception: published posts in `posts/`, indexed by `calendar.md`.)
   - Every file named in `index.md`: does it still exist?
   - Any `TODO-` file that now has content, or empty file missing the `TODO-` prefix?
   - How old is `Last verified` in `memories.md > current_state`?
   - Any claim in `work/cv.md` with no backing file in `work/projects/`, or divergence missing from `index.md`?

List findings worst first.
```

---

## Starting small and common mistakes

### Good starting habits

- **Start with 5 files, not 50.** Build the scaffold, `about_me.md`, `memories.md`, and your 3 main projects. Add people, events, and ideas organically as they happen.
- **Talk instead of typing.** The 100-question and gap-filling interviews go 3x faster with voice dictation; let the agent do the distilling.
- **Review exports before sharing.** Run `python3 tools/brain.py export voice --no-private -o /tmp/ctx.md` and inspect the entire bundle before pasting it into a web chat. Unmarked personal details can still appear. The app’s privacy settings do not restrict agents with direct filesystem access.
- **Refresh `current_state` every 60-90 days.** The 90-day check in `brain.py check` exists so your agents never reason from last quarter's priorities.

### Common mistakes

1. **Mixing facts and voice.** Putting biography in `about_me.md` or style rules in `memories.md` forces every session to load both files.
2. **Letting agents search the whole repo.** It burns context and produces generic answers. Enforce `index.md` routing strictly.
3. **Writing placeholders in YAML.** `last_contact: TODO` breaks date views, sorting, and staleness tracking in `brain`. Leave the field empty and note it under `## To verify`.
4. **Storing daily tasks in Markdown.** Put operational tasks in `brain`'s Tasks page (SQLite), not in vault files.
5. **Over-polishing `about_me.md`.** If you smooth away your natural quirks, refusals, and phrasing, every draft comes back sounding like generic AI prose.
