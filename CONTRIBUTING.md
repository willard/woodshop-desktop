# Contributing to Woodshop

Thanks for helping. Bug reports, hardware data, templates, help articles, translations of
measurements, and code are all welcome. By taking part you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md).

- **Found a bug?** [Open an issue](https://github.com/willard/woodshop-desktop/issues/new/choose).
  In the app, Settings ▸ Diagnostics ▸ Report a problem fills in your version and system. If you
  can, attach the `.woodshop` file that shows the problem (Export… on the project).
- **Security problem?** Don't open an issue; see [SECURITY.md](SECURITY.md).
- **Bigger change?** Open an issue or a discussion first, so we can agree on the approach before
  you spend time on it. [PLAN.md](PLAN.md) is the roadmap.
- **Looking for something to do?** Issues labelled
  [`good first issue`](https://github.com/willard/woodshop-desktop/labels/good%20first%20issue)
  are small and self-contained.

## Building from source

Prerequisites: stable Rust, the `wasm32-unknown-unknown` target,
[wasm-pack](https://github.com/drager/wasm-pack), Node 24, and the
[Tauri system dependencies](https://tauri.app/start/prerequisites/) for your OS.

```bash
rustup target add wasm32-unknown-unknown
npm ci
npm run wasm           # build the core to WASM for the UI (again after changing crates/woodshop-core)
npm run wasm:viewer    # the same for the exported 3D plan's viewer (its typecheck needs it)
npx tauri dev          # the app, with hot reload
```

`npm run dev` alone serves the UI in a browser against an in-memory mock backend
(`ui/src/test/mockBackend.ts`). It is handy for UI work and is what the browser tests use. Every
new Tauri command needs a mock there too.

**Never develop against your real library.** Point the app (and `--mcp`) at a scratch folder:

```bash
WOODSHOP_DATA_DIR=/tmp/woodshop-scratch npx tauri dev
```

A release build without an updater signing key:

```bash
npx tauri build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

## Before you send a pull request

Run the same checks as CI:

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npm run wasm && npm run wasm:viewer && npm run typecheck && npm run lint && npm run format:check
npm test
npm run test:e2e        # E2E_BROWSER_CHANNEL=chrome uses an installed Chrome instead of downloading Chromium
```

For anything visible, also try it in the real app window (`npx tauri dev`), not only in the
browser tests: some behaviour (native menus, file dialogs, thumbnails) only exists there.

### Ground rules

- **Tests with every change.** Rust changes get Rust tests; UI changes get Vitest tests, and a
  Playwright test when they change a user flow.
- **The spec is a contract.** Changing the design format (`crates/woodshop-core/src/spec/`,
  `resources/spec.schema.json`) means bumping the spec version, adding a migration, and keeping
  old files opening. Ask in an issue first.
- **One implementation.** Domain logic (geometry, linter, cut list, units) lives in
  `woodshop-core` and reaches the UI through WASM. Don't reimplement it in TypeScript.
- **Match the surrounding code:** naming, comment density, 4-space indent; Prettier and rustfmt
  decide formatting.
- **Measurements:** internally everything is decimal inches. Show lengths with the helpers in
  `ui/src/lib/display.ts` so they follow the user's units setting; never hard-code `"` or `mm`.
- **No network calls** without an opt-in setting and an entry in [PRIVACY.md](PRIVACY.md).
- Keep pull requests focused: one change, with a description of what, why, and how you checked it.

### Sign your commits (DCO)

Woodshop uses the [Developer Certificate of Origin](https://developercertificate.org/) instead of
a contributor licence agreement. Add a `Signed-off-by` line to every commit to certify that you
wrote the change, or otherwise have the right to submit it under the project's licence:

```bash
git commit -s -m "Fix the drawer slide clearance"
```

This adds `Signed-off-by: Your Name <you@example.com>` using your git `user.name` and
`user.email`. A check on every pull request makes sure each commit has one. Forgot? Run
`git rebase --signoff main` and force-push your branch.

Contributions are licensed under [GPL-3.0-or-later](LICENSE), the same as the rest of the project.
There is no CLA: your copyright stays yours.

## Contributing data

Some of the most useful contributions need no Rust:

- **Hardware** lives in `resources/hardware.json` (hinges, slides, pulls, casters, fasteners) and
  **templates** in `resources/templates/`, one design file each. Both are plain JSON;
  [`resources/DATA.md`](resources/DATA.md) describes every field and hardware shape, the steps for
  a new template, and the checklist a reviewer goes through. Use dimensions from the
  manufacturer's data sheet and link it in the pull request. `cargo test -p woodshop-core` checks
  the catalog, the gallery text and every template.
- **Help articles** live in `ui/src/help/articles.json`: blocks of headings, paragraphs (with
  `code` and **bold**), lists, notes and screenshots. A screenshot block names a picture taken by
  `npm run help-shots` (`scripts/help-shots/shots.ts`, which sets up each screen on the sample
  nightstand); add a shot there, run it with `ONLY=<name>`, and commit the two `.webp` files it
  writes to `ui/public/help/`. Re-run it when a change alters a screen an article shows.
  The website's docs (`npm run site`, into `site/dist`) are built from the same articles, and
  its plan pages (`plans/<id>.html`, one per template, with the cut list, tools, drawings and a
  3D plan) from the core by `cargo run -p woodshop-export --example site`; `npm run site` runs
  that itself and needs `npm run build:viewer` first.

## Releasing (maintainers)

1. Bump `version` in `src-tauri/tauri.conf.json`, the workspace `Cargo.toml` and `package.json`
   (and `package-lock.json`, `Cargo.lock`), and move the "Unreleased" notes in `CHANGELOG.md`
   under the new version. CI checks they agree (`node scripts/release-notes.mjs <version>`).
   CI also checks the Tauri crates and their npm packages are on the same minor versions
   (`node scripts/check-tauri-versions.mjs`): `tauri build` refuses otherwise, so after a
   `cargo update` or an npm update, move the other side to match.
2. Push a tag like `v0.2.0`. `.github/workflows/release.yml` builds macOS (universal), Windows and
   Linux into a draft GitHub Release with signed updater artifacts and `latest.json`. Its notes
   are the install steps and that version's changelog section, from the same script.
3. Check the draft and publish it (tick "Set as a pre-release" while the app is still settling).
   Installed copies see the update the next time someone checks.

The workflow needs the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. macOS builds are ad-hoc signed until the `APPLE_*` secrets
listed in the workflow exist; then they are signed and notarized automatically.
