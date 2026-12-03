# ddo-gear-planner

**[DDO Gear Planner](https://ddo-gear-planner.com)** (formerly ddo-gear-planner.netlify.app) is a free web app
for planning gear in *Dungeons & Dragons Online*. Tell it what your build needs and it suggests and compares items,
crafting, augments, filigrees and set bonuses for every slot, marks what you already own from a Trove export, and
turns the plan into a shopping list of where everything drops - one you can share with friends, live. Builds share
as short links. Game data is rebuilt nightly from [DDO Wiki](https://ddowiki.com).

* [About](https://ddo-gear-planner.com/about.html): everything it does, feature by feature
* [What's new](https://ddo-gear-planner.com/whats-new.html): the changelog

![The planner: build goals beside the equipment grid](site/src/screenshots/planner.webp)

## Contributing
[CLAUDE.md](CLAUDE.md) is the guide to working in this repo - the checks a change
must pass, and the non-obvious rules that have caused real bugs - for people as much as for agents. A change players
will notice also adds an entry to [`site/src/whats-new.html`](site/src/whats-new.html).

## Setup
You need [Node.js](https://nodejs.org) 20 or later (CI uses 24). From `site/`:

```sh
npm install
npm start          # the planner at http://localhost:4200
npm run admin:start  # the admin tool at http://localhost:4201 (optional)
```

Use the npm scripts, or `npx ng ...`, rather than a globally installed Angular CLI: they run the version the
project pins. The workspace has two projects, `site` and `admin`, so a bare `ng serve` depends on which one
the CLI picks.

The dev server talks to the live API (`api.ddo-gear-planner.com`) for saved builds, short links and sign-in.
To work on the API itself, run the Cloudflare Worker locally from `worker/` (`npm install`, then `npm run dev`)
and point `apiBaseUrl` in `site/src/environments/environment.ts` at `http://localhost:8787`. `worker/SETUP.md`
covers the one-time Cloudflare and Auth0 setup.

Before sending a change, run the checks in [CLAUDE.md](CLAUDE.md#verifying-a-change): tests, lint, and both builds.

## Build the data
The latest data is included in the repo, along with the wiki pages it was built from (`wiki-snapshot/`). You only
need Python to change the parsers in `data-builder/`. With Python 3 (CI uses 3.14):

```sh
pip install -r data-builder/requirements.txt
python -m playwright install chromium   # only for downloading wiki pages
```

If you change a parser, rebuild from the committed pages and commit `data/` with your change: from `data-builder/`,
run `python build.py --offline` (or `winpty python build.py --offline` in Git Bash).

To download the current wiki pages instead, run `python build.py --clear-snapshot`. The nightly Data Auto Updater does
this, so you rarely need to.

## License
* **Code** is licensed under the [MIT License](LICENSE).
* **Game data** in [`data/`](data/) is derived from [DDO Wiki](https://ddowiki.com) and is licensed under [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/), the same license as the wiki. See [`data/LICENSE`](data/LICENSE).

If you build on this project or reuse its data, a link back to [ddo-gear-planner.com](https://ddo-gear-planner.com) or [this repository](https://github.com/illusionistpm/ddo-gear-planner) is appreciated, though not required.
