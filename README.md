<h1 align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="SQL Visualizer logo" /><br />
  SQL Visualizer
</h1>

<p align="center">
  <b>See what your SQL actually does.</b><br />
  A local-first SQL playground that runs real SQLite in the browser and replays supported queries
  as animated, inspectable data-flow graphs.
</p>

<p align="center">
  <a href="https://sql-visualizer-lime.vercel.app"><b>Live demo →</b></a> ·
  <a href="#quick-start">Run locally</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/FEATURES.md">Feature reference</a>
</p>

<p align="center">
  <img alt="1237 unit tests passing" src="https://img.shields.io/badge/unit_tests-1237_passing-2EA043?style=flat-square" />
  <img alt="583 browser QA assertions passing" src="https://img.shields.io/badge/browser_QA-583_passing-2EA043?style=flat-square" />
  <img alt="MIT licensed" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" />
  <img alt="Node.js 22.12 or newer" src="https://img.shields.io/badge/node-%3E%3D22.12-339933?style=flat-square&logo=node.js&logoColor=white" />
</p>

<p align="center">
  <a href="#overview">Overview</a> ·
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#supported-sql">Supported SQL</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#limitations">Limitations</a>
</p>

<p align="center">
  <img src="docs/assets/query-workspace.png" alt="SQL Visualizer query workspace with database explorer, Monaco editor and real SQLite results" width="100%" />
</p>

<p align="center">
  <sub>The Query workspace: independent databases, Monaco, saved queries, history and real SQLite results.</sub>
</p>

---

## Overview

SQL Visualizer is a complete SQL workspace with an educational execution model layered on top.
Write SQL, run it against a real SQLite database compiled to WebAssembly, then switch to the
canvas and watch supported statements move through logical stages.

There is no backend, no account and no telemetry. Database files, history and saved queries stay
in the browser's IndexedDB.

| Learn by seeing | Real results first | Local by design |
|:---|:---|:---|
| Every stage is a node you can inspect, with real row counts and snapshots — including the rows a filter rejected. | SQLite executes the query. The simulator's final output is checked against SQLite instead of invented. | SQLite runs as WebAssembly inside the tab. No query data leaves your machine. |

The visual model is deliberately honest: it is an **educational logical pipeline**, not SQLite's
physical query plan. When a construct cannot be modeled faithfully, the app explains why rather
than guessing.

## Features

### SQL workspace

- **Real SQLite execution** through `sql.js` (WebAssembly) — results are not mocked.
- **Monaco SQL editor** with syntax highlighting, schema-aware autocomplete, formatting and
  `Ctrl/Cmd + Enter` to run.
- **Results, messages and query info** with display types, row counts, timings, statement
  breakdowns and the failing statement index.
- **Multi-statement scripts** with atomic batches and per-statement results.
- **Saved queries and history** persisted in IndexedDB and tagged to the database they belong to.
- **Query / Canvas toggle** with `Ctrl/Cmd + Shift + M`; both workspaces stay mounted, so editor,
  results, zoom, selection and playback survive the switch.

### Database workspace

- **Independent databases**, each with its own SQLite file, schema and metadata.
- **Blank, example and custom-SQL templates**; the University example is created on first launch.
- **Import and export** `.db`, `.sqlite`, `.sqlite3` and `.sql` files; export as SQLite or SQL.
- **Rename, duplicate, reset and delete** without leaving the app.
- **Schema explorer** for tables, columns, keys, indexes and the original `CREATE TABLE` statement.
- **Persistent, local storage** for database bytes, metadata, history and saved queries.

### Visualization and inspection

- **Animated logical pipeline** for sources, joins, filters, grouping, projection, set operations
  and final results.
- **Isolated DML and DDL previews** for supported `INSERT` / `UPDATE` / `DELETE` and table/index
  schema changes. Only a temporary clone executes mutations.
- **Nested query blocks** for non-correlated scalar, `IN` and `EXISTS` subqueries, non-recursive
  CTEs, and every `UNION` / `UNION ALL` / `INTERSECT` / `EXCEPT` branch.
- **Playback controls** for play, pause, previous, next, seek, restart and jump to end at
  `0.5×`, `1×`, `1.5×` or `2×`.
