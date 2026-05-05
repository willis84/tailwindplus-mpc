import { applyProjectPatches, loadProjectConfig } from './patcher.mjs'
import { searchTailwindPlusIndex } from './indexer.mjs'

/**
 * Convert a component fullName (e.g. "Application UI.Headings.Card with Avatar and Stats")
 * to a PascalCase export/file name (e.g. "CardWithAvatarAndStats").
 */
function toExportName(fullName) {
  const lastSegment = fullName.split('.').pop() || fullName
  return lastSegment
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
}

/**
 * Detect the architectural role of a component based on its metadata and path.
 * Used to group components into meaningful slots in a feature scaffold.
 */
function detectRole(component) {
  const group = (component.group || '').toLowerCase()
  const section = (component.section || '').toLowerCase()

  // Only real page/composite examples qualify as layout shells
  if (component.metadata?.isPageExample || (component.metadata?.isCompositeExample && /page.example|page$/.test(group))) return 'layout-shell'
  if (/modal.dialog|confirm/.test(group)) return 'modal'
  if (/drawer|slide.over/.test(group)) return 'drawer'
  if (/notification|toast/.test(group)) return 'notification'
  if (/alert/.test(group)) return 'alert'
  if (/nav|header|breadcrumb/.test(group)) return 'navigation'
  if (/sign.in|login|register|auth/.test(group)) return 'auth-form'
  if (/setting/.test(group)) return 'settings-form'
  if (/upload|avatar|file/.test(group)) return 'upload'
  if (/stat|metric|kpi/.test(group)) return 'stats'
  if (/feed|activity|timeline/.test(group)) return 'feed'
  if (/table/.test(group)) return 'table'
  if (/list/.test(group) && section !== 'forms') return 'list'
  if (/empty.state/.test(group)) return 'empty-state'
  if (/badge|tag/.test(group)) return 'badge'
  if (/button/.test(group)) return 'action'
  if (section === 'forms') return 'form'
  return 'component'
}

const ROLE_LABELS = {
  'layout-shell': 'Layout Shell',
  'modal': 'Modal / Dialog',
  'drawer': 'Drawer / Slide-over',
  'notification': 'Notification / Toast',
  'alert': 'Alert / Feedback',
  'navigation': 'Navigation',
  'auth-form': 'Auth Form',
  'settings-form': 'Settings Form',
  'upload': 'Upload / Media',
  'stats': 'Stats / Metrics',
  'feed': 'Feed / Activity',
  'table': 'Table / Data Grid',
  'list': 'List',
  'empty-state': 'Empty State',
  'badge': 'Badge / Tag',
  'action': 'Actions / Buttons',
  'form': 'Form',
  'component': 'Component',
}

const ROLE_ADAPT_NOTES = {
  'layout-shell': 'Strip placeholder nav items, wire real routes, remove demo content. Use only the structural shell — header, sidebar, content area.',
  'modal': 'Wire open/close state from the parent. Replace static confirm handler with the real async action. Ensure focus trap and aria-modal are correct.',
  'drawer': 'Wire open/close state from the parent. Drawer content and close button must be keyboard accessible.',
  'notification': 'Connect to your toast/notification system rather than rendering inline. Remove the static demo trigger.',
  'alert': 'Replace static message with the real error or status string. Wire dismiss handler if applicable.',
  'navigation': 'Replace placeholder links with real routes using Next.js Link. Wire active-state logic to current route.',
  'auth-form': 'Replace form action with your auth mutation. Add real validation (e.g. zod + react-hook-form). Wire redirect on success.',
  'settings-form': 'Prefill fields from user data query. Wire save mutation. Handle 422 validation errors from the API.',
  'upload': 'Replace the drag-and-drop stub with real file handling. Wire upload mutation. Show progress and error states.',
  'stats': 'Replace placeholder numbers with real query data. Handle loading and error states.',
  'feed': 'Replace static feed items with paginated query data. Handle empty state and loading skeleton.',
  'table': 'Replace static rows with query data. Add sorting, pagination, and empty state handling.',
  'list': 'Replace static items with query data. Handle empty state.',
  'empty-state': 'Wire the CTA action to the real create/invite flow.',
  'badge': 'Replace static label/color with computed status from your data model.',
  'action': 'Wire onClick handlers. Add loading/pending state for async actions. Handle errors.',
  'form': 'Add validation (e.g. zod + react-hook-form). Wire submit to your mutation. Handle API errors.',
  'component': 'Review all placeholder content, links, and handlers before use.',
}

