# Projects Multiverse

A visualisation layer for the projects tracked on the command dashboard. It holds **no data of its own**: it reads one JSON file and draws it. Static site, no build step.

- **Desktop:** one interconnected 3D network. Planetary Council (global governance) sits at the centre. Projects are cubes; standalone, self-sufficient ones are triangular pyramids. A single line is parent → child (`part_of`), a double line is siblings (`connects_to`). Every name is always shown; size is set by hand to shape attention. In multiverse mode there is no idle animation: the page draws a frame only when you move, hover or click, so it costs nothing while you read. Wow mode is the slow open from the first commit: a heart, bloom, and the side index. B shows the floor, the beam, and the rings. Click a cube to open it; `←`/`→` step through, `Esc` resets.
- **Mobile (≤ 820px) or no WebGL:** a list in source order with a sticky jump strip.

## Data

`data/projects.json` is a snapshot of the dashboard's data. See [SCHEMA.md](SCHEMA.md) for the fields the map reads. To read live data instead, pass `?src=<url>`. Project urls starting with `/` are prefixed with `?base=<url>`.

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. The corner switches mode without reloading the page. Press W to flip between wow and the workable map. `?view=work` is the workable map, `?view=wow` is the showy one, `?view=list` is the phone list. `?view=3d` still means work. A phone opens the list unless you ask for another mode.

## Live site

https://planetarycouncil.github.io/visualisation-of-projects/ — GitHub Pages deploys
the `claude/happy-babbage-vokr7d` branch on every push. Phones get the list; wider
screens get the 3D map.

## Arranging the 3D map

- **Alt + drag** a project (Option on a Mac): move it in the plane facing you; orbit to move it in depth.
- **Alt + scroll** over a project: bigger / smaller (the border thickens with it).
- **E** opens the editor. There, without Alt: drag to move, scroll to resize, or pick a line tool —
  **parent → child** (drag from parent to child, single line), **sibling** (double line), or **cube / pyramid** (click a project to mark it standalone). To remove a line, click it (it turns white) and press Backspace.
- **text** (in the editor): every relation as plain text, one block per project —
  `parent:`, `child:`, `sibling:`, `standalone: yes/no`. Short names are fine. Write a relation once;
  when you leave the box (or press Ctrl+Enter) it appears on the other project's block too.
  Deleting it from either block removes it. The map updates as you type.

Changes stay in your browser until **discard**. To make them the default for everyone, **copy** the box
and paste it to Claude (or apply it yourself: see the end of [SCHEMA.md](SCHEMA.md)).

## For search engines and AI crawlers

The map is drawn by JavaScript, which most crawlers and AI agents don't run. `tools/build.mjs`
(plain Node, no dependencies) writes the same content as plain files, from `data/projects.json`:

- `index.html`: the project list baked into the page (visible as the list view, and to anyone without
  JavaScript), plus title, description, Open Graph / Twitter cards and JSON-LD structured data
- `llms.txt`: a Markdown summary for language models ([llmstxt.org](https://llmstxt.org) format)
- `sitemap.xml` and `robots.txt`

Published per project: name, tagline, link, status, tags. Not published: `about` and `mars_wrote`.

```
node tools/build.mjs
```

A GitHub Action (`.github/workflows/build.yml`) runs it on every push that changes the data and commits
the result. `og.png` (the share preview) is a screenshot of the wow view, refreshed by hand.
