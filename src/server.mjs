#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

import {
  buildTailwindPlusIndex,
  DIRECT_USE_WARNING,
  explainComponentChoice,
  getComponentById,
  listComponentTaxonomy,
  searchTailwindPlusIndex,
} from './indexer.mjs'
import { applyProjectPatches, loadProjectConfig } from './patcher.mjs'
import { scaffoldFeature } from './scaffolder.mjs'

const VALID_APPS = ['react', 'vue', 'html']

function parseArgs() {
  const args = process.argv.slice(2)
  let components = null
  let app = null

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--components' && args[i + 1]) {
      components = path.resolve(args[++i])
    } else if (args[i] === '--app' && args[i + 1]) {
      app = args[++i].toLowerCase()
    }
  }

  components ??= process.env.TAILWINDPLUS_COMPONENTS ? path.resolve(process.env.TAILWINDPLUS_COMPONENTS) : null
  app ??= process.env.TAILWINDPLUS_APP ?? 'react'

  if (!components) {
    console.error('Error: --components <path> is required (or set TAILWINDPLUS_COMPONENTS env var)')
    process.exit(1)
  }

  if (!VALID_APPS.includes(app)) {
    console.error(`Error: --app must be one of: ${VALID_APPS.join(', ')}`)
    process.exit(1)
  }

  return { componentsRoot: components, app }
}

const { componentsRoot, app } = parseArgs()
const components = await buildTailwindPlusIndex(componentsRoot, app)
const taxonomy = listComponentTaxonomy(components)

const server = new McpServer({
  name: 'tailwindplus-local',
  version: '0.0.1',
})

function inferSemanticBaseName(sourceName, roleKey, index) {
  const text = (sourceName || '').toLowerCase()

  if (roleKey === 'layout-shell') return 'DashboardShell'
  if (roleKey === 'modal') return 'ConfirmDialog'
  if (roleKey === 'drawer') return 'SlideOverPanel'
  if (roleKey === 'navigation') return 'TopNavigation'
  if (roleKey === 'stats') return 'KpiPanel'
  if (roleKey === 'feed') return 'ActivityPanel'
  if (roleKey === 'settings-form') return 'SettingsFormPanel'
  if (roleKey === 'auth-form') return 'AuthFormPanel'
  if (roleKey === 'upload') return 'UploadPanel'

  if (text.includes('pricing') || text.includes('tier')) return 'PricingPanel'
  if (text.includes('testimonial')) return 'TestimonialPanel'
  if (text.includes('avatar') || text.includes('profile') || text.includes('user')) return 'UserPanel'
  if (text.includes('table') || text.includes('list')) return 'DataPanel'
  if (text.includes('team')) return 'TeamPanel'
  if (text.includes('hero')) return 'HeroPanel'

  if (text.includes('breadcrumb')) return 'BreadcrumbPanel'
  if (text.includes('pagination')) return 'PaginationPanel'
  if (text.includes('input') || text.includes('search') || text.includes('form')) return 'SearchPanel'
  if (text.includes('heading') || text.includes('header')) return 'HeaderPanel'

  return `SectionPanel${index + 1}`
}

function toPascalCase(value) {
  return (value || '')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join('')
}

