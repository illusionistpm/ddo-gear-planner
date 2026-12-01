# Demo links

Links in a PR description that open the PR's Netlify deploy preview in the
state a change is about, so a reviewer can try it without building anything.
The how and the why are in CLAUDE.md ("Demo links in PRs"); this is the checker.

```sh
cd site && npm run build                     # or ng build --configuration production
cd .. && node tools/demo-links/check.js --serve site/dist/site/browser \
  '/?Helm=Dinosaur%20Bone%20Helmet&tracked=Constitution#crafting' \
  '/?Helm=Dinosaur%20Bone%20Helmet#shopping-list'
```

Each link opens in a fresh browser context, as a reviewer arrives: nothing in
localStorage. It prints where each landed, names any item the link asks for
that didn't make it into the build (the app drops a name it doesn't know,
silently), reports page errors, and saves a screenshot of each to
`demo-link-shots/` (`--out` to change). It exits non-zero on a dropped item or
an error. `--base <url>` checks a running site instead, a deploy preview
included where the network allows it.

It needs Node's `playwright` package with a Chromium. Claude Code's cloud
sessions have both preinstalled; elsewhere, `npm i -g playwright` and
`npx playwright install chromium`.
