import { expect, test } from 'vitest'

test('tests run without the installation settings', () => {
  const settings = Object.keys(import.meta.env).filter(
    (name) => name.startsWith('VITE_') && name !== 'VITE_APP_VERSION',
  )
  expect(settings).toEqual([])
})
