# byc-web — agent workflow

This repository is a personal portfolio website with a public React site, a browser-based admin dashboard, and a local Express API for content editing.

<!-- shape:dev-workflow start -->
## Dev workflow

Use the **shape / nav** workflow. Resolve the selected project Home through the
machine-local workspace connection registry before reading or writing maintenance
records. Tasks own progress, acceptance checks, verification and next actions;
retained docs own decisions and their reasons. Keep working records in that selected Home. Leave existing visual-source HTML,
fonts and media in place unless their migration is explicitly requested. Product code, tests, runtime assets
and contributor-facing documentation stay in this repository.

- `shape-view` reads current work; `shape-add` saves ideas or decided tasks.
- `shape-tend` maintains connections and reconciles project records.
- `shape-next` advances already-authorized ready work; `nav-do` implements it.
- `nav-audit` reviews architecture.

Do not recreate a local blueprint board, plans tree or parallel handoff.
Before implementation, synchronize the selected Home and inspect the actual code
checkout, relevant remote changes and CI; preserve local edits.

**Communication:** converse in Traditional Chinese (Taiwanese phrasing), plain and
direct; keep code, identifiers and commit messages in English.
<!-- shape:dev-workflow end -->

## Local commands

- `npm run dev` — public site at `http://localhost:3000`.
- `npm run admin` — admin dashboard at `http://localhost:3001` and local API at `http://localhost:3002`.
- `npm run build` — build the public site and admin dashboard.

Use the existing npm/Vite setup unless a documented decision changes it.

## Style contract

The visual language is documented in [`docs/core/site-style.md`](docs/core/site-style.md). Treat it as the review checklist for new pages, components, and visual refactors.
