# Data contract

The map reads one JSON document. The dashboard is the source of truth; this repo only draws it.

```json
{
  "hq": "Planetary Council",
  "projects": [
    {
      "name": "BaseX",
      "tagline": "A new definition of value — triple bottom line",
      "url": "/basex",
      "status": "active",
      "cluster": "governance",
      "tags": ["governance", "climate"],
      "part_of": ["Planetary Council"],
      "connects_to": ["Independent Tribunal"]
    }
  ]
}
```

| Field | Required | How the map uses it |
| --- | --- | --- |
| `hq` | yes | Name of the project drawn at the centre. |
| `projects[]` order | yes | Priority. First = most important: bigger cube, top of the mobile list. |
| `name` | yes | Label, and the key that `part_of` / `connects_to` refer to. Must be unique. |
| `tagline` | yes | The one line shown when a project is opened. |
| `url` | no | The "Enter" button (hidden when empty). A leading `/` is prefixed with `?base=`. |
| `status` | yes | `active` (green), `back-burner` (yellow), `discontinued` (red) or `finished` (purple). Colours the project in wow mode; shown as text in the panel. |
| `cluster` | no | Projects with the same cluster are pulled together when auto-placed. Not drawn. Current clusters: `governance`, `art`, `mars`. |
| `tags` | no | Shared tags pull projects slightly together. |
| `part_of` | no | Parent projects ("this is part of that"). Drawn as a single line. |
| `connects_to` | no | Siblings. Drawn as a double line, either direction. Not every sibling needs one. A pair with both a parent and a sibling link shows the parent line. |
| `standalone` | no | `true` = self-sufficient, no external dependencies. Drawn as a triangular pyramid instead of a cube. |
| `hidden` | no | `true` = stay in the file, stay off the map, the list, and the tag chips. |
| `about` | no | Longer description (AI-polished). Not displayed. |
| `mars_wrote` | no | Mars’s own words, kept verbatim and never rewritten. Not displayed. |

A new project needs nothing more than an entry in `projects`; the layout places it automatically.

## Layout (this repo's own file)

`data/layout.json` holds only how the map looks, not project data: each project's 3D position and size (size 1 = default; bigger means a bigger cube and thicker border). Projects missing from it are auto-placed.

```json
{ "Planetary Council": { "pos": [0, 0, 0], "size": 1.5 } }
```

The in-page editor (press `E`) exports `layout`, `part_of`, `connects_to` and `standalone` together. `layout` goes into `data/layout.json`; the rest go into the project data (and the dashboard).

### Wow mode: sizes, statuses and group shapes

The wow editor (press **E**) exports:

```json
{
  "layout": { "Name": { "pos": [x, y, z], "size": 1.4 } },
  "status": { "Name": "back-burner" },
  "groups": [
    { "shape": "sphere", "center": [x, y, z], "radius": 6, "angle": 0, "members": ["A", "B"] },
    { "shape": "cigar", "center": [x, y, z], "radius": 4, "length": 18, "angle": 0.6, "members": ["C", "D"] }
  ]
}
```

`layout` goes into `data/layout.json`. `status` changes go into `projects.json` (and the dashboard).
`groups` go into `data/layout.json` under the key `"_groups"`. A shape is free-standing: drawn, moved,
sized and turned on its own. `angle` turns it within the map (radians); `members` lists the projects whose
centre is inside it when exported (for reading; the shape's geometry decides membership).