function toKebabCase(value) {
  return (value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
}

function scoreNameCandidate(name, source, roleKey, domainVocabulary, bannedSet) {
  const n = name.toLowerCase()
  const sourceText = (source || '').toLowerCase()
  let score = 0
  const reasons = []

  if (bannedSet.has(n) || /featuresection|sectionpanel\d+|panel\d+$/.test(n)) {
    score -= 40
    reasons.push('generic_or_banned_name')
  }

  if (roleKey === 'navigation' && /nav|breadcrumb/.test(n)) {
    score += 12
    reasons.push('role_navigation_match')
  }
  if (roleKey === 'modal' && /confirm|dialog|modal/.test(n)) {
    score += 12
    reasons.push('role_modal_match')
  }
  if (roleKey === 'list' && /list|feed|activity/.test(n)) {
    score += 10
    reasons.push('role_list_match')
  }
  if (roleKey === 'form' && /form|search|auth/.test(n)) {
    score += 10
    reasons.push('role_form_match')
  }
  if (roleKey === 'layout-shell' && /shell|layout|dashboard/.test(n)) {
    score += 10
    reasons.push('role_layout_match')
  }

  for (const vocab of domainVocabulary) {
    const v = vocab.toLowerCase()
    if (!v) continue
    if (sourceText.includes(v) && n.includes(v)) {
      score += 8
      reasons.push(`domain_vocab_match:${v}`)
    } else if (n.includes(v)) {
      score += 4
      reasons.push(`domain_vocab_hint:${v}`)
    }
  }

  if (name.length > 36) {
    score -= 4
    reasons.push('length_penalty')
  }

  return { score, reasons }
}

function inferQualifierFromSource(sourceName) {
  const text = (sourceName || '').toLowerCase()
  if (text.includes('stats')) return 'Stats'
  if (text.includes('actions')) return 'Actions'
  if (text.includes('breadcrumbs')) return 'Breadcrumb'
  if (text.includes('pagination')) return 'Pagination'
  if (text.includes('search') || text.includes('input')) return 'Search'
  if (text.includes('list')) return 'List'
  if (text.includes('footer')) return 'Footer'
  if (text.includes('header') || text.includes('heading')) return 'Header'
  if (text.includes('profile')) return 'Profile'
  return 'Alt'
}

function buildSemanticRenamePlan(components, options = {}) {
  const {
    domainVocabulary = [],
    namingStyle = 'pascal',
    bannedNames = [],
  } = options

  const used = new Map()
  const usedNames = new Map()
  const bannedSet = new Set(bannedNames.map((n) => String(n).toLowerCase()))

  return components.map((c, index) => {
    const base = inferSemanticBaseName(c.fullName, c.roleKey, index)
    const sourceTail = toPascalCase((c.fullName || '').split('.').pop() || c.localName || base)

    const candidates = [base, sourceTail]

    for (const vocab of domainVocabulary.slice(0, 4)) {
      const v = toPascalCase(vocab)
      if (!v) continue
      candidates.push(`${v}${base}`)
      if (/Panel$/.test(base)) {
        candidates.push(`${v}${base.replace(/Panel$/, '')}Panel`)
      }
    }

    const count = used.get(base) ?? 0
    used.set(base, count + 1)

    if (count > 0) {
      candidates.push(`${base.replace(/Panel$/, '')}${inferQualifierFromSource(c.fullName)}Panel`)
    }

    const scored = candidates
      .map((candidate) => {
        const normalized = toPascalCase(candidate)
        const { score, reasons } = scoreNameCandidate(
          normalized,
          c.fullName,
          c.roleKey,
          domainVocabulary,
          bannedSet,
        )
        return { normalized, score, reasons }
      })
      .sort((a, b) => b.score - a.score)

    let semanticName = scored[0]?.normalized || (count === 0
      ? base
      : `${base.replace(/Panel$/, '')}${inferQualifierFromSource(c.fullName)}Panel`)

    const topReasons = scored[0]?.reasons || []
    const topScore = scored[0]?.score ?? 0

    const nameCount = usedNames.get(semanticName) ?? 0
    if (nameCount > 0) {
      semanticName = `${semanticName.replace(/Panel$/, '')}${nameCount + 1}Panel`
    }
    usedNames.set(semanticName, nameCount + 1)

    const fileStem = namingStyle === 'kebab' ? toKebabCase(semanticName) : semanticName

    return {
      fromFile: c.fileName,
      fromExport: c.localName,
      toFile: `${fileStem}.jsx`,
      toExport: semanticName,
      roleKey: c.roleKey,
      source: c.fullName,
      confidence: Math.max(0, Math.min(1, (topScore + 30) / 50)),
      reason: topReasons,
    }
  })
}

function buildRouteDataContracts(description, generatedComponents, pageName) {
  const text = (description || '').toLowerCase()
  const hasDesigner = text.includes('designer')
  const hasMaker = text.includes('maker')
  const hasLogout = text.includes('logout') || text.includes('log out') || text.includes('sign out')

  const routePlan = {
    page: {
      fileName: `${pageName}.jsx`,
      componentName: pageName,
      suggestedPath: '/dashboard/profile-hub',
    },
    links: [
      ...(hasDesigner ? [{ label: 'Designer Profile', href: '/designer/:userSlug' }] : []),
      ...(hasMaker ? [{ label: 'Maker Profile', href: '/maker/:userSlug' }] : []),
    ],
    breadcrumbs: ['Home', 'Dashboard', 'Profile Hub'],
  }

  const dataContracts = generatedComponents.map((component) => {
    const baseProps = []
    if (component.roleKey === 'navigation') {
      baseProps.push({ name: 'breadcrumbs', type: 'Array<{ label: string; href: string }>', required: true })
    }
    if (component.roleKey === 'modal') {
      baseProps.push({ name: 'open', type: 'boolean', required: true })
      baseProps.push({ name: 'onCancel', type: '() => void', required: true })
      baseProps.push({ name: 'onConfirm', type: '() => Promise<void> | void', required: true })
    }
    if (component.roleKey === 'list') {
      baseProps.push({ name: 'items', type: 'Array<unknown>', required: true })
      baseProps.push({ name: 'isLoading', type: 'boolean', required: false })
      baseProps.push({ name: 'error', type: 'string | null', required: false })
    }
    if (component.roleKey === 'form') {
      baseProps.push({ name: 'value', type: 'string', required: false })
      baseProps.push({ name: 'onSubmit', type: '(value: string) => Promise<void> | void', required: true })
    }
    if (/user|profile|avatar/i.test(component.targetExport)) {
      baseProps.push({ name: 'username', type: 'string', required: false })
      baseProps.push({ name: 'avatarUrl', type: 'string', required: false })
    }

    return {
      component: component.targetExport,
      roleKey: component.roleKey,
      props: baseProps,
    }
  })

  const queryPlan = {
    queryKeys: [
      'user.current',
      ...(hasDesigner ? ['profile.designer'] : []),
      ...(hasMaker ? ['profile.maker'] : []),
    ],
    requiredStates: ['loading', 'empty', 'error', 'ready'],
  }

  const mutationPlan = {
    mutations: [
      ...(hasLogout ? [{ name: 'auth.logout.confirm', handler: 'onConfirmLogout' }] : []),
      { name: 'auth.toggle.option', handler: 'onAuthOptionSelect' },
    ],
  }

  return { routePlan, dataContracts, queryPlan, mutationPlan }
}

function buildPageNameFromDescription(description) {
  const stopWords = new Set([
    'build', 'make', 'create', 'generate', 'show', 'me', 'a', 'an', 'the',
    'with', 'and', 'for', 'to', 'of', 'in', 'on', 'page', 'screen',
  ])

  const tokens = (description || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((word) => !stopWords.has(word))

  const prioritized = []
  const rest = []
  for (const token of tokens) {
    if (token === 'dashboard' || token === 'profile' || token === 'profiles') {
      prioritized.push(token)
    } else {
      rest.push(token)
    }
  }

  const picked = [...new Set([...prioritized, ...rest])].slice(0, 4)
  const base = picked
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('')

  if (!base) return 'ScaffoldedFeaturePage'
  return /Page$/i.test(base) ? base : `${base}Page`
}

function getNamingDefaultsFromConfig(config) {
  const fromTop = {
    domainVocabulary: Array.isArray(config?.domainVocabulary) ? config.domainVocabulary : undefined,
    namingStyle: typeof config?.namingStyle === 'string' ? config.namingStyle : undefined,
    bannedNames: Array.isArray(config?.bannedNames) ? config.bannedNames : undefined,
  }

  const nested = {
    domainVocabulary: Array.isArray(config?.naming?.domainVocabulary) ? config.naming.domainVocabulary : undefined,
    namingStyle: typeof config?.naming?.namingStyle === 'string' ? config.naming.namingStyle : undefined,
    bannedNames: Array.isArray(config?.naming?.bannedNames) ? config.naming.bannedNames : undefined,
  }

  return {
    domainVocabulary: fromTop.domainVocabulary ?? nested.domainVocabulary ?? [],
    namingStyle: (fromTop.namingStyle ?? nested.namingStyle ?? 'pascal') === 'kebab' ? 'kebab' : 'pascal',
    bannedNames: fromTop.bannedNames ?? nested.bannedNames ?? [],
  }
}

server.registerTool(
  'tailwindplus_info',
  {
    title: 'Tailwind Plus Info',
    description: 'Return summary information about the local .tailwindplus component index.',
    inputSchema: {},
  },
  async () => ({
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            componentsRoot,
            app,
            componentCount: components.length,
            categories: [...new Set(components.map((component) => component.category))],
            directUsePolicy: DIRECT_USE_WARNING,
          },
          null,
          2,
        ),
      },
    ],
  }),
)

