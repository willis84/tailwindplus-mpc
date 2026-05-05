import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const STOP_WORDS = new Set(['and', 'of', 'on', 'with', 'without', 'to', 'for', 'in'])
const DIRECT_USE_WARNING =
  'Tailwind Plus examples are reference implementations only. Do not drop them in directly without adapting structure, accessibility, state handling, routing, data flow, and design tokens to the target app.'
const PATH_TAG_ALIASES = new Map([
  ['forms', ['form', 'input']],
  ['sign-in-forms', ['auth', 'login', 'sign-in', 'form']],
  ['input-groups', ['input', 'field']],
  ['comboboxes', ['combobox', 'autocomplete', 'input']],
  ['select-menus', ['select', 'dropdown', 'input']],
  ['radio-groups', ['choice', 'selection']],
  ['checkboxes', ['choice', 'selection']],
  ['toggles', ['toggle', 'switch', 'selection']],
  ['textareas', ['textarea', 'input']],
  ['empty-states', ['empty-state', 'feedback']],
  ['alerts', ['alert', 'feedback', 'status']],
  ['modal-dialogs', ['modal', 'dialog', 'overlay', 'destructive', 'danger', 'confirm']],
  ['drawers', ['drawer', 'overlay', 'panel', 'sidebar']],
  ['pagination', ['navigation', 'paging']],
  ['tabs', ['navigation', 'tabs']],
  ['page-examples', ['page', 'layout', 'composite']],
  ['checkout-pages', ['checkout', 'commerce', 'page']],
  ['storefront-pages', ['storefront', 'commerce', 'page']],
  ['hero-sections', ['hero', 'marketing', 'layout']],
])

function titleizeSegment(segment) {
  return segment
    .split('-')
    .filter(Boolean)
    .map((part, index) => {
      const lowerPart = part.toLowerCase()

      if (lowerPart === 'ui') {
        return 'UI'
      }

      if (index > 0 && STOP_WORDS.has(lowerPart)) {
        return lowerPart
      }

      return lowerPart.charAt(0).toUpperCase() + lowerPart.slice(1)
    })
    .join(' ')
}

function componentNameFromFileName(fileName) {
  const extensionlessName = fileName.replace(/\.[^.]+$/, '')
  const withoutOrderPrefix = extensionlessName.replace(/^\d+[a-z]?-/i, '')
  return titleizeSegment(withoutOrderPrefix)
}

function parseImportDependencies(source) {
  const dependencies = new Set()
  const importPattern = /from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]/g

  for (const match of source.matchAll(importPattern)) {
    const dependency = match[1] ?? match[2]

    if (dependency) {
      dependencies.add(dependency)
    }
  }

  return [...dependencies].sort()
}

function inferTags({ category, section, group, name, relativePath, source }) {
  const tags = new Set()
  const normalizedSegments = [category, section, group, name, relativePath]
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

  for (const segment of normalizedSegments) {
    tags.add(segment)
  }

  for (const [segment, aliases] of PATH_TAG_ALIASES) {
    if (relativePath.includes(segment)) {
      aliases.forEach((alias) => tags.add(alias))
    }
  }

  if (source.includes('type="submit"')) {
    tags.add('submit')
  }

  if (source.includes('href=')) {
    tags.add('link')
  }

  if (source.includes('Dialog') || source.includes('Disclosure') || source.includes('Popover')) {
    tags.add('interactive')
  }

  if (source.includes('form action=') || source.includes('<form')) {
    tags.add('form')
  }

  return [...tags].sort()
}

function buildFrameworkNotes({ isClientComponent, usesHeadlessUi, usesHeroicons, isPageExample, dependencies }) {
  const notes = []

  if (!isClientComponent) {
    notes.push(
      "No 'use client' directive — can be adapted as a Next.js Server Component. Add 'use client' only if you introduce event handlers, browser APIs, or client state.",
    )
  } else {
    notes.push(
      "Has 'use client'. In Next.js App Router, keep the client boundary as small as possible and lift server-fetchable data to a parent Server Component.",
    )
  }

  if (usesHeadlessUi) {
    notes.push(
      'Uses @headlessui/react — requires a client boundary. Wrap only the interactive parts, not the whole page or layout.',
    )
  }

  if (usesHeroicons) {
    notes.push(
      'Uses Heroicons — import from @heroicons/react/24/outline or /solid. Verify the icon name exists in the version installed in this repo.',
    )
  }

  if (isPageExample) {
    notes.push(
      'Full-page layout reference. Extract only the section(s) you need — do not copy the whole page shell.',
    )
  }

  notes.push(
    'Replace Tailwind color utilities (e.g. bg-indigo-600) with the nearest design token from the Alpacora design system.',
  )
  notes.push(
    'Replace <a href> with Next.js <Link href> for internal routes, and router.push() for programmatic navigation.',
  )

  return notes
}

