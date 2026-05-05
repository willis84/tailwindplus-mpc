import assert from 'node:assert/strict'
import { describe, it, before, after } from 'node:test'

import { buildTailwindPlusIndex } from './indexer.mjs'
import { scaffoldFeature } from './scaffolder.mjs'
import { createProjectRootWithConfig, createTailwindPlusFixtureTree } from './test-fixtures.mjs'

let allComponents
let fixture
let projectConfigFixture

describe('scaffoldFeature', () => {
  before(async () => {
    fixture = await createTailwindPlusFixtureTree()
    projectConfigFixture = await createProjectRootWithConfig({
      colorMap: {
        indigo: 'primary',
      },
    })

    allComponents = await buildTailwindPlusIndex(fixture.componentsRoot, 'react')
  })

  after(async () => {
    await fixture.cleanup()
    await projectConfigFixture.cleanup()
  })

  it('returns a result with required top-level keys', async () => {
    const result = await scaffoldFeature(allComponents, 'sign in form with email and password', null, 5)
    assert.ok(result.description)
    assert.ok(result.componentCount >= 1)
    assert.ok(typeof result.slots === 'object')
    assert.ok(typeof result.skeleton === 'string')
    assert.ok(Array.isArray(result.referenceSources))
    assert.ok(Array.isArray(result.dependencies))
    assert.ok(result.directUsePolicy)
  })

  it('skeleton contains the feature description', async () => {
    const result = await scaffoldFeature(allComponents, 'user profile settings page', null, 6)
    assert.ok(result.skeleton.includes('user profile settings page'))
  })

  it('skeleton contains TODO markers', async () => {
    const result = await scaffoldFeature(allComponents, 'settings page with danger zone', null, 6)
    assert.ok(result.skeleton.includes('TODO'))
  })

  it('referenceSources contains patched source blocks', async () => {
    const result = await scaffoldFeature(allComponents, 'modal confirmation delete', null, 4)
    assert.ok(result.referenceSources.length > 0)
    const first = result.referenceSources[0]
    assert.ok(first.patchedSource.includes('export default'))
    assert.ok(first.role)
    assert.ok(first.adaptNote)
    assert.ok(first.fileName.endsWith('.jsx'))
    assert.ok(first.exportName)
  })

  it('applies project token patches when projectRoot is provided', async () => {
    const result = await scaffoldFeature(allComponents, 'sign in form', projectConfigFixture.projectRoot, 3)
    const allSource = result.referenceSources.map((s) => s.patchedSource).join('')
    // With project config, indigo should be patched to primary.
    assert.ok(!allSource.includes('bg-indigo-600'),
      'expected bg-indigo-600 to be patched to bg-primary-600')
    assert.ok(allSource.includes('primary'))
  })

  it('does not patch when projectRoot is null', async () => {
    const result = await scaffoldFeature(allComponents, 'sign in form', null, 3)
    const allSource = result.referenceSources.map((s) => s.patchedSource).join('')
    // Without config, indigo should remain
    assert.ok(allSource.includes('indigo'))
  })

  it('deduplicates components from the same group', async () => {
    const result = await scaffoldFeature(allComponents, 'modal dialog overlay', null, 8)
    // slot groups should not have more than one component from the same section/group pair
    const ids = Object.values(result.slots).flat().map((c) => c.id)
    const unique = new Set(ids)
    assert.equal(ids.length, unique.size, 'duplicate component ids found in slots')
  })

  it('slot keys are recognised role names', async () => {
    const result = await scaffoldFeature(allComponents, 'settings page with profile form and danger zone modal', null, 8)
    const knownRoles = new Set(['layout-shell', 'modal', 'drawer', 'notification', 'alert',
      'navigation', 'auth-form', 'settings-form', 'upload', 'stats', 'feed',
      'table', 'list', 'empty-state', 'badge', 'action', 'form', 'component'])
    for (const role of Object.keys(result.slots)) {
      assert.ok(knownRoles.has(role), `unexpected role: ${role}`)
    }
  })
})