server.registerTool(
  'tailwindplus_list_categories',
  {
    title: 'List Tailwind Plus Taxonomy',
    description: 'List component categories, sections, and groups from the local Tailwind Plus index.',
    inputSchema: {},
  },
  async () => ({
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            directUsePolicy: DIRECT_USE_WARNING,
            taxonomy,
          },
          null,
          2,
        ),
      },
    ],
  }),
)

server.registerTool(
  'tailwindplus_search',
  {
    title: 'Search Tailwind Plus Components',
    description: 'Search local Tailwind Plus reference components by keyword, group, or full name.',
    inputSchema: {
      query: z.string().describe('Search text used to filter component names, paths, tags, and intent metadata.'),
      limit: z.number().min(1).max(100).optional().describe('Maximum number of results to return.'),
    },
  },
  async ({ query, limit = 20 }) => {
    const results = searchTailwindPlusIndex(components, query)
      .slice(0, limit)
      .map((component) => ({
        id: component.id,
        fullName: component.fullName,
        category: component.category,
        section: component.section,
        group: component.group,
        relativePath: component.relativePath,
        tags: component.metadata.tags,
        complexity: component.metadata.complexity,
        isClientComponent: component.metadata.isClientComponent,
        usesHeadlessUi: component.metadata.usesHeadlessUi,
        recommendation: component.metadata.guidance.useCase,
        directUsePolicy: component.metadata.guidance.warning,
      }))

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(results, null, 2),
        },
      ],
    }
  },
)

