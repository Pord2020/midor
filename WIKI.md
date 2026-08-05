# Siftly Obsidian Vault Schema

## File Structure

```
vault/
├── raw/                    # Immutable source material
│   ├── tweets/             # Twitter/X bookmarks from Siftly
│   ├── youtube/            # YouTube videos from Siftly
│   ├── articles/           # Web pages from Obsidian Clipper or Siftly extension
│   └── assets/             # Downloaded images/attachments
├── wiki/                   # LLM-maintained knowledge base
│   ├── sources/            # 1 note per ingested source
│   ├── entities/           # People, companies, concepts, tools
│   ├── concepts/           # Topic summaries (evolving)
│   ├── projects/           # Personal projects
│   ├── contradictions/     # Conflicting claims between sources
│   ├── overview.md         # High-level map of the vault
│   ├── index.md            # Master catalog of everything in the wiki
│   ├── log.md              # Append-only chronological operation log
│   └── hot.md              # Recent context cache
├── daily/                  # Daily notes
├── inbox.md                # Quick capture
├── Projects/               # Project folders (PARA)
├── Areas/                  # Areas of focus (PARA)
├── Resources/              # Resources (PARA)
└── Archives/               # Archives (PARA)
```

## Frontmatter Convention for Wiki Notes

All wiki notes use YAML frontmatter:

### Source Note (`wiki/sources/`)
```yaml
title: "Twitter/X bookmark by @user"
source_id: "123456789"
source_type: "twitter"  # or "youtube", "article"
url: "https://twitter.com/..."
imported_at: "2026-07-01T12:34:56Z"
categories: ["ai", "productivity"]
```

### Entity Note (`wiki/entities/`)
```yaml
name: "Andrej Karpathy"
entity_type: "person"
sources: ["https://twitter.com/..."]
```

### Concept Note (`wiki/concepts/`)
```yaml
title: "LLM Wiki Pattern"
last_updated: "2026-07-01"
sources: [ ... ]
```

## Obsidian Web Clipper Setup

1. Install [Obsidian Web Clipper](https://obsidian.md/clipper)
2. Set "Folder" to `vault/raw/articles`
3. Set "Template" to:
   ```markdown
   ---
   title: "{{title}}"
   url: "{{url}}"
   clipped_at: "{{date}}"
   ---

   {{content}}
   ```
