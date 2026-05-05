import fs from 'node:fs/promises'
import path from 'node:path'

const PRIMARY_CONFIG_PATH = '.twpmcp-config'

/**
 * Load project config from {projectRoot}/.twpmcp-config.
 * Returns null if the file does not exist or projectRoot is not provided.
 *
 * @param {string|null|undefined} projectRoot - Absolute path to the project root.
 * @returns {Promise<ProjectConfig|null>}
 */
export async function loadProjectConfig(projectRoot) {
  if (!projectRoot) return null

  const configPath = path.join(projectRoot, PRIMARY_CONFIG_PATH)
  try {
    const raw = await fs.readFile(configPath, 'utf8')
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * Apply project config patches to a component source string.
 *
 * Supported config keys:
 *   colorMap       - { "indigo": "brand", "violet": "brand", ... }
 *                    Replaces Tailwind color utility segments: -indigo- → -brand-
 *   routerComponent - { from: "<a href", to: "<Link href", import: "next/link" }
 *                    Replaces anchor tags and prepends an import line.
 *   iconsPackage   - string (informational only — referenced in patchSummary)
 *   customTokens   - [{ find: "string", replace: "string" }] raw string replacements
 *
 * @param {string} source - Original component source.
 * @param {ProjectConfig|null} config - Parsed project config.
 * @returns {{ patchedSource: string, patchSummary: string[] }}
 */
export function applyProjectPatches(source, config) {
  if (!config) return { patchedSource: source, patchSummary: [] }

  let out = source
  const summary = []

  // Color token remapping: replaces utility segments like -indigo- → -brand-
  if (config.colorMap && typeof config.colorMap === 'object') {
    for (const [from, to] of Object.entries(config.colorMap)) {
      if (!from || !to || from === to) continue

      // Match -<color>- and -<color>/ (opacity modifier) in utility class positions
      const pattern = new RegExp(`(?<=-)(${escapeRegex(from)})(?=[-/])`, 'g')
      let count = 0
      out = out.replace(pattern, () => {
        count++
        return to
      })
      if (count > 0) {
        summary.push(`${from} → ${to} (${count} replacement${count === 1 ? '' : 's'})`)
      }
    }
  }

  // Router component: replace <a href with the configured component
  // Uses \s+ in place of spaces so multiline JSX like <a\n    href is matched.
  if (config.routerComponent) {
    const { from, to, import: importLine } = config.routerComponent
    if (from && to) {
      const fromPattern = new RegExp(from.split(' ').map(escapeRegex).join('\\s+'), 'gs')
      const fromClose = extractClosingTag(from)
      const toClose = extractClosingTag(to)

      let count = 0
      const patched = out.replace(fromPattern, () => { count++; return to })
      if (count === 0) {
        // nothing matched — skip import and summary
      } else {
        out = patched
        if (fromClose && toClose) {
          out = out.replace(new RegExp(escapeRegex(fromClose), 'g'), toClose)
        }
        if (importLine && !out.includes(importLine)) {
          out = importLine + '\n' + out
          summary.push(`Added import: ${importLine}`)
        }
        summary.push(`${from} → ${to} (${count} instance${count === 1 ? '' : 's'})`)
      }
    }
  }

  // Custom raw token replacements
  if (Array.isArray(config.customTokens)) {
    for (const { find, replace } of config.customTokens) {
      if (!find || replace == null) continue
      if (!out.includes(find)) continue
      let count = 0
      out = out.replace(new RegExp(escapeRegex(find), 'g'), () => { count++; return replace })
      summary.push(`"${find}" → "${replace}" (${count} replacement${count === 1 ? '' : 's'})`)
    }
  }

  // Icons package — informational only, no source rewrite
  if (config.iconsPackage && out.includes('@heroicons/react')) {
    summary.push(`Note: verify Heroicons import path matches ${config.iconsPackage}`)
  }

  return { patchedSource: out, patchSummary: summary }
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function extractClosingTag(openTag) {
  // e.g. "<a href" → "</a>", "<Link href" → "</Link>"
  const match = openTag.match(/^<([A-Za-z][A-Za-z0-9.]*)/)
  return match ? `</${match[1]}>` : null
}