server.registerTool(
  'tailwindplus_recommend_components',
  {
    title: 'Recommend Tailwind Plus Components',
    description: 'Recommend local Tailwind Plus reference components for a use case, with guidance on adaptation rather than direct copy.',
    inputSchema: {
      intent: z.string().describe('Describe the UI you want to build and any important interaction intent.'),
      limit: z.number().min(1).max(20).optional().describe('Maximum number of recommended components to return.'),
    },
  },
  async ({ intent, limit = 8 }) => {
    const results = searchTailwindPlusIndex(components, intent)
      .slice(0, limit)
      .map((component) => ({
        id: component.id,
        fullName: component.fullName,
        relativePath: component.relativePath,
        tags: component.metadata.tags,
        complexity: component.metadata.complexity,
        dependencies: component.metadata.dependencies,
        recommendation: component.metadata.guidance.useCase,
        adaptationChecklist: component.metadata.guidance.adaptationChecklist,
        directUsePolicy: component.metadata.guidance.warning,
      }))

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(results, null, 2),
        },
      ],
    }
  },
)

server.registerTool(
  'tailwindplus_get_component',
  {
    title: 'Get Tailwind Plus Component',
    description: 'Retrieve a local Tailwind Plus reference component by full name or relative path. Pass projectRoot to apply project-specific token patches (color mapping, router replacement, custom tokens) defined in {projectRoot}/.twpmcp-config.',
    inputSchema: {
      id: z.string().describe('The component full name or relative path returned from search.'),
      projectRoot: z.string().optional().describe('Absolute path to the project root. If provided, patches source using {projectRoot}/.twpmcp-config.'),
    },
  },
  async ({ id, projectRoot }) => {
    const component = getComponentById(components, id)

    if (!component) {
      throw new Error(`Tailwind Plus component not found: ${id}`)
    }

    const config = await loadProjectConfig(projectRoot)
    const { patchedSource, patchSummary } = applyProjectPatches(component.source, config)

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              id: component.id,
              fullName: component.fullName,
              category: component.category,
              section: component.section,
              group: component.group,
              name: component.name,
              relativePath: component.relativePath,
              metadata: component.metadata,
              source: patchedSource,
              ...(patchSummary.length > 0 && { patchSummary }),
            },
            null,
            2,
          ),
        },
      ],
    }
  },
)


