# Markdown sample folders

These fixtures are pinned copies of public repositories, or small generated variants of a pinned file.

`SOURCE.md` in each folder records the repository, commit, path, date taken, license and attribution.

Each license sits beside its `SOURCE.md`, or inside `files/` where the folder had its own.

`EXPECTED.md` records the Markdown shapes that the fixture is meant to exercise.

| Folder | Source and license | Fixture files | Bytes | Real or generated | Main coverage |
| --- | --- | ---: | ---: | --- | --- |
| `plain-rust-book` | [rust-lang/book](https://github.com/rust-lang/book), MIT or Apache-2.0 | 34 | 317,661 | real | plain Markdown, headings, tables, links, code, images |
| `blog-minima` | [jekyll/minima](https://github.com/jekyll/minima), MIT | 8 | 29,406 | real | dated posts, YAML, lists, Liquid, missing fields |
| `blog-docusaurus` | [meta/docusaurus](https://github.com/facebook/docusaurus), MIT and CC BY 4.0 | 8 | 102,821 | real | blog folders, MDX, tags, authors, picture |
| `components-docusaurus` | [meta/docusaurus](https://github.com/facebook/docusaurus), MIT and CC BY 4.0 | 5 | 7,554 | real | MDX, JSX, admonitions, HTML, heading anchors |
| `components-hugo` | [gohugoio/hugo](https://github.com/gohugoio/hugo), Apache-2.0 | 3 | 22,756 | real | shortcodes, HTML, math, page bundles |
| `frontmatter-hugo` | [gohugoio/hugo](https://github.com/gohugoio/hugo), Apache-2.0 | 6 | 22,618 | real | TOML `++++`, dates, tags, folder post, picture |
| `notes-para-vault` | [Vaultorial/obsidian-templates](https://github.com/Vaultorial/obsidian-templates), MIT | 24 | 22,033 | real | nested notes, wikilinks, tags, callouts, tasks |
| `notes-daily-vault` | [Vaultorial/obsidian-templates](https://github.com/Vaultorial/obsidian-templates), MIT | 17 | 12,435 | real | dated notes, properties, daily links, tasks |
| `recipes-cookbook` | [mattbat/cookbook](https://github.com/mattbat/cookbook), MIT | 6 | 805,206 | real | lists, units, numbers, durations, pictures |
| `multilingual-kubernetes` | [kubernetes/website](https://github.com/kubernetes/website), CC BY 4.0 | 9 | 34,980 | real | language folders, RTL Persian, French, Chinese |
| `large-kubernetes` | [kubernetes/website](https://github.com/kubernetes/website), CC BY 4.0 | 0 | 0 | recorded only | 1,792-file large collection |
| `messy-generated` | Derived from [minimal-mistakes](https://github.com/mmistakes/minimal-mistakes), MIT | 4 | 2,023 | generated | BOM, CRLF, spaces, duplicate title, empty file |

The copied material is kept under `files/` so the notes beside it are never mistaken for source content.
