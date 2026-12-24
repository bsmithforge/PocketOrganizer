# Brief review

The brief is a Phase 3 test-fixture task, not an application feature.

It matches the Phase 3 plan: collections are Markdown folders, source bytes must stay unchanged, and the large collection is recorded without being copied.

The fixtures use fixed commits and allowed licenses only: MIT, Apache-2.0, the dual MIT/Apache-2.0 license, or CC BY 4.0 with its attribution recorded. The Kubernetes website is CC BY 4.0, not Apache-2.0, and the Docusaurus documentation is CC BY 4.0 too.

| Brief case | Fixture | Result |
| --- | --- | --- |
| A plain docs | `plain-rust-book` | covered with real Markdown, headings, tables, links, code fences and local SVG files; the upstream source has no per-folder README |
| B blog YAML | `blog-minima`, `blog-docusaurus`, `frontmatter-hugo` | covered with dated filenames, YAML fields, tags, authors, categories, draft values and blog folders |
| C multilingual | `multilingual-kubernetes` | covered with parallel `en`, `fa`, `fr` and `zh-cn` folders, including RTL Persian and non-Latin text |
| D notes vault | `notes-para-vault`, `notes-daily-vault` | covered with real nested vaults, wikilinks, tags, callouts, properties, tasks and dated daily notes |
| E one-kind collection | `recipes-cookbook` | covered with one recipe per file, numbers, units, durations, tags and adjacent images |
| F components | `components-docusaurus`, `components-hugo` | covered with MDX, JSX, HTML, admonitions, Hugo shortcodes and math examples |
| G front matter | `frontmatter-hugo`, plus YAML in the other fixtures | covered with real TOML and YAML; no licensed source with JSON front matter was found in the checked set |
| H messy | `messy-generated` | covered by documented, plain byte transformations only: BOM, CRLF, a path with spaces, a duplicate source title and an empty file |
| I large folder | `large-kubernetes` | covered by recording the pinned repository, path and 1,792 Markdown-file count without copying it |

The brief asks for `[[Note|shown]]`, `[[Note#Heading]]`, `![[picture.png]]`, and an attachments folder in the notes case; the licensed Vaultorial folders did not contain those exact forms or attachments, so no invented files were added.

The brief asks for JSON front matter and YAML anchors or aliases; the pinned real folders collected here did not contain those forms, so they remain candidate work rather than fabricated content.

Candidate-only sources checked and not copied were an Obsidian vault without a clear allowed license, a documentation project that only documents embeds, and a recipe archive whose repository license was not verified.

All source notes below use the collection date `2026-12-24` and name the exact commit used.