/**
 * Deduplicate components by group — keep only the best-scoring one per group.
 * Prevents the scaffold from being 8 variations of the same modal.
 */
function deduplicateByGroup(components) {
  const seen = new Map()
  for (const component of components) {
    const key = `${component.section}/${component.group}`
    if (!seen.has(key)) {
      seen.set(key, component)
    }
  }
  return [...seen.values()]
}

/**
 * Favor role diversity so scaffolds are compositional (not 6 page shells).
 * Keep at most one layout shell / modal / drawer in the first pass, then
 * backfill with remaining results if needed.
 */
function selectDiverseComponents(components, limit) {
  const roleCaps = {
    'layout-shell': 1,
    'modal': 1,
    'drawer': 1,
  }

  const roleCounts = new Map()
  const selected = []
  const overflow = []

  for (const component of components) {
    const role = detectRole(component)
    const cap = roleCaps[role] ?? Number.POSITIVE_INFINITY
    const count = roleCounts.get(role) ?? 0

    if (count < cap && selected.length < limit) {
      selected.push(component)
      roleCounts.set(role, count + 1)
    } else {
      overflow.push(component)
    }
  }

  for (const component of overflow) {
    if (selected.length >= limit) break
    selected.push(component)
  }

  return selected
}

/**
 * Generate a feature-level compositional sketch showing how selected components
 * slot together, with TODO markers for state, data, and real implementation work.
 */
function generateSkeletonJsx(description, groupedSlots) {
  const featureName = description
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('')

  const lines = []

  lines.push(`// ─── FEATURE SCAFFOLD ────────────────────────────────────────────────────────`)
  lines.push(`// Feature: ${description}`)
  lines.push(`//`)
  lines.push(`// This is a compositional starting point generated from Tailwind Plus reference`)
  lines.push(`// patterns. Every section below maps to a real component. Review and adapt each`)
  lines.push(`// one before shipping — do not copy-paste without reading the adaptation notes.`)
  lines.push(`// ─────────────────────────────────────────────────────────────────────────────`)
  lines.push(``)

  // Import block
  lines.push(`// TODO: replace with real import paths after adapting each component`)
  for (const [role, components] of Object.entries(groupedSlots)) {
    for (const c of components) {
      const varName = c.name.replace(/[^a-zA-Z0-9]/g, '')
      lines.push(`// import { ${varName} } from '@/components/${varName.charAt(0).toLowerCase() + varName.slice(1)}'`)
      lines.push(`//   ↳ adapted from: ${c.fullName}`)
    }
  }
  lines.push(``)

  // Component skeleton
  lines.push(`export default function ${featureName || 'Feature'}() {`)
  lines.push(`  // TODO: add state, queries, and mutations`)
  lines.push(`  // const { data, isLoading } = useQuery(...)`)
  lines.push(`  // const mutation = useMutation(...)`)

  const hasModal = groupedSlots['modal'] || groupedSlots['drawer']
  if (hasModal) {
    lines.push(`  // const [isOpen, setIsOpen] = useState(false)`)
  }

  lines.push(``)
  lines.push(`  return (`)

  const shellComponents = groupedSlots['layout-shell']
  if (shellComponents?.length) {
    const c = shellComponents[0]
    lines.push(`    {/* ── LAYOUT SHELL ──────────────────────────────────────────────────── */}`)
    lines.push(`    {/* Reference: ${c.fullName} */}`)
    lines.push(`    {/* TODO: wire real routes, remove placeholder nav, adapt header */}`)
    lines.push(`    <div className="min-h-full">`)
    lines.push(`      <header>{/* TODO: adapted from layout shell */}</header>`)
    lines.push(`      <main>`)
  } else {
    lines.push(`    <div>`)
  }

  for (const [role, components] of Object.entries(groupedSlots)) {
    if (role === 'layout-shell') continue
    const label = ROLE_LABELS[role] || role
    for (const c of components) {
      lines.push(``)
      lines.push(`      {/* ── ${label.toUpperCase()} ─────────────────────────────────────────────── */}`)
      lines.push(`      {/* Reference: ${c.fullName} */}`)
      lines.push(`      {/* TODO: ${ROLE_ADAPT_NOTES[role] || 'adapt before use'} */}`)
      const varName = c.name.replace(/[^a-zA-Z0-9]/g, '')
      if (role === 'modal' || role === 'drawer') {
        lines.push(`      {/* <${varName} open={isOpen} onClose={() => setIsOpen(false)} /> */}`)
      } else if (role === 'empty-state') {
        lines.push(`      {/* {data.length === 0 && <${varName} onAction={...} />} */}`)
      } else if (role === 'stats') {
        lines.push(`      {/* <${varName} stats={data.stats} /> */}`)
      } else {
        lines.push(`      {/* <${varName} /> */}`)
      }
    }
  }

  lines.push(``)
  if (shellComponents?.length) {
    lines.push(`      </main>`)
    lines.push(`    </div>`)
  } else {
    lines.push(`    </div>`)
  }
  lines.push(`  )`)
  lines.push(`}`)

  return lines.join('\n')
}

