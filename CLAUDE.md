# CLAUDE.md

Project constraints and conventions for this repo. Read this before making
changes. These decisions were made deliberately; don't undo them without a
good reason and a discussion with the owner.

## Purpose

This is Peter Keppeler's personal site and technical blog. Its job is to be
the canonical public presence: a short bio, links, and a place to publish
long-form technical writing. Text-first. Built to last years without
maintenance. Readable on a slow connection.

## Tech stack (chosen, don't change without discussion)

- **Astro** — static site generator. Markdown content, `.astro` templates.
- **pnpm** — package manager. Version pinned in `package.json` (resolved
  by Corepack locally, `pnpm/action-setup` in CI).
- **Shiki** — syntax highlighting (bundled with Astro, build-time, no client JS).
- **@astrojs/rss** and **@astrojs/sitemap** — official integrations only.
- **Cloudflare Workers Static Assets** — hosting. Deployed via
  [Wrangler](https://developers.cloudflare.com/workers/wrangler/) from a
  GitHub Actions workflow (`.github/workflows/deploy.yml`).
- **One hand-written `global.css`**. No Tailwind, no CSS framework, no
  component library.

## Hard rules (don't break these)

### Zero client-side JavaScript by default

Pages ship no `<script>` except the Markdown Viewer at `/tools/viewer/` and
guide episode pages (the prompt copy button). `scripts/check-no-scripts.mjs`
enforces this: `pnpm build` runs it after `astro build`, locally and in CI, and
fails naming the page. Extending the allowlist needs owner sign-off. This is a
text site; the browser's job is to render HTML and stop.

### No themes, no CSS frameworks

Do not install Tailwind, DaisyUI, UnoCSS, Bootstrap, Pico, or any other CSS
framework or utility-class library. Do not install an Astro theme. The site's
distinctiveness comes from hand-written CSS and hand-written `.astro`
templates. There is exactly one CSS file (`src/styles/global.css`) and it
stays that way unless there's a compelling reason to split it.

### No design flourishes without sign-off

The user is in charge of the site's look and feel. Do not add design
flourishes unilaterally — not because flourishes are forbidden, but because
the user wants to be in the loop on aesthetic decisions. If you think a
visual element would improve the site, propose it and wait for an explicit
yes before implementing it. This includes (non-exhaustively) animations,
page transitions, scroll effects, progress bars, reading-time estimates,
related-posts widgets, share buttons, comments, view counts, social-embed
cards, custom cursors, and parallax anything.

Things the user has literally said no to — do not propose these again
without a compelling new reason:

- Dark-mode toggles
- Hamburger menus
- Tailwind or any CSS framework
- Client-side JavaScript on default pages
- Analytics, cookies, or tracking
- Web fonts / external font loading
- Templates that look like every other developer blog

### No cookies or client-side tracking

The site does not set cookies. It does not load any third-party scripts,
fonts, or resources. It does not ship any JavaScript to visitors for
tracking or analytics.

Cloudflare server-side Web Analytics is enabled. It counts aggregate page
views from the CDN request logs Cloudflare already keeps to serve the
site. No cookies. No client-side JavaScript. No personal data collection.
If you change this setup, keep those three properties intact: no cookies,
no client JS, no personal data. Do not add any other analytics tool.

### Content portability

Posts are the canonical data; the generator is a swappable implementation.
Keep posts portable across markdown-based static site generators:

- **Only standard markdown in post bodies.** No Astro-specific `.mdx`
  components embedded in posts. No shortcodes. No JSX inside markdown. If a
  post needs something markdown can't express, write raw HTML in the markdown
  file — every SSG passes raw HTML through.
- Frontmatter fields (`title`, `description`, `pubDate`, `updatedDate`,
  `draft`, `authorship`) are the stable interface. Don't add generator-specific
  frontmatter fields to posts without updating `src/content.config.ts` and
  thinking about whether the new field is portable. `authorship` is required
  and must be either `human` or `ai-drafted`; it drives the badge rendered
  at the top of each post.
- Do not put logic in `src/content/`. It's data, not code.

## Security / supply chain hygiene

### Package manager

- **pnpm only.** Do not add `package-lock.json`, `yarn.lock`, or `bun.lockb`.
- pnpm version is pinned via the `packageManager` field in `package.json`.
  Local development resolves the pin through
  [Corepack](https://nodejs.org/api/corepack.html) (bundled with Node); CI
  uses [`pnpm/action-setup`](https://github.com/pnpm/action-setup), which
  reads the same field. Both paths land on exactly the pinned version.
- **Lockfile (`pnpm-lock.yaml`) is committed** and is the source of truth.
  Review lockfile diffs in PRs that wait for a human (majors, your own
  changes) — large unexplained changes are a red flag.
- **Always install with `pnpm install --frozen-lockfile`** locally and in CI.
  Never use plain `pnpm install` in automated contexts. Plain `pnpm install`
  is only acceptable when deliberately adding or updating a dependency.
- The 7-day dependency cooldown lives in `pnpm-workspace.yaml`. For a
  security fix younger than 7 days, add the package to
  `minimumReleaseAgeExclude` (`pnpm audit --fix` does this); for a
  trust-policy false alarm, add it to `trustPolicyExclude`. Both with a
  reason, and both the owner's decision.

### Security headers

Security headers, the CSP included, live in `public/_headers`; `pnpm build`
fails a page the CSP would block.

### Lifecycle scripts

- `pnpm-workspace.yaml` holds the `allowBuilds` map (pnpm 11+). Every
  dependency with a build script gets an explicit `true` or `false`, and the
  install fails (`ERR_PNPM_IGNORED_BUILDS`) on any it does not list. Keep the
  `true` entries as few as possible. Lifecycle scripts (install/postinstall)
  are the most common supply-chain attack vector.
- If an install fails because a package wants to run scripts, investigate
  before allowing it:
  1. Check what the script does (read the package source).
  2. Check if there's a way to use the package without the script; if so,
     set it to `false`.
  3. Only set it to `true` if the script is necessary and understood.
- Every entry carries a brief comment next to it explaining the decision.

### Dependency updates

- **Renovate opens grouped PRs** (see `renovate.json`; policy lives in the
  shared `pkeppeler/renovate` preset). Minor and patch updates arrive in one
  PR, and lockfile maintenance runs weekly.
- **Renovate automerges non-major updates.** Minor, patch, pin and digest
  updates, lockfile maintenance, and non-major security fixes merge once
  the required CI checks pass. Renovate merges through its bypass on the
  `reviews` ruleset; `ci-and-history` still binds it. Before changing this,
  read [dotfiles ADR 0020](https://github.com/pkeppeler/dotfiles/blob/main/docs/adr/0020-renovate-automerges-non-major-through-a-reviews-bypass.md)
  (private repo; use `gh`).
- **Majors wait for a human review**, security majors included. Each
  major bump gets its own PR.
- When reviewing a major Renovate PR: read the changelogs of bumped packages,
  skim the lockfile diff for anything unexpected (new transitive deps,
  packages from unfamiliar authors), and run `pnpm build` locally before
  merging.

### Deliberate dependencies

Every dependency should earn its keep, whether it's an npm package or
a GitHub Action. The goal is _deliberate_ dependencies, not _minimal_
dependencies — don't reinvent something mature for a non-trivial
problem, but don't add a supplier for a five-line problem either.
Before adding one, walk through these questions:

1. **Is it a well-defined, non-trivial problem** that a mature
   implementation solves better than you could (markdown parsing,
   RSS/XML generation, cryptography, image processing, sticky PR
   comments, deploying to a vendor, installing a toolchain)? If
   yes, take it.
2. **Is it a tiny one-off** you could write in ~20 lines? If yes,
   write the 20 lines. Don't pull in `left-pad`. Hand-rolled inline
   `github-script` for a solved GHA pattern is the same anti-pattern
   as rewriting markdown parsing.
3. **Is it first-party to something you already depend on**
   (`@astrojs/*` for Astro, `cloudflare/wrangler-action` for Wrangler,
   `pnpm/action-setup` for pnpm)? Trust is largely inherited from the
   parent. Prefer these over third-party equivalents.
4. **Is it a random community supplier** with a handful of stars,
   one maintainer, and no recent commits? High supply-chain risk
   regardless of size. Avoid, or vendor the relevant code into the
   repo. Ecosystem-canonical community actions (e.g.
   `marocchino/sticky-pull-request-comment`) clear the bar only if
   adoption and maintenance are broad.
5. **How much transitive fanout** does it bring? A package with 3
   deps is very different from one with 300. Check `pnpm why <pkg>`
   or read an action's bundled source before trusting it.
6. **Is there a zero-dep alternative** in the Node standard library,
   modern JS, or `actions/*` (`Intl.DateTimeFormat`, `crypto`, `url`,
   `path`, `fetch`, `Date`, `URL`)? If yes, prefer it.

Do not install anything "for later." Add dependencies the day you
actually use them, not the day you think you might.

**Pinning and review.** npm: lockfile (`pnpm-lock.yaml`) is committed;
review diffs for unexpected transitive dependencies on major bumps and
your own changes. GitHub Actions: non-`actions/*` actions must be pinned
by full commit SHA with a version-tag comment (`uses: foo/bar@<sha> # v1.2.3`);
Renovate's `github-actions` manager tracks and bumps the pins. This defeats
the tj-actions/changed-files class of attack where a maintainer
re-points a tag at malicious code.

### Node version

- Pinned to Node 24.x via three mechanisms working together:
  - `engines.node` in `package.json` (enforced by `engine-strict=true`)
  - `.nvmrc` (for local version managers and CI)
  - `packageManager` field (pins pnpm version)
- Bumping Node means updating all three in the same commit.

## Style and UX rules

- **Typography-first.** The site is optimized for reading prose and code.
- **Max content width is constrained** (`--measure` in `global.css`). Do not
  make lines longer. Long line lengths are bad for reading.
- **Mobile-first responsive via one `@media` query.** Do not add more
  breakpoints unless genuinely necessary.
- **Serif font for body text, monospace for code and nav.** Charter with
  system serif fallbacks. Do not pull in web fonts — no external requests.
- **Minimal color palette.** The CSS variables at the top of `global.css`
  are the full palette. Don't introduce new colors outside them.

## Build and deploy

- `pnpm dev` — dev server with hot reload at <http://localhost:4321>
- `pnpm build` — static build to `dist/`
- `pnpm preview` — preview built output
- `.github/workflows/deploy.yml` builds the site and deploys to Cloudflare
  Workers on push to `main`, via `cloudflare/wrangler-action`. Output:
  `dist/` (served as Static Assets). Pull requests upload a preview version
  and update a sticky comment on the PR with the per-version preview URL;
  each new commit points the comment at its own version. Requires
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repo secrets.

## When in doubt

Prefer less. Fewer dependencies, fewer lines, fewer features, fewer files.
The user is a backend/infra engineer who values simplicity and correctness
over cleverness. If a change adds complexity without clearly earning its
keep, don't make the change.

## Adding an installable (PWA) tool

The site uses a single auto-generated service worker (@vite-pwa/astro)
plus per-tool manifests. Installability is opt-in per tool. The
service worker is only registered on pages that opt in, so blog and
homepage visitors never see any install prompt (not even Chrome's
fallback "install this site" option) and ship zero client-side JS.

The SW is built to `/tools/sw.js` with browser scope `/tools/`
(see `astro.config.mjs`). Browser scope is the enforcement: the SW
physically cannot intercept requests outside `/tools/`, so the
homepage and blog stay SW-free even for visitors who previously
installed a tool. Do not move the SW back to the site root; doing
so would silently make every page SW-controlled and re-introduce
stale-content bugs on the homepage.

`public/sw.js` is a self-destroying migration shim left over from
the period when the SW was at site root. It unregisters itself and
clears caches on first activation. Once you're confident every prior
visitor has loaded the site at least once, delete it.

To add a new installable tool:

1. Create the page: `src/pages/tools/<slug>.astro` (flat, single-file;
   do not create a subdirectory).
2. Create the manifest: `public/tools/<slug>/manifest.webmanifest` with
   `start_url` and `scope` both set to `/tools/<slug>/`.
3. Generate icons: `pnpm run icons -- <slug>` (uses
   scripts/generate-tool-icons.mjs to produce 192, 512, and
   512-maskable PNGs from favicon.svg; pass a custom SVG path as
   the second arg if needed).
4. Link the manifest and the service-worker registration script in
   the tool's page head, via the BaseLayout named `head` slot, hide the
   nav in standalone mode from the page's own `<style>`, and give the
   page a rule in `public/_headers` like the viewer's:
     <link slot="head" rel="manifest" href="/tools/<slug>/manifest.webmanifest">
     <script slot="head" is:inline src="/registerSW.js"></script>
     <style>
       @media (display-mode: standalone) {
         :global(body header nav) { display: none; }
       }
     </style>
5. Build and verify in Chrome DevTools > Application that the page
   is installable and works offline after first load.

To add a non-installable tool, do only step 1. It stays pure static
HTML with no service worker and no install affordance.

The top nav is hidden inside installed PWAs via a per-tool
`@media (display-mode: standalone)` rule in the tool's page (step 4).
Installed tools feel self-contained; regular browser tabs are
unaffected. The rule is intentionally per-tool rather than in
global.css because Chrome on Android offers "universal install" on
any page via the three-dot menu — if the rule were global, a user
who installed the homepage as a shortcut would lose the nav in that
standalone window too. Keep the rule scoped to pages that actually
opt in to being PWAs.

Do not add a root-level manifest. Do not link any manifest or the
register script from shared layouts. Either would make non-tool
pages installable (Chrome offers a fallback install for any page
with a service worker), which is not the intent.