- **Flow and Table views** driven by the same immutable trace and playback position.
- **Branch-aware tracing** that reveals rejected rows, duplicates, groups and compound inputs.
- **Floating Node Inspector** with Overview, Input, Output and Details tabs, real row previews,
  drag, resize, collapse and minimize.
- **Synchronized explanations** with beginner, intermediate and advanced levels, SQLite references
  and knowledge checks.

### Product and accessibility

- **Cinematic homepage** with a theme rail and a direct entrance into the workspace.
- **Nine themes** — Light, Dark, Midnight, Dracula, Nord, Solarized Dark, Glassy, Bloody and
  Cyberpunk — with Monaco themes kept in sync.
- **Reduced motion and reduced effects** support across the homepage, canvas, inspector and
  playback.
- **Responsive layouts** with an overlay sidebar and inspector on narrow screens.
- **Keyboard-accessible controls**, visible focus states and semantic labels.

## Screenshots

<p align="center">
  <img src="docs/assets/canvas-playback.gif" alt="Animated SQL playback moving through FROM, JOIN, WHERE and SELECT stages" width="720" />
</p>

<p align="center">
  <sub><b>Playback</b> — a real <code>SELECT</code> moving through FROM → JOIN → WHERE → SELECT. Rejected rows branch off at the filter.</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/canvas-workspace.png" alt="SQL flow canvas with source tables, join, filter and final result nodes" width="100%" />
      <br />
      <sub><b>Flow canvas</b> — trace-driven nodes and animated data dependencies.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/table-view.png" alt="Synchronized table view showing kept and rejected rows at the WHERE stage" width="100%" />
      <br />
      <sub><b>Table view</b> — row-level transformations at the same playback position.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/node-inspector.png" alt="Floating Node Inspector with real input and output rows" width="100%" />
      <br />
      <sub><b>Node Inspector</b> — real input and output data for the selected stage.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/stage-explanation.png" alt="Documentation sidebar explaining the active SQL stage" width="100%" />
      <br />
      <sub><b>Stage explanations</b> — learning levels, real counts and SQLite references.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/database-manager.png" alt="Database manager with independent SQLite databases" width="100%" />
      <br />
      <sub><b>Database manager</b> — create, rename, duplicate, reset, import and export.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/schema-viewer.png" alt="Schema viewer with columns, keys, indexes and CREATE TABLE SQL" width="100%" />
      <br />
      <sub><b>Schema viewer</b> — columns, keys, indexes and the original DDL.</sub>
    </td>
  </tr>
</table>

## How it works

```mermaid
flowchart TD
    Q[SQL query] --> SQLITE[(SQLite WASM)]
    SQLITE --> RESULT[Real results, messages and query info]

    Q --> PARSER[SQL parser]
    PARSER --> INTERP[Typed AST interpreter]
    INTERP --> CAP[Capability analyzer]
    CAP --> SIM[Logical simulator]
    SIM --> TRACE[Immutable snapshots and event trace]
    SQLITE -. final-result parity .-> TRACE

    TRACE --> GRAPH[Graph builder]
    GRAPH --> FLOW[Flow canvas]
    TRACE --> PLAY[Playback controller]
    PLAY --> FLOW
    PLAY --> TABLE[Table view]
    PLAY --> INSPECT[Node Inspector]
    PLAY --> DOCS[Explanations and knowledge checks]
```

SQLite is always the source of truth. The simulator applies logical stages to real table data,
records immutable snapshots, and validates its final result against SQLite — ordered when
`ORDER BY` fully determines the order, unordered otherwise. DML previews compare real clone rows;
DDL previews read actual post-statement `sqlite_master` and PRAGMA metadata with row-preservation
checks. Unsupported constructs stop visualization with explicit reasons.

## Supported SQL

| Area | Visualizable today |
|:---|:---|
| **SELECT** | Filtering, projection, aliases, wildcards, INNER/LEFT/CROSS joins, grouping, aggregates, `HAVING`, `DISTINCT`, `ORDER BY`, constant `LIMIT` / `OFFSET` and SQLite affinity/collation semantics. |
| **Advanced queries** | Non-correlated scalar, `IN` / `NOT IN` and `EXISTS` / `NOT EXISTS` subqueries; non-recursive CTEs; `UNION`, `UNION ALL`, `INTERSECT` and `EXCEPT` with left-to-right folding. |
| **DML previews** | Single-table `INSERT` (including supported `INSERT … SELECT` and `DEFAULT VALUES`), `UPDATE` and `DELETE`. |
| **DDL previews** | `CREATE TABLE`, `ALTER TABLE` rename/add/drop forms, `DROP TABLE`, and ordinary/UNIQUE/expression/partial `CREATE INDEX` plus `DROP INDEX`. |

