# Cthulhu's Locker

AI maintenance and decision layer for complex systems: ships, bases, spacecraft and critical infrastructure. It cleans maintenance data, labels it, retrieves the right knowledge, recommends the action and keeps a person accountable.

Domain: `cthulhu.locker`

> Prototype. Ships, sensors, parts, vendors, contracts, cyber events and people are sample data. CVN-78 and CVN-79 issues are summarised from public reporting (U.S. Navy, GAO, USNI News) and the CVN 78 Selected Acquisition Report (Dec 2019). Procedure steps are illustrative, not from real technical manuals. Unclassified.

## What's here

| Path | What it is |
| --- | --- |
| `app/index.html` | The web app prototype: the page, its styles and most of its code. |
| `app/codes.js` | The Codes and specs library, the first section split out of the page. A plain ES module with no build step. Browsers cache scripts for a week, so raise `?v=` on its import in `app/index.html` when it changes. |
| `site/index.html` | Marketing website: a scroll-driven 3D journey through the ship, then the product sections. |
| `site/journey/` | The journey's 3D scene and camera route (`journey.js`, on the pinned three.js in `app/vendor/`) and one still per stop (`0.webp` to `6.webp`), shown for reduced motion, data saver or no WebGL. Browsers cache scripts for a week, so raise `?v=` in `site/index.html` when `journey.js` changes. |
| `site/img/` | Screenshots of the app used on the website (WebP). |

Both pages are static. `web.js` serves the website at `/` and the app at `/app/` (this is what runs on Railway):

```bash
npm start              # http://localhost:8080 and http://localhost:8080/app/
```

`npm run check` runs what CI runs on every pull request (Node 22+ and Chrome, no install step): a syntax check of the inline scripts and Node entry points, then a headless Chrome load of `/` and `/app/` that fails on page errors.

The 3D views use three.js r128 and sign-in uses supabase-js, both served from pinned copies in `app/vendor/` (see its README). If WebGL is unavailable the app falls back to a 2D schematic and the site to a still image.

## App modules

- **Bridge**: digital twin of CVN-78 with a built compartment for each ticket (laundry and berthing, VCHT tanks, weapons elevator trunk, AAG and EMALS machinery, JP-5 pump room, main machinery, switchboards, PAWDS and LOX, radar equipment, elevator hydraulics, F-35C blast deflector) shown when you select or zoom into it; in a shipyard scene. Physical, cutaway, X-ray, thermal and logistics modes; deck-level browser; tour stops; click any system for status, live sensors, actions, reports and records. Class performance baseline and ownership cost from the SAR.
- **Ship systems**: CVN-78, CVN-79 and notional DDG-X / FFG-X systems with subsystems, sensors, supply position, contracts, history and program data.
- **Condition monitoring**: simulated IoT telemetry with predictive, condition-based, preventive and sensor-health recommendations, evidence, deferral risk and prescriptive plans.
- **Associate**: guided diagnostics and sourced answers, adapted to apprentice, journeyman or master.
- **Procedures**: step-by-step guided repairs with warnings, tools, parts and fleet tips.
- **Contracts**: each contract opens into its file: PIID and solicitation, awarding agency and office, contracting officer and COR, contractor (CAGE, UEI), type, value, period of performance, NAICS/PSC, appropriation, statement of work, CLINs, CDRLs (DD 1423), monthly progress and funds reports, and modifications.
- **Records**: every maintenance record expands into a full 3-M style record (JCN, UIC and work center, EIC, level, when-discovered and action-taken codes, man-hours, MRC, parts, evidence, sign-offs, related work).
- **Maintenance**: an outstanding-actions queue showing who owns every open item (tasks, routing approvals, contract actions, cyber patches, CORN reviews, training), filterable by person, with reassignment; plus the work list across strategies with maintenance level (O, I, D), performing activity, JCN and assignee.
- **Training**: required qualifications, PQS (3-M 301/302/305), annual requirements and OEM courses per person, a crew training matrix, and gaps where the assigned person lacks a current qualification for the system, with reassign or schedule actions.
- **Work requests**: OPNAV 4790/2K work candidates (UIC, WC, JSN, JCN, EIC, APL, CASREP, parts, attachments) and SHIPALT requests (Title K, K-P, D, F, TEMPALT, OPALT, AER) with their routing chains.
- **Supply chain**: ship, homeport and contract pipeline per part.
- **Contracts**: requirement → market research → RFP → bids → evaluation → award → performance → closeout, with system, subsystem and mission impact.
- **Work packages**: PIA package growth, A-minus availability timeline and change order requests (CORNs).
- **Knowledge vault**: document ingest, log cleaning and labelling with reviewer feedback, tribal knowledge.
- **Solution map**: how the app addresses six shared problems in maintenance AI.
- **Integrations**: simulated connections to Ships' 3-M, OMMS-NG/SNAP, SKED, VSB, OARS, RMAIS, NMD, NMMES, SMIP, NDE, CDMD-OA, TAMS, MFOM, CASREP, VAMOSC and more, via MCP, REST/OData or batch exchange; Locker MCP tool and REST endpoint catalog.
- **Edge & sync**: offline-first sync, autonomy and approval levels, C6ISR cyber patching and software versions, cyber events.

Controls: the twin supports drag, pan, zoom, double-click to fly to a point, WASD/arrows, Q/E orbit, +/− zoom, 1–5 view modes and R to reset. Across the app: Ctrl+K or / to search with arrow-key results, g then a letter to jump between sections, ? for the shortcut list.

App state is kept in the browser's `localStorage` (key `cthulhuos.v8`).

## Backend

- **Database and sign-in:** Supabase project `cthulhu-locker` (us-east-1). Schema, row-level security and audit triggers are in `supabase/migrations/`, sample data in `supabase/seed/`. In the app, select the user chip (top right) to sign in; task owners, task status and training records then save to the shared database and update live.
- **API and MCP:** `server/` runs on Railway at `https://api-production-c060a1dc.up.railway.app` (REST under `/api/v1`, MCP at `/mcp`). It deploys from this branch on every push. See `server/README.md`.

## Next steps

- Move the rest of the app's sample data (work requests, contracts, integrations, sensors) onto the database.
- Keep splitting `app/index.html` into modules, one section at a time (Codes and specs is done).
- Real Navy data (CUI and above) requires an accredited environment (DoD IL4/IL5 or higher); the commercial stack above is for sample data only.