server.registerTool(
  'tailwindplus_get_source_only',
  {
    title: 'Get Tailwind Plus Source Only',
    description: 'Return only the source code for a reference component, with a warning that it must be adapted. Pass projectRoot to apply project-specific token patches (color mapping, router replacement, custom tokens) defined in {projectRoot}/.twpmcp-config.',
    inputSchema: {
      id: z.string().describe('The component full name or relative path returned from search.'),
      projectRoot: z.string().optional().describe('Absolute path to the project root. If provided, patches source using {projectRoot}/.twpmcp-config.'),
    },
  },
  async ({ id, projectRoot }) => {
    const component = getComponentById(components, id)

    if (!component) {
      throw new Error(`Tailwind Plus component not found: ${id}`)
    }

    const config = await loadProjectConfig(projectRoot)
    const { patchedSource, patchSummary } = applyProjectPatches(component.source, config)

    const patchNote = patchSummary.length > 0
      ? `\nPatched ${patchSummary.length} change${patchSummary.length === 1 ? '' : 's'}:\n${patchSummary.map((s) => `  ${s}`).join('\n')}\n`
      : ''

    return {
      content: [
        {
          type: 'text',
          text: `${component.metadata.guidance.warning}${patchNote}\n\n${patchedSource}`,
        },
      ],
    }
  },
)

server.registerTool(
  'tailwindplus_explain_choice',
  {
    title: 'Explain Tailwind Plus Component Choice',
    description:
      'Compare 2–5 Tailwind Plus reference components against a UI intent and return a ranked explanation with a clear recommendation and per-component reasoning.',
    inputSchema: {
      ids: z.array(z.string()).min(2).max(5).describe('Component ids or fullNames to compare (from search results).'),
      intent: z.string().describe('The UI you want to build — describe it clearly so ranking is meaningful.'),
    },
  },
  async ({ ids, intent }) => {
    const result = explainComponentChoice(components, ids, intent)

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    }
  },
)