Unsupported statements still execute normally through **Run**. The full capability and limitation
matrix lives in [docs/FEATURES.md](docs/FEATURES.md).

<details>
<summary><b>Important limits</b></summary>

- Correlated subqueries, recursive CTEs, derived tables, `RIGHT` / `FULL OUTER JOIN`, window
  functions, `CASE` and non-constant `LIMIT` / `OFFSET` are reported as unsupported for
  visualization.
- `INTERSECT ALL`, `EXCEPT ALL`, `UNION DISTINCT` and `INTERSECT DISTINCT` are rejected explicitly.
- Visualization is capped at 500 rows and 2,000 events; real SQLite output is never truncated.
- DML previews reject targets over 500 rows so a capped table is never presented as fully
  validated.
- Triggers, foreign-key cascade actions, generated-column targets, `WITHOUT ROWID` targets and
  other DML/DDL forms outside the supported classifier are rejected for preview rather than
  approximated.

</details>

## Execution safety

There are two separate paths, and they never mix:

| Path | What executes | Effect on your data |
|:---|:---|:---|
| **Run** | Your statement batch against the active database | **Writable.** INSERT, UPDATE, DELETE and DDL persist as SQLite applies them. |
| **Visualize** | Supported SELECT reads; DML/DDL only on an independent clone | **Never mutates** the active database or its persisted snapshot. |

Before a mutating preview, the active database is serialized into a separate in-memory SQLite
connection. Preview rows, PRAGMA output and catalog metadata come from that clone. The active
database, stored snapshot and selected database are left untouched. If a statement cannot be
previewed faithfully, Visualize refuses with reasons and leaves no partial graph.

## Quick start

**Requirements:** Node.js `>=22.12.0`, npm, and a modern browser with WebAssembly and IndexedDB.

```bash
git clone https://github.com/Student-Abhishekkumar/SQL-Visualizer.git
cd SQL-Visualizer
npm install
npm run dev
```

Open <http://localhost:5173>. The University example database is created on first launch.

### Useful commands

| Command | Purpose |
|:---|:---|
| `npm run dev` | Start the Vite development server with HMR. |
| `npm run build` | Type-check and build production assets into `dist/`. |
| `npm run preview` | Serve the production build locally. |
| `npm test` | Run the full Vitest suite. |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run lint` | Lint with oxlint. |
| `npm run typecheck` | Run the TypeScript project build without emitting. |
| `npm run qa:browser` | Drive headless Chrome through the full browser QA suite. |
| `npm run qa:production` | Smoke-test the built bundle without the dev bridge. |

On Windows PowerShell, start managed browser QA with:

```powershell
$env:QA_MANAGED_SERVER='1'; npm run qa:browser
```

## Verified checks

Current state of this repository:

| Check | Result |
|:---|:---|
| Unit and integration tests | **94 files, 1,237 tests passed** |
| Browser QA | **583/583 assertions passed** in headless Chrome |
| Lint | **0 warnings, 0 errors** |
| Typecheck | **Passed** |
| Production build | **Passed** |
| Production dependencies audit | **0 vulnerabilities** |

Browser QA drives real Chrome over the DevTools Protocol using only Node built-ins — no Playwright
or Cypress dependency. It verifies canvas structure, playback, inspector interactions, preview
database safety (including reloads), viewport behavior and console/network cleanliness. Artifacts
are written to `artifacts/browser-qa/` and are gitignored.

## Architecture

The app is a static React/TypeScript frontend. SQLite runs as WebAssembly inside the tab, and the
layers are separated by typed contracts:

- **`src/application/`** — use cases for query execution, visualization preparation and pure
  playback logic.
- **`src/services/database/`** — SQLite engine, multi-database manager, templates and schema reads.
- **`src/services/sql/`** — statement parsing and SQL formatting.
- **`src/services/visualization/`** — interpreter, capability analyzer, simulator, parity
  comparison, validation pipeline, graph layout and explanations.
- **`src/services/persistence/`** — IndexedDB storage and migration.
- **`src/components/`** — workspace, canvas, inspector, editor, results and shared UI.
- **`src/store/`** — Zustand stores for database, editor, history, UI and playback state.
- **`src/domain/`** — non-UI domain data such as example queries.
- **`scripts/browser-qa/`** — real-browser regression harness.

```text
src/
├─ app/                   App shell, routing, theme provider, Monaco setup
├─ application/           Query execution, visualization preparation, playback
├─ components/            Editor, database, results, visualization, layout, home
├─ domain/                Example query data
├─ services/              Database, SQL, visualization and persistence layers
├─ store/                 Zustand application state
├─ theme/                 Theme registry and Monaco themes
├─ types/                 Shared TypeScript contracts
└─ test/                  Test setup helpers
docs/                     Architecture, features, development guide and assets
public/                   Static assets
scripts/browser-qa/       Browser automation and production smoke tests
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for runtime paths, invariants and the full module
map.

