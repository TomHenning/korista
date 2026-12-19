import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import { useEffect, useState } from 'react'
import { getPoll, vote } from './api'
import { Page, Button, Spinner, EmptyState, ErrorMessage, Card, Section, List, ListItem, Pill } from '../../components'
import styles from './PollPage.module.css'

interface PollData {
  id: string
  groupId: string
  question: string
  multiple: boolean
  closesAt: string | null
  isOpen: boolean
  options: { id: string; label: string; position: number }[]
  myOptionIds: string[]
  results: { optionId: string; votes: number; percent: number }[]
  totalVotes: number
}

export default function PollPage() {
  const { t } = useTranslation('polls')
  const { id } = useParams<{ id: string }>()
  const [poll, setPoll] = useState<PollData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [saving, setSaving] = useState(false)
  const [voteError, setVoteError] = useState<string | null>(null)
  const [voteSuccess, setVoteSuccess] = useState(false)

  // What the user has ticked now; poll.myOptionIds is the vote stored in the database.
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const handleVote = async () => {
    if (!poll || selectedIds.length === 0) return
    setSaving(true)
    setVoteError(null)
    try {
      await vote(poll.id, selectedIds)
      setVoteSuccess(true)
      // Reload poll data
      const updated = await getPoll(poll.id)
      setPoll(updated)
      setSelectedIds(updated.myOptionIds)
    } catch {
      setVoteError(t('voteError'))
    } finally {
      setSaving(false)
    }
  }

  const toggleSelection = (optionId: string) => {
    if (!poll) return
    const newSelected = poll.multiple
      ? selectedIds.includes(optionId)
        ? selectedIds.filter((id) => id !== optionId)
        : [...selectedIds, optionId]
      : [optionId]
    setSelectedIds(newSelected)
    setVoteSuccess(false)
  }

  useEffect(() => {
    if (!id) return
    getPoll(id)
      .then((data) => {
        setPoll(data)
        setSelectedIds(data.myOptionIds)
      })
      .catch((e) => {
        if (e.message === 'Poll not found.') {
          setNotFound(true)
        } else {
          setError(t('loadError'))
        }
      })
      .finally(() => setLoading(false))
  }, [id])

  if (loading) {
    return (
      <Page title={t('pollTitle')}>
        <Spinner />
      </Page>
    )
  }

  if (notFound) {
    return (
      <Page title={t('pollTitle')}>
        <Card>
          <EmptyState text={t('notFound')} />
        </Card>
      </Page>
    )
  }

  if (error || !poll) {
    return (
      <Page title={t('pollTitle')}>
        <ErrorMessage message={error ?? t('notFound')} onRetry={() => window.location.reload()} />
      </Page>
    )
  }

  const hasVoted = poll.myOptionIds.length > 0
  const showResults = !poll.isOpen || hasVoted
  const unchanged =
    selectedIds.length === poll.myOptionIds.length &&
    selectedIds.every((optionId) => poll.myOptionIds.includes(optionId))

  return (
    <Page title={t('pollTitle')} backTo="/polls">
      <Section title={poll.question}>
        {poll.isOpen ? (
          <>
            <Card>
              <fieldset className={styles.choices} disabled={!poll.isOpen}>
                <legend className={styles.legend}>{poll.multiple ? t('chooseMany') : t('chooseOne')}</legend>
                <p className={styles.hint}>{t('votesVisible')}</p>
                {poll.options.map((opt) => {
                  const isSelected = selectedIds.includes(opt.id)
                  return (
                    <label key={opt.id} className={`${styles.option} ${isSelected ? styles.optionChecked : ''}`}>
                      <input
                        type={poll.multiple ? 'checkbox' : 'radio'}
                        id={opt.id}
                        name="poll-option"
                        checked={isSelected}
                        onChange={() => toggleSelection(opt.id)}
                      />
                      {opt.label}
                    </label>
                  )
                })}
              </fieldset>

              {voteError && <p className={styles.error}>{voteError}</p>}
              {voteSuccess && <p className={styles.muted}>{t('voteSaved')}</p>}
            </Card>

            <div className={styles.footer}>
              <Button
                variant="primary"
                onClick={handleVote}
                disabled={selectedIds.length === 0 || unchanged}
                busy={saving}
              >
                {hasVoted ? t('changeVote') : t('vote')}
              </Button>
            </div>
          </>
        ) : (
          <Card>
            <p>{t('closedInfo')}</p>
          </Card>
        )}

        {showResults && (
          <Section title={t('results')}>
            <Card>
              {poll.options.map((opt) => {
                const result = poll.results.find((r) => r.optionId === opt.id) ?? { votes: 0, percent: 0 }
                return (
                  <div key={opt.id} className={styles.resultRow}>
                    <span className={styles.resultLabel}>{opt.label}</span>
                    <progress className={styles.bar} max={100} value={result.percent} aria-label={t('votes', { count: result.votes })} />
                    <span className={styles.resultMeta}>{t('votes', { count: result.votes })} ({result.percent} %)</span>
                  </div>
                )
              })}
            </Card>
          </Section>
        )}
      </Section>
    </Page>
  )
}
