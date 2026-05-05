import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { applyProjectPatches, loadProjectConfig } from './patcher.mjs'

// ─── loadProjectConfig ────────────────────────────────────────────────────────

describe('loadProjectConfig', () => {
  it('returns null when projectRoot is null', async () => {
    const config = await loadProjectConfig(null)
    assert.equal(config, null)
  })

  it('returns null when projectRoot is undefined', async () => {
    const config = await loadProjectConfig(undefined)
    assert.equal(config, null)
  })

  it('returns null when config file does not exist', async () => {
    const config = await loadProjectConfig('/tmp/does-not-exist-xyz')
    assert.equal(config, null)
  })
})

// ─── applyProjectPatches — no config ─────────────────────────────────────────

describe('applyProjectPatches with no config', () => {
  it('returns source unchanged when config is null', () => {
    const source = 'const x = "bg-indigo-600"'
    const { patchedSource, patchSummary } = applyProjectPatches(source, null)
    assert.equal(patchedSource, source)
    assert.deepEqual(patchSummary, [])
  })
})

// ─── colorMap ─────────────────────────────────────────────────────────────────

describe('applyProjectPatches — colorMap', () => {
  it('replaces color utility segments', () => {
    const source = 'className="bg-indigo-600 hover:bg-indigo-500 text-indigo-700"'
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      colorMap: { indigo: 'brand' },
    })
    assert.equal(patchedSource, 'className="bg-brand-600 hover:bg-brand-500 text-brand-700"')
    assert.ok(patchSummary.some((s) => s.includes('indigo → brand')))
  })

  it('replaces color opacity modifiers', () => {
    const source = 'bg-indigo/20 text-indigo/80'
    const { patchedSource } = applyProjectPatches(source, {
      colorMap: { indigo: 'brand' },
    })
    assert.equal(patchedSource, 'bg-brand/20 text-brand/80')
  })

  it('does not replace color names in plain text strings', () => {
    const source = '"indigo is a color"'
    const { patchedSource } = applyProjectPatches(source, {
      colorMap: { indigo: 'brand' },
    })
    // "indigo" not preceded by "-" so should not match
    assert.equal(patchedSource, source)
  })

  it('handles multiple color mappings', () => {
    const source = 'bg-indigo-600 text-violet-500 border-gray-200'
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      colorMap: { indigo: 'brand', violet: 'brand', gray: 'neutral' },
    })
    assert.equal(patchedSource, 'bg-brand-600 text-brand-500 border-neutral-200')
    assert.equal(patchSummary.filter((s) => s.includes('→')).length, 3)
  })

  it('skips identity mappings (from === to)', () => {
    const source = 'bg-indigo-600'
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      colorMap: { indigo: 'indigo' },
    })
    assert.equal(patchedSource, source)
    assert.deepEqual(patchSummary, [])
  })
})

// ─── routerComponent ──────────────────────────────────────────────────────────

describe('applyProjectPatches — routerComponent', () => {
  it('replaces multiline anchor tags (JSX style)', () => {
    const source = '<a\n    href="/home"\n    className="text-primary-600"\n  >\n    Home\n  </a>'
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      routerComponent: { from: '<a href', to: '<Link href', import: "import Link from 'next/link'" },
    })
    assert.ok(patchedSource.includes('<Link href'))
    assert.ok(patchedSource.includes('</Link>'))
    assert.ok(!patchedSource.includes('</a>'))
    assert.ok(patchedSource.startsWith("import Link from 'next/link'"))
    assert.ok(patchSummary.some((s) => s.includes('<a href → <Link href')))
  })

  it('replaces anchor tags and closing tags', () => {
    const source = '<a href="/home">Home</a>'
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      routerComponent: { from: '<a href', to: '<Link href', import: "import Link from 'next/link'" },
    })
    assert.ok(patchedSource.includes('<Link href'))
    assert.ok(patchedSource.includes('</Link>'))
    assert.ok(!patchedSource.includes('</a>'))
    assert.ok(patchedSource.startsWith("import Link from 'next/link'"))
    assert.ok(patchSummary.some((s) => s.includes('<a href → <Link href')))
    assert.ok(patchSummary.some((s) => s.includes("import Link from 'next/link'")))
  })

  it('does not add import twice if already present', () => {
    const importLine = "import Link from 'next/link'"
    const source = `${importLine}\n<a href="/home">Home</a>`
    const { patchedSource } = applyProjectPatches(source, {
      routerComponent: { from: '<a href', to: '<Link href', import: importLine },
    })
    const count = (patchedSource.match(/import Link from 'next\/link'/g) || []).length
    assert.equal(count, 1)
  })

  it('skips router patching when source has no matching tag', () => {
    const source = 'const x = 1'
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      routerComponent: { from: '<a href', to: '<Link href' },
    })
    assert.equal(patchedSource, source)
    assert.deepEqual(patchSummary, [])
  })
})

// ─── customTokens ─────────────────────────────────────────────────────────────

describe('applyProjectPatches — customTokens', () => {
  it('applies raw string replacements', () => {
    const source = 'rounded-md border border-gray-300'
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      customTokens: [{ find: 'rounded-md', replace: 'rounded-lg' }],
    })
    assert.equal(patchedSource, 'rounded-lg border border-gray-300')
    assert.ok(patchSummary.some((s) => s.includes('"rounded-md" → "rounded-lg"')))
  })

  it('skips tokens that do not appear in source', () => {
    const source = 'const x = 1'
    const { patchSummary } = applyProjectPatches(source, {
      customTokens: [{ find: 'not-present', replace: 'something' }],
    })
    assert.deepEqual(patchSummary, [])
  })
})

// ─── combined ─────────────────────────────────────────────────────────────────

describe('applyProjectPatches — combined config', () => {
  it('applies all patch types in order', () => {
    const source = `<a href="/settings" className="text-indigo-600 rounded-md">Settings</a>`
    const { patchedSource, patchSummary } = applyProjectPatches(source, {
      colorMap: { indigo: 'brand' },
      routerComponent: { from: '<a href', to: '<Link href', import: "import Link from 'next/link'" },
      customTokens: [{ find: 'rounded-md', replace: 'rounded-lg' }],
    })
    assert.ok(patchedSource.includes('text-brand-600'))
    assert.ok(patchedSource.includes('<Link href'))
    assert.ok(patchedSource.includes('rounded-lg'))
    assert.ok(patchSummary.length >= 3)
  })
})