## Deployment

SQL Visualizer is a static Vite app with no backend and no environment variables. It deploys to
Vercel as-is:

1. Import the repository into Vercel.
2. Select **Vite** as the framework preset.
3. Use `npm run build` and output directory `dist`.
4. Deploy.

`vercel.json` ships security headers, a strict Content Security Policy and cache rules. Monaco and
the SQLite WASM asset are bundled locally; no CDN is used at runtime.

Browser storage belongs to the current origin. Clearing site data removes databases, history and
saved queries. Export important databases before clearing browser data or changing domains.

## Limitations

- **Client-only by design.** No account system, cloud sync or server-side database.
- **Browser-managed storage.** Private browsing may reject IndexedDB writes; browsers may evict
  storage under pressure.
- **Single user.** Concurrent editing from multiple tabs is not coordinated.
- **Supported visualization scope.** Unsupported SQL still runs through **Run** but reports
  explicit Visualize reasons. See [docs/FEATURES.md](docs/FEATURES.md).
- **Educational model, not a query planner.** The simulator models logical stages only; it does
  not expose SQLite's physical plan, indexes or bytecode.
- **No trace sharing or recording export.** The canvas can be inspected and captured manually.
- **Guided exercises are not implemented.** Stage explanations and knowledge checks are the
  current learning interactions.
- **Large bundle.** Monaco and sql.js dominate the initial JavaScript payload; Vite reports its
  standard >500 kB chunk warning.

## Documentation

| Document | Contents |
|:---|:---|
| [Architecture](docs/ARCHITECTURE.md) | Runtime paths, simulator guarantees, validation, graph/playback state, inspector geometry and persistence. |
| [Feature reference](docs/FEATURES.md) | Complete feature matrix, supported SQL constructs and known limitations. |
| [Development guide](docs/DEVELOPMENT.md) | Setup, scripts, test strategy, browser QA, conventions and change checklist. |
| [Browser QA harness](scripts/browser-qa/) | CDP driver, regression suite and production smoke test. |
| [Assets](docs/assets/) | Product screenshots and the playback recording. |

## Contributing

Contributions are welcome — especially tests, simulator coverage and accessibility fixes.

1. Fork the repository and create a focused branch.
2. Run `npm install` and `npm test` to confirm the baseline.
3. Make the change and add tests at the appropriate layer.
4. Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`.
5. For canvas, playback or preview-safety changes, also run `QA_MANAGED_SERVER=1 npm run qa:browser`.
6. Open a pull request with a clear description and a screenshot for UI work.

See the [development guide](docs/DEVELOPMENT.md) for architecture rules and the pre-PR checklist.

## License

SQL Visualizer is licensed under the [MIT License](LICENSE).

Copyright © 2026 [Abhishek Kumar](https://github.com/Student-Abhishekkumar).

Third-party libraries, assets, fonts and icons remain under their own licenses.

---

<p align="center">
  <sub>Built with SQLite WASM, Monaco, React and a custom flow canvas. The node editor takes visual cues from Blender.</sub><br />
  <sub><a href="#overview">Back to top ↑</a></sub>
</p>