function describeUseCase(tags, metadata) {
  if (tags.includes('auth') || tags.includes('sign-in')) {
    return 'Useful as a reference for authentication flows and credential form layout.'
  }

  if (tags.includes('empty-state')) {
    return 'Useful as a reference for empty-state messaging, actions, and onboarding affordances.'
  }

  if (tags.includes('modal') || tags.includes('drawer') || tags.includes('dialog')) {
    return 'Useful as a reference for overlay structure, spacing, and action placement.'
  }

  if (tags.includes('input') || tags.includes('form')) {
    return 'Useful as a reference for field composition, validation affordances, and responsive form layout.'
  }

  if (metadata.isPageExample) {
    return 'Useful as a reference for page-level composition and visual hierarchy, not for direct reuse.'
  }

  return 'Useful as a reference for structure, spacing, and interaction patterns.'
}

function buildMetadata(component) {
  const dependencies = parseImportDependencies(component.source)
  const isClientComponent = /^['"]use client['"]/m.test(component.source)
  const usesHeadlessUi = dependencies.includes('@headlessui/react')
  const usesHeroicons = dependencies.some((dependency) => dependency.startsWith('@heroicons/'))
  const supportsDarkMode = component.source.includes('dark:') || component.source.includes('not-dark:')
  const isPageExample = component.relativePath.includes('/page-examples/')
  const isCompositeExample = isPageExample || component.source.split('\n').length > 120
  const tags = inferTags(component)

  return {
    dependencies,
    isClientComponent,
    usesHeadlessUi,
    usesHeroicons,
    supportsDarkMode,
    isPageExample,
    isCompositeExample,
    complexity: isCompositeExample ? 'high' : usesHeadlessUi || isClientComponent ? 'medium' : 'low',
    tags,
    guidance: {
      directUse: 'avoid',
      warning: DIRECT_USE_WARNING,
      useCase: describeUseCase(tags, { isPageExample, isClientComponent }),
      adaptationChecklist: [
        'Map the visual pattern into app-specific data and state.',
        'Replace placeholder links, copy, and demo assets.',
        'Adapt tokens, color usage, and spacing to the product design system.',
        'Review accessibility semantics, keyboard flow, and focus handling.',
      ],
      frameworkNotes: buildFrameworkNotes({ isClientComponent, usesHeadlessUi, usesHeroicons, isPageExample, dependencies }),
    },
  }
}

function scoreComponent(component, normalizedQuery) {
  const queryTerms = normalizedQuery.split(/\s+/).filter(Boolean)
  const haystacks = {
    fullName: component.fullName.toLowerCase(),
    name: component.name.toLowerCase(),
    group: component.group.toLowerCase(),
    section: component.section.toLowerCase(),
    path: component.relativePath.toLowerCase(),
    tags: component.metadata.tags.join(' '),
    useCase: component.metadata.guidance.useCase.toLowerCase(),
  }

  let score = 0

  if (haystacks.fullName.includes(normalizedQuery)) {
    score += 120
  }

  if (haystacks.name.includes(normalizedQuery)) {
    score += 90
  }

  if (haystacks.path.includes(normalizedQuery)) {
    score += 60
  }

  for (const term of queryTerms) {
    if (haystacks.name.includes(term)) score += 25
    if (haystacks.group.includes(term)) score += 18
    if (haystacks.section.includes(term)) score += 12
    if (haystacks.tags.includes(term)) score += 14
    if (haystacks.path.includes(term)) score += 10
    if (haystacks.useCase.includes(term)) score += 8
  }

  if (queryTerms.some((term) => ['login', 'sign', 'auth'].includes(term)) && component.relativePath.includes('/sign-in-forms/')) {
    score += 80
  }

  if (queryTerms.some((term) => ['modal', 'dialog', 'overlay'].includes(term)) && /(modal-dialogs|drawers)/.test(component.relativePath)) {
    score += 70
  }

  if (queryTerms.some((term) => ['destructive', 'danger', 'delete', 'confirm', 'confirmation'].includes(term)) && component.relativePath.includes('/modal-dialogs/')) {
    score += 60
  }

  if (queryTerms.some((term) => ['empty', 'blank'].includes(term)) && component.relativePath.includes('/empty-states/')) {
    score += 70
  }

  if (queryTerms.some((term) => ['search', 'input', 'field'].includes(term)) && /input-groups|comboboxes/.test(component.relativePath)) {
    score += 55
  }

  if (component.metadata.isPageExample) {
    score -= 45
  } else if (component.metadata.isCompositeExample) {
    score -= 20
  }

  return score
}

const EXTENSIONS_BY_APP = {
  react: ['.jsx', '.tsx'],
  vue: ['.vue'],
  html: ['.html'],
}

async function collectComponentFiles(rootDir, extensions, currentDir = rootDir) {
  const entries = await readdir(currentDir, { withFileTypes: true })
  const nestedFiles = await Promise.all(
    entries.map(async (entry) => {
      const absolutePath = path.join(currentDir, entry.name)

      if (entry.isDirectory()) {
        return collectComponentFiles(rootDir, extensions, absolutePath)
      }

      if (!entry.isFile() || !extensions.some((ext) => entry.name.endsWith(ext))) {
        return []
      }

      return [path.relative(rootDir, absolutePath).split(path.sep).join('/')]
    }),
  )

  return nestedFiles.flat()
}

// Maps zip folder name prefix to a clean category slug
const CATEGORY_FROM_ZIP = {
  'application-ui': 'application-ui',
  'ecommerce': 'ecommerce',
  'marketing': 'marketing',
}

function categoryFromZipName(zipFolder) {
  // e.g. "application-ui-v4" → "application-ui"
  const withoutVersion = zipFolder.replace(/-v\d+$/, '')
  return CATEGORY_FROM_ZIP[withoutVersion] ?? withoutVersion
}

export async function buildTailwindPlusIndex(componentsRoot, app = 'react') {
  const extensions = EXTENSIONS_BY_APP[app] ?? EXTENSIONS_BY_APP.react
  const componentFiles = await collectComponentFiles(componentsRoot, extensions)

  const components = await Promise.all(
    componentFiles.map(async (relativePathFromComponentsRoot) => {
      const segments = relativePathFromComponentsRoot.split('/')

      // Expected: <zip-folder>/<app>/<section>/<group>/<file>
      if (segments.length < 5) {
        return null
      }

      const [zipFolder, fileApp, rawSection, rawGroup, fileName] = segments

      // Skip files that don't belong to the requested app context
      if (fileApp !== app) {
        return null
      }

      const rawCategory = categoryFromZipName(zipFolder)
      const category = titleizeSegment(rawCategory)
      const section = titleizeSegment(rawSection)
      const group = titleizeSegment(rawGroup)
      const name = componentNameFromFileName(fileName)
      const relativePath = relativePathFromComponentsRoot
      const absolutePath = path.join(componentsRoot, relativePath)
      const source = await readFile(absolutePath, 'utf8')

      const component = {
        id: relativePath,
        category,
        section,
        group,
        name,
        fullName: [category, section, group, name].join('.'),
        relativePath,
        absolutePath,
        source,
        app,
      }

      return {
        ...component,
        metadata: buildMetadata(component, app),
      }
    }),
  )

  return components.filter(Boolean).sort((left, right) => left.fullName.localeCompare(right.fullName))
}

export function searchTailwindPlusIndex(components, query) {
  const normalizedQuery = query.trim().toLowerCase()

  if (!normalizedQuery) {
    return components
  }

  return components
    .map((component) => ({
      component,
      score: scoreComponent(component, normalizedQuery),
    }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.component.fullName.localeCompare(right.component.fullName))
    .map(({ component }) => component)
}

export function getComponentById(components, id) {
  return components.find((component) => component.id === id || component.fullName === id) ?? null
}

export function listComponentTaxonomy(components) {
  const categories = [...new Set(components.map((component) => component.category))].sort()
  const sectionsByCategory = {}
  const groupsBySection = {}

  for (const category of categories) {
    sectionsByCategory[category] = [...new Set(components.filter((component) => component.category === category).map((component) => component.section))].sort()
  }

  for (const component of components) {
    const key = `${component.category}/${component.section}`

    if (!groupsBySection[key]) {
      groupsBySection[key] = []
    }

    if (!groupsBySection[key].includes(component.group)) {
      groupsBySection[key].push(component.group)
      groupsBySection[key].sort()
    }
  }

  return {
    categories,
    sectionsByCategory,
    groupsBySection,
  }
}

export function explainComponentChoice(allComponents, ids, intent) {
  const normalizedIntent = intent.trim().toLowerCase()

  const candidates = ids
    .map((id) => getComponentById(allComponents, id))
    .filter(Boolean)
    .map((component) => ({
      component,
      score: scoreComponent(component, normalizedIntent),
    }))
    .sort((left, right) => right.score - left.score)

  if (candidates.length === 0) {
    return { recommendation: null, comparisons: [] }
  }

  const best = candidates[0].component

  const comparisons = candidates.map(({ component, score }, index) => ({
    rank: index + 1,
    id: component.id,
    fullName: component.fullName,
    score,
    tags: component.metadata.tags,
    complexity: component.metadata.complexity,
    isPageExample: component.metadata.isPageExample,
    isClientComponent: component.metadata.isClientComponent,
    usesHeadlessUi: component.metadata.usesHeadlessUi,
    useCase: component.metadata.guidance.useCase,
    frameworkNotes: component.metadata.guidance.frameworkNotes,
    reason:
      index === 0
        ? `Best match for "${intent}": highest relevance score (${score}). ${component.metadata.guidance.useCase}`
        : `Lower relevance score (${score}) than top pick. ${
            component.metadata.isPageExample
              ? 'Full-page reference — prefer more targeted components unless you need full-page structure.'
              : component.metadata.complexity === 'high'
                ? 'High complexity — consider whether a simpler variant exists.'
                : 'Viable alternative if the top pick does not fit the exact interaction needed.'
          }`,
  }))

  return {
    intent,
    recommendation: {
      id: best.id,
      fullName: best.fullName,
      summary: best.metadata.guidance.useCase,
      adaptationChecklist: best.metadata.guidance.adaptationChecklist,
      frameworkNotes: best.metadata.guidance.frameworkNotes,
      directUsePolicy: best.metadata.guidance.warning,
    },
    comparisons,
  }
}

export { DIRECT_USE_WARNING }