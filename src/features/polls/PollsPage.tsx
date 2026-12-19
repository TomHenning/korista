import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useEffect, useState } from 'react'
import { useAuth } from '../../lib/auth'
import { formatDate } from '../../lib/format'
import { listPolls, PollWithDetails } from './api'
import { Page, Spinner, EmptyState, ErrorMessage, List, ListItem, Pill, Card, Section } from '../../components'
import styles from './PollsPage.module.css'

export default function PollsPage() {
  const { t } = useTranslation('polls')
  const { isEditor } = useAuth()
  const [polls, setPolls] = useState<PollWithDetails[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listPolls()
      .then(setPolls)
      .catch(() => setError(t('loadError')))
      .finally(() => setLoading(false))
  }, [])

  const actions = isEditor && <Link to="/polls/new">{t('newPoll')}</Link>
  const openPolls = polls.filter((p) => p.isOpen)
  const closedPolls = polls.filter((p) => !p.isOpen)

  if (loading) {
    return (
      <Page title={t('title')} actions={actions}>
        <Spinner />
      </Page>
    )
  }

  if (error) {
    return (
      <Page title={t('title')} actions={actions}>
        <ErrorMessage message={error} onRetry={() => window.location.reload()} />
      </Page>
    )
  }

  if (polls.length === 0) {
    return (
      <Page title={t('title')} actions={actions}>
        <Card className={styles.emptyCard}>
          <EmptyState text={t('noPolls')} />
        </Card>
      </Page>
    )
  }

  return (
    <Page title={t('title')} actions={actions}>
      {openPolls.length > 0 && (
        <Section title={t('open')}>
          <List>
            {openPolls.map((poll) => (
              <ListItem
                key={poll.id}
                to={`/polls/${poll.id}`}
                title={poll.question}
                subtitle={`${poll.groupName} · ${poll.closesAt ? t('closesAt', { date: formatDate(poll.closesAt) }) : t('noClose')}`}
                end={<Pill tone={poll.hasVoted ? 'neutral' : 'brand'}>{poll.hasVoted ? t('votedYes') : t('vote')}</Pill>}
              />
            ))}
          </List>
        </Section>
      )}

      {closedPolls.length > 0 && (
        <Section title={t('closed')}>
          <List>
            {closedPolls.map((poll) => (
              <ListItem
                key={poll.id}
                to={`/polls/${poll.id}`}
                title={poll.question}
                subtitle={`${poll.groupName} · ${poll.closesAt ? t('closesAt', { date: formatDate(poll.closesAt) }) : t('noClose')}`}
                end={<Pill tone="neutral">{t('closed')}</Pill>}
              />
            ))}
          </List>
        </Section>
      )}
    </Page>
  )
}
