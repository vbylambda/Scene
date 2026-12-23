# Scene

A website about Bristol’s nightlife venues. Each venue has a page of writing with its facts and figures alongside.

## Editing

Do it on the site itself: follow **Owner sign-in** at the bottom of any page. The first time, it walks you through making a GitHub key. After that, every page has an **Edit this page** button. Saving makes a commit here, and the public site updates a minute or two later. Only people with write access to this repository can save.

Everything can also be edited here on GitHub:

| What | Where |
| --- | --- |
| A venue’s writing | `venues/<venue>/writing.md` |
| A venue’s facts | `venues/<venue>/facts.json` |
| Notes to write from, not shown on the site | `venues/<venue>/notes.md` |
| Home and About text | `pages/` |
| Site name, headline, and the headings and prompts that every venue and the About page start with | `site.json` |
| How similar and nearby venues are picked | `src/similar.js` |
| The figures on the Numbers page | `src/figures.js` |
| The list of possible facts | `src/schema.js` |
| The streets on the map | `tools/make-map.py`, which redraws `src/assets/map.json` |
| Colours and type | `src/assets/style.css` |

In `writing.md`, text under a `## Heading` becomes a section. A heading with nothing under it stays off the public page.

## Publishing

Every push to `main` is tested, built and published by `.github/workflows/pages.yml`. GitHub Pages has to be switched on once: **Settings → Pages → Source → GitHub Actions**.

## Running it on your own computer

Needs Node 22 or newer, and nothing to install.

```
npm run preview    # http://localhost:4000/
npm test
```

The site uses [marked](https://github.com/markedjs/marked) (MIT licence, in `src/vendor`), [MapLibre](https://maplibre.org/) for the map (BSD licence, same folder), and the Archivo and Source Serif fonts (SIL Open Font Licence, in `src/assets/fonts`).

The streets on the map come from [OpenStreetMap](https://www.openstreetmap.org/copyright) (Open Database Licence) through the [Overture Maps Foundation](https://overturemaps.org/). Their credit has to stay under the map.