/**
 * Build a feature scaffold from a natural-language description.
 *
 * @param {object[]} allComponents - Full component index
 * @param {string} description - Feature description
 * @param {string|null} projectRoot - Optional path for token patching
 * @param {number} limit - Max components to include
 */
export async function scaffoldFeature(allComponents, description, projectRoot = null, limit = 8) {
  const config = await loadProjectConfig(projectRoot)

  // Search and deduplicate across groups
  const searchResults = searchTailwindPlusIndex(allComponents, description)
  const deduplicated = deduplicateByGroup(searchResults)
  const selected = selectDiverseComponents(deduplicated, limit)

  // Patch sources and attach role metadata
  const enriched = selected.map((component) => {
    const { patchedSource, patchSummary } = applyProjectPatches(component.source, config)
    const role = detectRole(component)
    return { component, patchedSource, patchSummary, role }
  })

  // Group by role, preserving search rank order within each role
  const groupedSlots = {}
  for (const item of enriched) {
    if (!groupedSlots[item.role]) groupedSlots[item.role] = []
    groupedSlots[item.role].push(item.component)
  }

  // Elevate layout-shell to the front if present
  const orderedSlots = {}
  if (groupedSlots['layout-shell']) orderedSlots['layout-shell'] = groupedSlots['layout-shell']
  for (const [role, components] of Object.entries(groupedSlots)) {
    if (role !== 'layout-shell') orderedSlots[role] = components
  }

  const skeleton = generateSkeletonJsx(description, orderedSlots)

  // Build per-component reference source objects
  const sourceBlocks = enriched.map(({ component, patchedSource, patchSummary, role }) => {
    const exportName = toExportName(component.fullName)
    const fileName = `${exportName}.jsx`
    const namedSource = patchedSource.replace(
      /export default function Example\(/,
      `export default function ${exportName}(`
    )
    return {
      fileName,
      exportName,
      fullName: component.fullName,
      roleKey: role,
      role: ROLE_LABELS[role] || role,
      adaptNote: ROLE_ADAPT_NOTES[role] || 'review before use',
      patchSummary: patchSummary.join(' | '),
      patchedSource: namedSource,
    }
  })

  const dependencySet = new Set()
  for (const { component } of enriched) {
    if (component.metadata?.usesHeadlessUi) dependencySet.add('@headlessui/react')
    if (component.metadata?.usesHeroicons) dependencySet.add('@heroicons/react')
    if (component.metadata?.isClientComponent) dependencySet.add("'use client' boundary required")
  }

  return {
    description,
    componentCount: enriched.length,
    slots: Object.fromEntries(
      Object.entries(orderedSlots).map(([role, components]) => [
        role,
        components.map((c) => ({ id: c.id, fullName: c.fullName, complexity: c.metadata.complexity })),
      ])
    ),
    dependencies: [...dependencySet],
    directUsePolicy: 'Tailwind Plus examples are reference implementations only. Do not drop them in directly without adapting structure, accessibility, state handling, routing, data flow, and design tokens to the target app.',
    skeleton,
    referenceSources: sourceBlocks,
  }
}
