import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

async function writeFixtureFile(baseDir, relativePath, source) {
  const filePath = path.join(baseDir, relativePath)
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, source, 'utf8')
}

export async function createTailwindPlusFixtureTree() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tailwindplus-mcp-fixture-'))
  const componentsRoot = path.join(rootDir, 'components')

  await writeFixtureFile(
    componentsRoot,
    'application-ui-v4/react/forms/input-groups/01-input-with-label.jsx',
    `export default function Example() {
  return (
    <div>
      <label htmlFor="email">Email</label>
      <input id="email" type="email" className="block w-full rounded-md border-gray-300" />
    </div>
  )
}
`,
  )

  await writeFixtureFile(
    componentsRoot,
    'application-ui-v4/react/forms/comboboxes/01-simple.jsx',
    `'use client'
import { Combobox } from '@headlessui/react'
import { ChevronUpDownIcon } from '@heroicons/react/24/outline'

export default function Example() {
  return (
    <div className="dark:bg-gray-900">
      <Combobox>
        <Combobox.Input className="w-full rounded-md border-gray-300" />
        <ChevronUpDownIcon className="h-5 w-5" />
      </Combobox>
    </div>
  )
}
`,
  )

  await writeFixtureFile(
    componentsRoot,
    'application-ui-v4/react/forms/sign-in-forms/01-simple.jsx',
    `export default function Example() {
  return (
    <form action="#" className="space-y-4">
      <input type="email" className="w-full rounded-md border-indigo-300" />
      <input type="password" className="w-full rounded-md border-indigo-300" />
      <button type="submit" className="bg-indigo-600 text-white">Sign in</button>
      <a href="/forgot-password" className="text-indigo-600">Forgot password?</a>
    </form>
  )
}
`,
  )

  await writeFixtureFile(
    componentsRoot,
    'application-ui-v4/react/overlays/modal-dialogs/01-confirmation.jsx',
    `'use client'
import { Dialog } from '@headlessui/react'

export default function Example() {
  return (
    <Dialog open={true} onClose={() => {}}>
      <Dialog.Panel>
        <Dialog.Title>Delete item?</Dialog.Title>
        <p>This action cannot be undone.</p>
      </Dialog.Panel>
    </Dialog>
  )
}
`,
  )

  await writeFixtureFile(
    componentsRoot,
    'application-ui-v4/react/navigation/breadcrumbs/01-with-icon.jsx',
    `export default function Example() {
  return (
    <nav aria-label="Breadcrumb">
      <a href="/">Home</a>
      <a href="/settings">Settings</a>
    </nav>
  )
}
`,
  )

  await writeFixtureFile(
    componentsRoot,
    'application-ui-v4/react/page-examples/home-screens/01-dashboard.jsx',
    `export default function Example() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-gray-200 p-4">Dashboard</header>
      <main className="p-6">
        <h1 className="text-xl font-semibold">Welcome back</h1>
      </main>
    </div>
  )
}
`,
  )

  return {
    rootDir,
    componentsRoot,
    cleanup: async () => {
      await fs.rm(rootDir, { recursive: true, force: true })
    },
  }
}

export async function createProjectRootWithConfig(config) {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'tailwindplus-mcp-project-'))
  await fs.writeFile(path.join(projectRoot, '.twpmcp-config'), JSON.stringify(config, null, 2), 'utf8')

  return {
    projectRoot,
    cleanup: async () => {
      await fs.rm(projectRoot, { recursive: true, force: true })
    },
  }
}