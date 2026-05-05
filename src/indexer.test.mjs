import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildTailwindPlusIndex,
  getComponentById,
  listComponentTaxonomy,
  searchTailwindPlusIndex,
} from './indexer.mjs'
import { createTailwindPlusFixtureTree } from './test-fixtures.mjs'

let fixture

test.before(async () => {
  fixture = await createTailwindPlusFixtureTree()
})

test.after(async () => {
  await fixture.cleanup()
})

test('buildTailwindPlusIndex indexes component metadata from the .tailwindplus tree', async () => {
  const components = await buildTailwindPlusIndex(fixture.componentsRoot, 'react')
  const target = components.find(
    (component) => component.relativePath === 'application-ui-v4/react/forms/input-groups/01-input-with-label.jsx',
  )

  assert.ok(target)
  assert.equal(target.category, 'Application UI')
  assert.equal(target.section, 'Forms')
  assert.equal(target.group, 'Input Groups')
  assert.equal(target.name, 'Input with Label')
  assert.equal(target.fullName, 'Application UI.Forms.Input Groups.Input with Label')
})

test('searchTailwindPlusIndex finds components by keyword', async () => {
  const components = await buildTailwindPlusIndex(fixture.componentsRoot, 'react')
  const results = searchTailwindPlusIndex(components, 'input with label')

  assert.ok(results.some((component) => component.relativePath.endsWith('01-input-with-label.jsx')))
})

test('getComponentById resolves both id and fullName', async () => {
  const components = await buildTailwindPlusIndex(fixture.componentsRoot, 'react')
  const byPath = getComponentById(components, 'application-ui-v4/react/forms/input-groups/01-input-with-label.jsx')
  const byName = getComponentById(components, 'Application UI.Forms.Input Groups.Input with Label')

  assert.ok(byPath)
  assert.ok(byName)
  assert.equal(byPath.id, byName.id)
})

test('buildTailwindPlusIndex extracts useful component metadata for selection', async () => {
  const components = await buildTailwindPlusIndex(fixture.componentsRoot, 'react')
  const combobox = getComponentById(components, 'application-ui-v4/react/forms/comboboxes/01-simple.jsx')

  assert.ok(combobox)
  assert.equal(combobox.metadata.isClientComponent, true)
  assert.equal(combobox.metadata.usesHeadlessUi, true)
  assert.equal(combobox.metadata.usesHeroicons, true)
  assert.equal(combobox.metadata.supportsDarkMode, true)
  assert.ok(combobox.metadata.tags.includes('form'))
  assert.ok(combobox.metadata.tags.includes('input'))
  assert.ok(combobox.metadata.tags.includes('combobox'))
  assert.ok(combobox.metadata.dependencies.includes('@headlessui/react'))
  assert.equal(combobox.metadata.guidance.directUse, 'avoid')
  assert.match(combobox.metadata.guidance.warning, /reference implementations only/i)
})

test('searchTailwindPlusIndex ranks intent-heavy matches before generic ones', async () => {
  const components = await buildTailwindPlusIndex(fixture.componentsRoot, 'react')
  const results = searchTailwindPlusIndex(components, 'login sign in auth form')

  assert.ok(results.length > 0)
  assert.equal(results[0].relativePath, 'application-ui-v4/react/forms/sign-in-forms/01-simple.jsx')
})

test('listComponentTaxonomy summarizes categories, sections, and groups', async () => {
  const components = await buildTailwindPlusIndex(fixture.componentsRoot, 'react')
  const taxonomy = listComponentTaxonomy(components)

  assert.ok(taxonomy.categories.includes('Application UI'))
  assert.ok(taxonomy.sectionsByCategory['Application UI'].includes('Forms'))
  assert.ok(taxonomy.groupsBySection['Application UI/Forms'].includes('Input Groups'))
})
