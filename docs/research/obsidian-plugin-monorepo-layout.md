# Can an Obsidian plugin live in a monorepo subfolder?

Researched 2026-12-22 against primary sources (Obsidian docs repo, `obsidianmd/obsidian-releases`, the Obsidian 1.15.1 app bundle, BRAT source, GitHub itself, and real plugin repos).

## Answer

**No, not fully.** There is no subpath setting. The directory entry is just `owner/repo`, and the Obsidian app fetches `manifest.json`, `versions.json` and `README.md` from the **root of the default branch** (`raw.githubusercontent.com/<repo>/HEAD/<file>`). Installs and updates download `main.js`, `manifest.json` and `styles.css` from **release assets**, which can be built anywhere in the repo. A **symlinked** root `manifest.json` does **not** work: raw.githubusercontent.com returns the link's target path as text, not the target file.

The source code can live in a subfolder. Only a few small files have to stay at the root. Every listed monorepo plugin we checked (18 of 18) keeps a regular-file `manifest.json` at the root.

**Recommendation for Compass: keep the plugin as the root workspace package and add `packages/core` beside it.** pnpm always includes the root package in a workspace, so nothing in `release.yml`, `version-bump.mjs`, e2e, BRAT or the release docs changes. You only add `pnpm-workspace.yaml` `packages:` and a `workspace:*` dependency. If root clutter is the real annoyance, the cheapest subfolder layout is option B below: move the source to `packages/plugin/` but keep **one** canonical `manifest.json` and `versions.json` at the root rather than a synced copy.

## 1. Files at the repo root vs release assets

