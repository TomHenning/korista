import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../../lib/auth'
import { listMyGroups, createPoll, type GroupOption } from './api'
import { fromOsloInput } from '../../lib/format'
import { Page, Section, Card, Button, Field, DateField, TimeField, ErrorMessage } from '../../components'
import styles from './PollEditPage.module.css'

export default function PollEditPage() {
  const { t, i18n } = useTranslation('polls')
  const { isEditor } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [groups, setGroups] = useState<GroupOption[]>([])
  const [groupId, setGroupId] = useState(searchParams.get('group') ?? '')
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState<string[]>(['', ''])
  const [multiple, setMultiple] = useState(false)
  const [closesDate, setClosesDate] = useState('')
  const [closesTime, setClosesTime] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    listMyGroups()
      .then((list) => {
        if (cancelled) return
        setGroups(list)
        setGroupId((id) => (list.some((g) => g.id === id) ? id : ''))
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handleAddOption = () => {
    if (options.length < 10) {
      setOptions([...options, ''])
    }
  }

  const handleRemoveOption = (index: number) => {
    if (options.length > 2) {
      setOptions(options.filter((_, i) => i !== index))
    }
  }

  const handleOptionChange = (index: number, value: string) => {
    setOptions(options.map((opt, i) => (i === index ? value : opt)))
  }

  const validate = (): string | null => {
    if (!groupId) return t('validationGroup')
    if (!question.trim()) return t('validationQuestion')
    if (options.length < 2 || options.some((o) => !o.trim())) return t('validationOptions')
    if (closesTime && !closesDate) return t('validationClosesDate')
    return null
  }

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const validation = validate()
    if (validation) {
      setError(validation)
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const pollId = await createPoll({
        groupId,
        question: question.trim(),
        multiple,
        // A closing day without a time closes at the end of that day
        closesAt: closesDate ? fromOsloInput(`${closesDate}T${closesTime || '23:59'}`) : null,
        options: options.map((o) => o.trim()),
      })
      navigate(`/polls/${pollId}`)
    } catch {
      setError(t('saveError'))
    } finally {
      setSubmitting(false)
    }
  }

  const displayName = (g: GroupOption): string =>
    i18n.language.startsWith('nb') ? g.nameNb : g.nameEn

  return (
    <Page width="narrow" title={t('newTitle')} backTo="/polls">
      {!isEditor ? (
        <Card>
          <p>{t('common:noAccess')}</p>
        </Card>
      ) : (
        <Section title={t('question')}>
          <form onSubmit={handleSubmit}>
            <Card>
              {error && <ErrorMessage message={error} />}

              <Field
                as="select"
                label={t('group')}
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
              >
                <option value="">{t('group')}…</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {displayName(g)}
                  </option>
                ))}
              </Field>
              {!loading && groups.length === 0 && <p className={styles.hint}>{t('noGroups')}</p>}

              <Field
                as="input"
                type="text"
                label={t('question')}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />

              {options.map((opt, index) => (
                <div key={index} className={styles.optionRow}>
                  <div className={styles.optionField}>
                    <Field
                      as="input"
                      type="text"
                      label={t('optionLabel', { n: index + 1 })}
                      value={opt}
                      onChange={(e) => handleOptionChange(index, e.target.value)}
                    />
                  </div>
                  {options.length > 2 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveOption(index)}
                      aria-label={t('removeOption', { n: index + 1 })}
                    >
                      ×
                    </Button>
                  )}
                </div>
              ))}

              <div className={styles.addOption}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleAddOption}
                  disabled={options.length >= 10 || submitting}
                >
                  {t('addOption')}
                </Button>
              </div>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={multiple}
                  onChange={(e) => setMultiple(e.target.checked)}
                />
                {t('multiple')}
              </label>

              <div className={styles.closes}>
                <DateField label={t('closesDateLabel')} value={closesDate} onChange={setClosesDate} />
                <TimeField label={t('closesTimeLabel')} value={closesTime} onChange={setClosesTime} />
              </div>

              <div className={styles.footer}>
                <Button
                  type="submit"
                  variant="primary"
                  busy={submitting}
                  disabled={loading || groups.length === 0 || submitting}
                >
                  {t('save')}
                </Button>
              </div>
            </Card>
          </form>
        </Section>
      )}
    </Page>
  )
}
