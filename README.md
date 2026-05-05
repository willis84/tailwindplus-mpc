# Tailwind Plus MCP Server

Local [Model Context Protocol](https://modelcontextprotocol.io) server for Tailwind Plus component references.

This server indexes your local Tailwind Plus React, Vue, and HTML files and exposes searchable, ranked, adaptation-oriented context for AI agents.

## Scope

- Supports React, Vue, and HTML component modes.
- Tailwind Plus license required.
- No downloading or redistribution of Tailwind Plus assets.
- Reference-first workflow: this server is an information source, not a final build system.

## Current MCP Tools

| Tool | Purpose |
|---|---|
| `tailwindplus_info` | Index summary (counts, categories, policy) |
| `tailwindplus_list_categories` | Category/section/group taxonomy |
| `tailwindplus_search` | Ranked keyword search |
| `tailwindplus_recommend_components` | Intent-based shortlist with adaptation guidance |
| `tailwindplus_get_component` | Full metadata + patched source for one component |
| `tailwindplus_get_source_only` | Source-only response with warnings |
| `tailwindplus_explain_choice` | 2–5 candidate comparison with ranked rationale |
| `tailwindplus_scaffold_feature` | Information-only scaffold context for AI refinement |

## Key Workflow Contract

`tailwindplus_scaffold_feature` is intentionally non-final.

It returns:

- `workflowState: "requires_refinement"`
- `complete: false`
- `skeleton`
- selected `components` with `patchedSource`
- `semanticRenamePlan`
- `routePlan`, `dataContracts`, `queryPlan`, `mutationPlan`
- `requiredNextSteps`
- `acceptanceCriteria`

This is designed to force a second AI refinement pass rather than “scaffold and stop”.

## Project Config

Configuration is loaded from project root:

`{projectRoot}/.twpmcp-config`

### Supported Config Keys

```json
{
  "colorMap": {
    "indigo": "primary",
    "gray": "zinc"
  },
  "routerComponent": {
    "from": "<a href",
    "to": "<Link href",
    "import": "import Link from 'next/link'"
  },
  "customTokens": [
    { "find": "font-semibold", "replace": "font-medium" }
  ],
  "iconsPackage": "@heroicons/react/24/outline",

  "domainVocabulary": ["designer", "maker", "profile", "auth"],
  "namingStyle": "pascal",
  "bannedNames": ["FeatureSection", "Panel2", "UserPanel2"]
}
```

### What Each Section Does

- `colorMap`, `routerComponent`, `customTokens`, `iconsPackage`:
  used by patching (`tailwindplus_get_component`, `tailwindplus_get_source_only`, scaffold component payloads).
- `domainVocabulary`, `namingStyle`, `bannedNames`:
  defaults for scaffold semantic naming.

Per-request scaffold naming inputs override config defaults.

## Folder Layout

Recommended component root:

`${HOME}/.tailwindplus`

Place each Tailwind Plus zip's extracted contents directly in that folder.

Expected structure:

```text
${HOME}/.tailwindplus/
  application-ui-v4/
    react/<section>/<group>/*.{jsx,tsx}
    vue/<section>/<group>/*.vue
    html/<section>/<group>/*.html
  ecommerce-v4/
    react/<section>/<group>/*.{jsx,tsx}
    vue/<section>/<group>/*.vue
    html/<section>/<group>/*.html
  marketing-v4/
    react/<section>/<group>/*.{jsx,tsx}
    vue/<section>/<group>/*.vue
    html/<section>/<group>/*.html
```

Unzip each Tailwind Plus package (`application-ui-v4`, `ecommerce-v4`, `marketing-v4`) so those folders exist directly under `${HOME}/.tailwindplus`.

Use `--app react`, `--app vue`, or `--app html` to select which app subfolder is indexed.

Example:

```bash
npx -y tailwindplus-mcp --components "$HOME/.tailwindplus" --app react
```

No manual installation is required when using `npx -y`.

## VS Code MCP Setup

Example `.vscode/mcp.json` entry:

```json
{
  "servers": {
    "Tailwind Plus": {
      "command": "npx",
      "args": [
        "-y",
        "tailwindplus-mcp",
        "--components",
        "${env:HOME}/.tailwindplus",
        "--app",
        "react"
      ]
    }
  }
}
```

## Scaffold Usage (Information-Only)

Request example:

```json
{
  "description": "Dashboard with designer and maker profile panels, breadcrumb nav, auth footer toggle, logout confirm modal",
  "projectRoot": "/abs/path/to/project",
  "limit": 8,
  "domainVocabulary": ["designer", "maker", "profile"],
  "namingStyle": "pascal",
  "bannedNames": ["FeatureSection", "Panel2"]
}
```

Response includes everything needed to build/refine without manual browsing of raw component directories.

## Semantic Naming Engine

Scaffold naming includes:

- role-aware base naming (`TopNavigation`, `SlideOverPanel`, etc.)
- source-text qualifiers for collisions
- domain vocabulary boosts
- banned-name penalties
- confidence + reasons per rename candidate

Goal: avoid generic outputs like `FeatureSection1` / `UserPanel2`.

## Route/Data Contract Output

Scaffold responses include:

- `routePlan`: page route + links + breadcrumbs
- `dataContracts`: per-component prop contracts
- `queryPlan`: suggested query keys + required states
- `mutationPlan`: suggested mutation handlers

These are implementation hints for the refinement pass.

## Direct-Use Policy

Every flow is reference-oriented:

> Tailwind Plus examples are reference implementations only. Do not drop them in directly without adapting structure, accessibility, state handling, routing, data flow, and design tokens to the target app.

## Ranking Notes

Search/recommendation ranking uses weighted intent, taxonomy, and path/name/tag matching with targeted boosts (auth, modal, empty state, input/search) and penalties for over-broad page examples.

## Commands

```bash
npm start
npm test
```

Current test script runs:

- `src/indexer.test.mjs`
- `src/patcher.test.mjs`
- `src/scaffolder.test.mjs`

## Requirements

- Node.js 18+
- Tailwind Plus components available locally (React, Vue, or HTML)
- MCP-compatible client/editor

## License

MIT (server code only). Tailwind Plus component code is not included or redistributed.