| File | Where | Who reads it | Source |
|---|---|---|---|
| `manifest.json` | **root, default branch** | App: plugin detail page and update check. Directory: processes it at HEAD of the default branch | [app bundle](#app-bundle), [Submit your plugin L57](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Plugins/Releasing/Submit%20your%20plugin.md?plain=1#L57), [releases README L21-L22](https://github.com/obsidianmd/obsidian-releases/blob/df5d8c3be4691136840bbcf04da2d3131993b0a5/README.md?plain=1#L21-L22) |
| `versions.json` | **root, default branch** | App, only when the root manifest's `minAppVersion` is newer than the running app | [app bundle](#app-bundle), [releases README L23](https://github.com/obsidianmd/obsidian-releases/blob/df5d8c3be4691136840bbcf04da2d3131993b0a5/README.md?plain=1#L23) |
| `README.md` | **root, default branch** | App detail page. Directory listing excerpt | [app bundle](#app-bundle), [Submit your plugin L21-L23](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Plugins/Releasing/Submit%20your%20plugin.md?plain=1#L21-L23) |
| `LICENSE` | **root** | Submission prerequisite. The scanner takes the license type from GitHub | [Submit your plugin L21-L24](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Plugins/Releasing/Submit%20your%20plugin.md?plain=1#L21-L24) |
| `main.js`, `manifest.json`, `styles.css` | **release assets** (tag = `version`) | App install and update. BRAT | [Submit your plugin L59](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Plugins/Releasing/Submit%20your%20plugin.md?plain=1#L59), [app bundle](#app-bundle), [BRAT](#5-brat) |
| a `build` script in `package.json` | source (root `package.json` presumably) | Directory scanner "build verification". It uses the first of `build`, `build:plugin`, `compile` | [FAQ L70](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Community%20directory/Frequently%20asked%20questions.md?plain=1#L70), [Manage L21](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Community%20directory/Manage%20your%20plugin%20or%20theme.md?plain=1#L21) |

**Unverified:** which directory the scanner runs the build from, and which output path it compares against the release `main.js`. The docs don't say. Listed monorepos pass with a root `build` that delegates to the workspace (for example `pnpm -r build` in [petrify](https://github.com/jo-minjun/petrify/blob/a66d6b9b94296c17107f5c905c10c27f805d5097/package.json)), so delegation appears to be accepted. That is an inference, not a documented guarantee.

<a id="app-bundle"></a>**App bundle evidence.** The source is the Obsidian 1.15.1 `app.asar` (the latest release, [asset `obsidian-1.15.1.asar.gz`](https://github.com/obsidianmd/obsidian-releases/releases/tag/v1.15.1)). The app is closed source; these excerpts come from its minified bundle:

```js
var nT="https://github.com/",IO="https://raw.githubusercontent.com/";
function gr(o,t,e){return IO+o+"/"+(e||"HEAD")+"/"+t}            // raw URL at repo root, ref HEAD
function Xm(o,t,e){return nT+o+"/releases/download/"+t+"/"+e}     // release asset URL
$h="manifest.json"
// update check:  u=gr(h,$h) ... p.id!==l → skip ... f=await _s(h,p)
// detail page:   c=gr(l,$h), d=gr(l,"README.md") ... "Plugin ID mismatch."
// versions:      F1e="versions.json"; ... r=gr(o,F1e)   (only if minAppVersion > app version)
// install:       sr(Xm(o,t,$h)) ...                       (release assets)
```

The only path the app passes to `gr` is a bare filename, so there is no subpath.

## 2. Is there any subpath field or mechanism?

**No.**

- Every one of the 12,014 entries in `community-plugins.json` has exactly the keys `id, name, author, description, repo` ([file @ df5d8c3](https://github.com/obsidianmd/obsidian-releases/blob/df5d8c3be4691136840bbcf04da2d3131993b0a5/community-plugins.json)). The file is now an hourly mirror of `community.obsidian.md/assets/community-plugins.json`. The mirror job validates `repo` against `^[^/[:space:]]+/[^/[:space:]]+$`, so `owner/repo` only, with no path ([mirror-community-json.yml L18, L58-L69](https://github.com/obsidianmd/obsidian-releases/blob/df5d8c3be4691136840bbcf04da2d3131993b0a5/.github/workflows/mirror-community-json.yml#L18-L69)).
- Submission now goes through community.obsidian.md, not a PR to obsidian-releases. The old PR validation bot no longer exists there: `.github/workflows` holds only `mirror-community-json.yml` and `plugin-stat.yml` ([tree](https://github.com/obsidianmd/obsidian-releases/tree/df5d8c3be4691136840bbcf04da2d3131993b0a5/.github/workflows)). The docs say the directory "processes the `manifest.json` at the HEAD of your repository's default branch" ([L57](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Plugins/Releasing/Submit%20your%20plugin.md?plain=1#L57)).
- The only official layout escape hatch is a **private source repository**. A public repo holds the release assets and root files, and the directory's GitHub App reads a separate private repo to verify the build ([Manage L41](https://github.com/obsidianmd/obsidian-developer-docs/blob/22f4ae4b133fef74969695a84827673d6ee1a6e3/en/Community%20directory/Manage%20your%20plugin%20or%20theme.md?plain=1#L41)). That means two repos, which is heavier than any option below.

## 3. Real monorepo examples (all listed in `community-plugins.json`)

We searched GitHub for `packages/**/manifest.json` and cross-referenced the hits with `community-plugins.json`. In all 18 listed repos, the root `manifest.json` is a **regular file** (git mode `100644`, not a `120000` symlink). Examples: hypernovum, data-entry, typedgraph, reliquary-tc, limn, mozak, vaultguard, kmind-palace, petrify, termux-terminal, nectenda, obsidian-mcp, ontoflow, vaultore, courier, docshelf, vertepnyk, publy. We checked eight of them over raw.githubusercontent.com, and in each the root and package versions matched.

| Repo | Approach |
|---|---|
| [tednaleid/limn](https://github.com/tednaleid/limn/blob/65b29bfcd8c7cc56ecf07a575fb575d085f94300/scripts/bump-version.ts) | A bump script writes `version` to both `packages/obsidian/manifest.json` and root `manifest.json`. `versions.json` exists only in the package, and root `versions.json` returns 404, so the `minAppVersion` fallback silently can't work for them. |
| [peter70700/vaultguard-obsidian](https://github.com/peter70700/vaultguard-obsidian/blob/3db7c7f00f779e26dce648fe2019eb5c6d8e1b09/.github/workflows/plugin-release.yml) | A copy of the manifest at the root. The release workflow **fails if root and package manifests differ**, then attaches `packages/plugin/{main.js,manifest.json,styles.css}`. |
| [jo-minjun/petrify](https://github.com/jo-minjun/petrify/blob/a66d6b9b94296c17107f5c905c10c27f805d5097/.github/workflows/release.yml) | Root `build: pnpm -r build`. The release step copies assets out of `packages/obsidian-plugin/`. Root `manifest.json` and `versions.json` are also present; the sync mechanism was not traced (unverified). |
| [suka233/kmind-palace](https://github.com/suka233/kmind-palace/blob/67a1a8327bb8b3d11ba230473d60bb8c3a68d957/package.json) | Root `build` builds the package, then **copies `main.js` and `styles.css` to the root**. |
| [waynevanson/data-entry-obsidian-plugin](https://github.com/waynevanson/data-entry-obsidian-plugin/blob/8e83259a9caa78bac6c9667a50c94ada617b3400/package.json) | Root `version` script delegates to the package's `version-bump.mjs`. semantic-release runs from the package. |

The common pattern is source in `packages/<plugin>/`, plus a **duplicated** root `manifest.json` and `versions.json` kept in sync by a script, with or without a CI check.

## 4. Does a symlinked root `manifest.json` work?

**No.** raw.githubusercontent.com serves the link's text, not the target. We tested it live:

- `vercel/next.js` `readme.md` is a symlink (mode `120000`). `https://raw.githubusercontent.com/vercel/next.js/40c3657a2d2dd64ab172f9f18701205d61f07220/readme.md` returns `200`, 23 bytes, body `packages/next/README.md`.
- `pnpm/pnpm` `pnpm/GEMINI.md` (symlink) at `d9e57c5` returns body `AGENTS.md`.

The REST contents API does resolve the link and returns the file. Obsidian uses raw, though (see the [app bundle](#app-bundle)), so it would receive the string `packages/plugin/manifest.json`, fail `JSON` parsing and show "failed to load manifest". The same applies to a symlinked `README.md`.

## 5. BRAT

For plugins, BRAT never reads repo files. It lists releases through `api.github.com/repos/<repo>/releases` and reads `manifest.json`, `main.js` and `styles.css` **from release assets by name** ([githubUtils.ts L335-L350, L556-L571](https://github.com/TfTHacker/obsidian42-brat/blob/e9484d8f74b3b75ef59e33c9c9db139abaf039af/src/features/githubUtils.ts#L335-L350); [BetaPlugins.ts L140, L293-L297, L376-L379](https://github.com/TfTHacker/obsidian42-brat/blob/e9484d8f74b3b75ef59e33c9c9db139abaf039af/src/features/BetaPlugins.ts#L140)). The "beta manifest" path is now just "include pre-releases". Only BRAT's **theme** code reads `raw.githubusercontent.com/<repo>/HEAD/manifest.json` ([L445](https://github.com/TfTHacker/obsidian42-brat/blob/e9484d8f74b3b75ef59e33c9c9db139abaf039af/src/features/githubUtils.ts#L445)). The repo layout doesn't matter to BRAT as long as the release assets have the right names.

## 6. Layouts for Compass

Current state: the plugin is at the root. [`release.yml`](../../.github/workflows/release.yml) attaches root `main.js manifest.json styles.css`. [`version-bump.mjs`](../../version-bump.mjs) runs from the root `version` script with `tagVersionPrefix: ""`. The e2e support code copies `REPO_ROOT/{main.js,manifest.json,styles.css}` ([`tests/e2e/support/obsidian.ts`](../../tests/e2e/support/obsidian.ts)). The `esbuild.config.mjs` vault copy uses the same three files.

### A. Plugin stays the root package, add `packages/core` (recommended)

- `pnpm-workspace.yaml`: add `packages: ['packages/*']`. pnpm docs: "The root package is always included, even when custom location wildcards are used" ([settings.md L63](https://github.com/pnpm/pnpm.io/blob/c5a55df1900e40db69d377efa85826c23915f2a7/docs/settings.md?plain=1#L63)).
- Root `package.json`: `"@compass/core": "workspace:*"` ([workspaces.md](https://github.com/pnpm/pnpm.io/blob/c5a55df1900e40db69d377efa85826c23915f2a7/docs/workspaces.md?plain=1#L81)). esbuild bundles it into `main.js`.
- **No change** to release.yml, version-bump, e2e, BRAT, the release docs or the scanner `build` script. You might widen the `vitest`, `eslint` and `tsc` globs and the CI test job to cover `packages/core`.
- The downside is the one you already have: plugin config files stay at the root.

### B. Plugin source in `packages/plugin/`, one canonical manifest at the root

- Keep a single `manifest.json` and `versions.json` at the root, with **no copy** in the package, so nothing can drift. Keep `README.md` and `LICENSE` at the root too.
- `packages/plugin/esbuild.config.mjs` writes `main.js` to `packages/plugin/` and, for the vault copy, reads `../../manifest.json`.
- Root `package.json` keeps `version` (so `pnpm version`, its tag and `version-bump.mjs` stay unchanged) and adds `"build": "pnpm --filter <plugin> build"` for the scanner. Do not move `version` into the package: whether `pnpm version` commits and tags from a subfolder was not verified.
- `release.yml`: attest and attach `packages/plugin/main.js`, `packages/plugin/styles.css` and the root `manifest.json`. The `gh release create` arguments may need `#name` labels or a copy into a staging folder so the assets upload as plain `main.js` and `styles.css`. Unverified: asset naming when you pass a path, so test it with a draft release.
- e2e: point `REPO_ROOT`-based `main.js` and `styles.css` lookups at `packages/plugin/` and keep `manifest.json` at the root. Update `run-in-docker.sh` if it copies paths. Move the Stryker, vitest and eslint configs.
- BRAT: no change.
- Cost: medium, a one-time move touching about 8 files. Ongoing cost is low because the manifest has no duplicate.

### C. Duplicate root manifest (the common pattern in the wild)

Same as B, but `packages/plugin/manifest.json` is canonical and the version script copies it to the root. It is strictly worse than B for Compass: it adds a drift risk that needs a CI equality check (as in vaultguard), and limn shows how easily `versions.json` gets forgotten.

### Not viable

- A symlinked root `manifest.json` or `README.md` (§4).
- A subpath in the directory entry (§2).
- A private source repo plus a public release repo works officially, but it means two repos (§2).
