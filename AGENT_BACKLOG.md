# Agent backlog

Work queue for the nightly improvement agent. Each night the agent takes the top unchecked item that no open `agent/` pull request already covers, makes one focused change on an `agent/YYYY-MM-DD-topic` branch, and opens a draft PR into `prototype-v1`. The PR ticks its item here.

Jesse owns this list: reorder, add or remove items at any time. Items are worked top to bottom.

Rules the agent follows: never pushes to `prototype-v1` or `main`, never merges, never touches the live Supabase project, Railway, Vercel, DNS or secrets. Schema changes ship only as new migration files for Jesse to apply. Data stays notional and unclassified, from public sources only (Navy, GAO, USNI, SAR), cited.

## Queue

- [x] Create this backlog.
- [ ] **CI check (GitHub Actions).** Syntax-check the inline scripts in `app/index.html` and `site/index.html` and `server/index.js`, and run a headless Chrome smoke test that loads `/` and `/app/` from `node web.js` with no page errors.
- [ ] **Vendor pinned front-end libraries.** Commit pinned copies of three.js r128 + OrbitControls and supabase-js (exact version) into the repo and load them locally instead of from cdnjs / jsDelivr (today: `app/index.html` loads three.js, OrbitControls and `@supabase/supabase-js@2` from CDNs; `site/index.html` loads three.js from cdnjs).
- [x] **Remove unused screenshots.** Delete `site/shots/*.png`; nothing references them (the site uses `site/img/`).
- [ ] **Safer sign-up default role.** New sign-ups default to role `maintainer` instead of `supervisor`. Add a NEW migration file only; Jesse applies it.
- [x] **Upgrade zod in `server/`.** Move past GHSA-mrhx-c7xc-m3w5 (>= 4.6.6; currently `^3.25.76`) and adapt the schemas to the zod 4 API.
- [x] **Twin 2D fallback labels.** Fix overlapping labels in the 2D schematic fallback of the twin (shown when WebGL is unavailable).
- [ ] **Split `app/index.html` into modules.** One section per PR (for example: twin, contracts, records, work requests), loaded as plain ES modules with no build step. Tick this when the last section is out.
  - [x] Codes and specs library (`app/codes.js`)
  - [ ] Training and qualifications
  - [ ] Contract file
  - [ ] Maintenance records
  - [ ] Cyber patching and software versions
  - [ ] Integrations
  - [ ] Work requests (after #12 merges, which edits it)
  - [ ] Digital twin (after #2 merges, which edits it)
- [ ] **Move sample data into seed.** Move remaining hard-coded sample data (work requests, contracts, integrations, sensors) out of `app/index.html` into `supabase/seed` as new seed data.
- [ ] **Ongoing polish.** Graphics polish for the 3D twin and the site, richer notional content (public sources, cited), accessibility (keyboard paths, labels, contrast).