server.registerTool(
  'tailwindplus_scaffold_feature',
  {
    title: 'Scaffold Feature from Tailwind Plus',
    description:
      'Describe a UI feature and return scaffold context (reference components, semantic naming plan, composition skeleton, and required refinement steps). Information-only: does not write files.',
    inputSchema: {
      description: z.string().describe('Describe the UI feature to scaffold, e.g. "user profile settings page with avatar upload, name/email fields, password change, and a danger zone for account deletion".'),
      projectRoot: z.string().optional().describe('Absolute path to the project root. If provided, patches all component sources and loads naming defaults from {projectRoot}/.twpmcp-config.'),
      limit: z.number().min(2).max(12).optional().describe('Maximum number of reference components to include. Default 8.'),
      domainVocabulary: z.array(z.string()).optional().describe('Preferred domain terms for semantic naming, e.g. ["designer", "maker", "profile"].'),
      namingStyle: z.enum(['pascal', 'kebab']).optional().describe('Filename style for suggested output files. Default pascal.'),
      bannedNames: z.array(z.string()).optional().describe('Disallowed generated names (case-insensitive), e.g. ["FeatureSection", "Panel2"].'),
    },
  },
  async ({ description, projectRoot, limit = 8, domainVocabulary, namingStyle, bannedNames }) => {
    const projectConfig = await loadProjectConfig(projectRoot)
    const namingDefaults = getNamingDefaultsFromConfig(projectConfig)
    const resolvedDomainVocabulary = domainVocabulary ?? namingDefaults.domainVocabulary
    const resolvedNamingStyle = namingStyle ?? namingDefaults.namingStyle
    const resolvedBannedNames = bannedNames ?? namingDefaults.bannedNames

    const result = await scaffoldFeature(components, description, projectRoot ?? null, limit)

    const pageName = buildPageNameFromDescription(result.description)

    // Build a semantic naming plan for downstream AI refinement.
    const semanticTargets = buildSemanticRenamePlan(
      result.referenceSources.map((src) => ({
        fileName: src.fileName,
        localName: src.exportName,
        roleKey: src.roleKey,
        fullName: src.fullName,
      })),
      {
        domainVocabulary: resolvedDomainVocabulary,
        namingStyle: resolvedNamingStyle,
        bannedNames: resolvedBannedNames,
      }
    )

    const generatedComponents = []
    for (let i = 0; i < result.referenceSources.length; i++) {
      const src = result.referenceSources[i]
      const target = semanticTargets[i]
      generatedComponents.push({
        sourceFile: src.fileName,
        sourceExport: src.exportName,
        targetFile: target.toFile,
        targetExport: target.toExport,
        roleKey: src.roleKey,
        role: src.role,
        adaptNote: src.adaptNote,
        patchSummary: src.patchSummary,
        fullName: src.fullName,
        patchedSource: src.patchedSource,
      })
    }

    const handoffSteps = [
      'Refine semantic names to match product language in this feature area.',
      'Split demo/static content into props and app data models.',
      'Replace placeholder actions with real handlers/mutations and add loading/error states.',
      'Connect routing, API queries, and form validation in the composed page.',
      'Remove unused demo sections and keep only feature-relevant components.',
    ]

    const contracts = buildRouteDataContracts(result.description, generatedComponents, pageName)

    const scaffoldContext = {
      workflowState: 'requires_refinement',
      complete: false,
      directUsePolicy: result.directUsePolicy,
      description: result.description,
      suggestedPage: {
        fileName: `${pageName}.jsx`,
        componentName: pageName,
      },
      componentCount: result.componentCount,
      slots: result.slots,
      dependencies: result.dependencies,
      skeleton: result.skeleton,
      semanticRenamePlan: semanticTargets,
      namingConfig: {
        domainVocabulary: resolvedDomainVocabulary,
        namingStyle: resolvedNamingStyle,
        bannedNames: resolvedBannedNames,
      },
      ...contracts,
      components: generatedComponents,
      requiredNextSteps: handoffSteps,
      acceptanceCriteria: [
        'No generic names like FeatureSection* or UserPanel2 in final output.',
        'No import/export symbol collisions in composed page.',
        'Section titles and component names reflect product/domain intent.',
        'Critical states handled (loading/empty/error where relevant).',
      ],
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(scaffoldContext, null, 2) }],
    }
  },
)

await server.connect(new StdioServerTransport())