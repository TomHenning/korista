import { describe, expect, it } from 'vitest'

/**
 * Every literal t('key') in the source must exist in both nb and en for the
 * namespace the file loads with useTranslation('ns'). Catches keys that render
 * as raw text such as "sections.basics". Dynamic keys (t(`x.${y}`)) are skipped.
 */

type Tree = Record<string, unknown>

const locales = import.meta.glob<Tree>('./locales/*/*.json', { eager: true, import: 'default' })
const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../test/**'], {
  eager: true,
  query: '?raw',
  import: 'default',
})

function lookup(lang: string, ns: string, key: string): boolean {
  const tree = locales[`./locales/${lang}/${ns}.json`]
  if (!tree) return false
  const parts = key.split('.')
  const last = parts.pop()!
  let node: unknown = tree
  for (const part of parts) {
    if (typeof node !== 'object' || node === null) return false
    node = (node as Tree)[part]
  }
  if (typeof node !== 'object' || node === null) return false
  const leaf = node as Tree
  // i18next plurals: count-based keys live as key_one / key_other.
  return last in leaf || `${last}_one` in leaf || `${last}_other` in leaf
}

function missingKeys(): string[] {
  const missing: string[] = []
  for (const [file, text] of Object.entries(sources)) {
    const namespaces = [...new Set([...text.matchAll(/useTranslation\(\s*'([a-zA-Z]+)'\s*\)/g)].map((m) => m[1]))]
    // Files with several namespaces or none (defaultNS 'common') are checked when unambiguous.
    if (namespaces.length > 1) continue
    const fileNs = namespaces[0] ?? 'common'
    if (!/\bt\(/.test(text)) continue
    for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z0-9_.:]+)'(?:\s*,\s*\{[^}]*?\bns:\s*'([a-zA-Z]+)')?/g)) {
      if (m[1].endsWith('.')) continue // built by concatenation: t('kind.' + x)
      const [ns, key] = m[1].includes(':') ? m[1].split(':') : [m[2] ?? fileNs, m[1]]
      for (const lang of ['nb', 'en']) {
        if (!lookup(lang, ns, key)) missing.push(`${file}: ${lang}/${ns}.json is missing "${key}"`)
      }
    }
  }
  return [...new Set(missing)].sort()
}

function dottedKeys(tree: Tree, path = ''): string[] {
  return Object.entries(tree).flatMap(([k, v]) => [
    ...(k.includes('.') ? [`${path}${k}`] : []),
    ...(typeof v === 'object' && v !== null ? dottedKeys(v as Tree, `${path}${k}/`) : []),
  ])
}

describe('translation keys used in code', () => {
  it('found source files and locales to check', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50)
    expect(Object.keys(locales).length).toBeGreaterThan(20)
  })

  it('are nested, never flat keys with dots (i18next reads a dot as nesting)', () => {
    const bad = Object.entries(locales).flatMap(([file, tree]) => dottedKeys(tree).map((k) => `${file}: ${k}`))
    expect(bad).toEqual([])
  })

  it('exist in both nb and en', () => {
    expect(missingKeys()).toEqual([])
  })
})
