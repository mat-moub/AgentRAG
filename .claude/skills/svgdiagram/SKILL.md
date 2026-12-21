---
name: svgdiagram
description: Draws polished SVG diagrams by filling one of about 1,000 designed templates from svgdiagram.ai with the user's content. Use when the user asks for a diagram, chart, flowchart, timeline, roadmap, process or steps graphic, architecture or system diagram, org chart, tree, mind map, comparison, table, matrix, SWOT, funnel, cycle, pyramid, Venn diagram, customer journey, KPI or stats cards, or an infographic, or wants a visual for a README, document or slide. Saves an .svg file and returns a link for editing it by hand. Free, with no account or API key.
license: MIT
compatibility: Requires Node.js 18 or later and network access to api.svgdiagram.ai.
---

# SVG Diagram

You choose a designed template and write its content as JSON; svgdiagram.ai draws the SVG. Never write the SVG yourself. The service is free, needs no account, and its output may be used commercially.

Every step is one command of the bundled script, with paths relative to this skill's folder:

```bash
node scripts/svgdiagram.mjs <command>
```

## Workflow

1. **Search** for designs that fit what the content is.
2. **Compare** two or three candidates with `design <id>` and choose one.
3. **Write the content** as JSON that follows the chosen design's schema.
4. **Render** it to an `.svg` file.
5. **Tell the user** the file path and the edit link.

## 1. Search

```bash
node scripts/svgdiagram.mjs search team structure
node scripts/svgdiagram.mjs search vertical milestones --category timeline
node scripts/svgdiagram.mjs search --category funnel
node scripts/svgdiagram.mjs search
```

Search by the shape of the content, not its topic. A request about "our hiring pipeline" is a funnel or a process, not a search for "hiring".

| The content is | Categories |
| --- | --- |
| Steps in order | `process`, `flowchart` (when it branches), `journey` |
| Events or plans in time | `timeline`, `roadmap` |
| A loop | `cycle` |
| Stages that narrow | `funnel` |
| A hierarchy | `org-chart`, `tree`, `pyramid`, `mind-map` |
| Options side by side | `comparison`, `table`, `pricing`, `matrix`, `swot`, `venn` |
| Parts of a whole or a system | `architecture`, `layers`, `hub-and-spoke`, `anatomy`, `framework` |
| Numbers | `chart`, `stats` |
| Separate points | `list`, `cards` |
| Places | `map` |

- Results come best match first, 25 at a time. A few plain words work best ("pros and cons", "customer journey", "steps in a process"); add a word about the form (`vertical`, `cards`, `isometric`) to move those designs up.
- `--category` limits the search to one category, or lists the whole category when given alone. `--offset 25` shows the next 25.
- Each result carries a note saying what the design is for and what it is not for. Choose by that note.
- With no arguments, `search` lists twenty dependable starter designs, one for each common kind of diagram. Use one when nothing more specific fits.
- Match the form to where the diagram will live: plain layouts for documentation and READMEs, illustrative ones (3D, or a metaphor such as a mountain or a bridge) for slides and infographics.

## 2. Compare and choose

```bash
node scripts/svgdiagram.mjs design timeline-vertical-center-rail-icon-cards
```

`design` returns `parameterSchema` (the JSON Schema of the content), `guidance` (how to write it), `design.options` (styling choices) and `example` (complete content to model yours on). Choose the design whose required fields and item counts (`minItems`, `maxItems`) hold the user's content without padding it or dropping any.

Use only IDs that `search` returned. Never guess or shorten an ID.

## 3. Write the content

Write one JSON object that validates against `parameterSchema` and follows `guidance`.

- Use only the properties the schema defines, and include every required one.
- Stay within every `maxLength`, `minItems` and `maxItems`. Shorten the wording to fit; when the content still does not fit, choose another design.
- Use the user's facts. Do not invent numbers, dates, names or extra items to fill a slot.
- Text must be Latin script (accented letters are fine). Write words in place of emoji, arrows and math symbols, and translate or transliterate Greek, Cyrillic, Arabic, CJK and Vietnamese text.
- For an icon field, use an exact ID from `node scripts/svgdiagram.mjs icons <word>` (one word, such as `database`). Never invent an icon ID. Use a brand logo only for that brand.

## 4. Render

```bash
node scripts/svgdiagram.mjs render <id> --parameters content.json --out docs/architecture.svg
```

Save the SVG where the user asked, otherwise beside the document that will use it, under a name that says what it shows. Keep the content JSON in a temporary file, or pipe it with `--parameters -`.

| Flag | Effect |
| --- | --- |
| `--title "<text>"` | Sets the title, overriding a `title` in the content |
| `--style <name>` | `clean` (default) is compact and outlined, `mono` is neutral for documentation, `color` gives each item a pastel color for presentations |
| `--font <name>` | `inter` (default), `source-sans-3`, `archivo` or `barlow-condensed` |
| `--palette "#6366f1,#10b981"` | One to eight hex colors, always quoted. The first is the main color; the rest color items in order |
| `--options '{"cardShape":"square"}'` | Choices from `design.options`, by name |
| `--caption "<text>"`, `--no-caption` | Replaces or removes the small "Made with svgdiagram.ai" line under the diagram |

Set colors only with `--palette`; `--options` rejects colors. Pass styling flags only when the user asked for a look or the defaults clearly do not suit.

To change a diagram, edit the content or flags and render again to the same file. Do not edit the SVG by hand.

## 5. Tell the user

`render` prints the saved path, the size, and an edit link. Give the user the path and the link exactly as printed: it opens the diagram on svgdiagram.ai, where they can adjust and restyle it by hand, and it works for 30 days.

## When a command fails

A failed command exits non-zero and prints the server's message, which names what to fix. Fix exactly that and run the command again with the same design; switch designs only when the content cannot fit. The server reports one problem at a time, so the next run may name another. When the same problem survives two fixes, stop and tell the user what went wrong.

Messages use the server's tool names: `list_diagram_designs` is `search`, `get_diagram_design` is `design`, `find_diagram_icons` is `icons`, and `render_diagram` is `render`. "Too many requests" means the per-minute limit was reached: wait a minute, then continue.
