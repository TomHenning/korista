import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { DEFAULT_LANGUAGE } from '../config'
import { browserLanguages, pickLanguage, type Language } from './language'

// Load all locale JSON files
const localeModules = import.meta.glob('./locales/*/*.json', { eager: true })

// Build resources object from loaded modules
const resources: Record<string, Record<string, Record<string, unknown>>> = {}

for (const path in localeModules) {
  const match = path.match(/\.\/locales\/([^/]+)\/([^/]+)\.json$/)
  if (match) {
    const [, lng, ns] = match
    const module = localeModules[path] as { default: Record<string, unknown> }
    if (!resources[lng]) {
      resources[lng] = {}
    }
    resources[lng][ns] = module.default
  }
}

// Get list of namespaces from loaded files
const namespaces = Object.keys(resources['nb'] || {})

i18n
  .use(initReactI18next)
  .init({
    resources,
    defaultNS: 'common',
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: ['nb', 'en'],
    ns: namespaces,
    interpolation: {
      escapeValue: false,
    },
  })

// The person's own choice on this device, else the browser's, else the installation's default.
let storedLang: string | null = null
try {
  storedLang = localStorage.getItem('lang')
} catch {
  // localStorage not available
}
const initialLang = pickLanguage(storedLang, browserLanguages(), DEFAULT_LANGUAGE)

i18n.changeLanguage(initialLang)
if (typeof document !== 'undefined') document.documentElement.lang = initialLang

export const setLanguage = async (lng: Language): Promise<void> => {
  await i18n.changeLanguage(lng)
  try {
    localStorage.setItem('lang', lng)
  } catch {
    // localStorage not available
  }
  document.documentElement.lang = lng
}

export default i18n
