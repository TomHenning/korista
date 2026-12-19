import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { getEvent, createEvents, updateEvent, deleteEvent, type EventDetail } from './api';
import { listSetlists, type SetlistSummary } from '../setlists/api';
import { listActivePracticeLists, type ActivePracticeList } from '../practiceLists/api';
import { weeklyLocalStarts } from './recurrence';
import { toOsloInput, fromOsloInput } from '../../lib/format';
import { Page, Section, Card, Field, DateField, TimeField, Button, Spinner, EmptyState, ErrorMessage, Dialog } from '../../components';
import styles from './EventEditPage.module.css';
import type { EventKind, EventInsert } from '../../types/db';

export default function EventEditPage() {
  const { t } = useTranslation('calendar');
  const { t: ts } = useTranslation('setlists');
  const { isEditor } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isCreate = !id;

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(!isCreate);
  const [error, setError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    kind: 'rehearsal' as EventKind,
    date: '',
    startTime: '',
    endTime: '',
    location: '',
    description: '',
    attendanceEnabled: true,
    repeatWeekly: '',
    setlistId: '',
    practiceListId: '',
  });

  // Setlists to choose from: the active ones, plus the linked one if it has been archived.
  const [setlists, setSetlists] = useState<SetlistSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    listSetlists()
      .then((data) => {
        if (!cancelled) setSetlists(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const setlistChoices = setlists.filter((s) => !s.archived || s.id === formData.setlistId);

  // Practice lists to choose from: the active ones, plus the event's own if it has been archived.
  const [practiceLists, setPracticeLists] = useState<ActivePracticeList[]>([]);
  useEffect(() => {
    let cancelled = false;
    listActivePracticeLists()
      .then((data) => {
        if (cancelled) return;
        setPracticeLists(data);
        // A new rehearsal practises the current list unless the editor picks another.
        const current = data.find((list) => list.isCurrent);
        if (isCreate && current) {
          setFormData((prev) => (prev.kind === 'rehearsal' && !prev.practiceListId ? { ...prev, practiceListId: current.id } : prev));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isCreate]);
  const linkedList = event?.practiceList;
  const practiceListChoices =
    linkedList && !practiceLists.some((list) => list.id === linkedList.id) ? [linkedList, ...practiceLists] : practiceLists;

  // A rehearsal works on a practice list and a concert plays a setlist; «Annet» (a seminar, a dress
  // rehearsal) may have both. A link the event already has stays in view, so saving never drops it
  // unseen. A link whose field is hidden is not saved.
  const showSetlist = formData.kind !== 'rehearsal' || Boolean(event?.setlist_id);
  const showPracticeList = formData.kind !== 'concert' || Boolean(event?.practice_list_id);
  const linkedIds = {
    setlist_id: showSetlist ? formData.setlistId || null : null,
    practice_list_id: showPracticeList ? formData.practiceListId || null : null,
  };

  function changeKind(kind: EventKind) {
    // A new event that becomes a rehearsal practises the current list unless one is chosen.
    const current = practiceLists.find((list) => list.isCurrent);
    setFormData((prev) => ({
      ...prev,
      kind,
      practiceListId:
        isCreate && kind === 'rehearsal' && !prev.practiceListId && current ? current.id : prev.practiceListId,
    }));
  }

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (isCreate) return;

    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await getEvent(id!);
        if (cancelled) return;
        if (!data) {
          setEvent(null);
        } else {
          setEvent(data);
          const startLocal = toOsloInput(data.starts_at);
          const [date, startTime] = startLocal.split('T');
          let endTime = '';
          if (data.ends_at) {
            const endLocal = toOsloInput(data.ends_at);
            endTime = endLocal.split('T')[1] ?? '';
          }
          setFormData({
            title: data.title,
            kind: data.kind,
            date,
            startTime,
            endTime,
            location: data.location ?? '',
            description: data.description ?? '',
            attendanceEnabled: data.attendance_enabled,
            repeatWeekly: '',
            setlistId: data.setlist_id ?? '',
            practiceListId: data.practice_list_id ?? '',
          });
        }
      } catch {
        if (cancelled) return;
        setError(t('loadError'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [id, t, isCreate]);

  if (!isEditor) {
    return (
      <Page width="narrow" title={isCreate ? t('newTitle') : t('editTitle')} backTo="/calendar">
        <EmptyState text={t('noAccess')} />
      </Page>
    );
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};

    if (!formData.title.trim()) {
      errors.title = t('form.required');
    }
    if (!formData.date) {
      errors.date = t('form.required');
    }
    if (!formData.startTime) {
      errors.startTime = t('form.required');
    }
    if (formData.endTime && formData.date && formData.startTime) {
      const start = new Date(`${formData.date}T${formData.startTime}`);
      const end = new Date(`${formData.date}T${formData.endTime}`);
      if (end <= start) {
        errors.endTime = t('form.endBeforeStart');
      }
    }
    if (isCreate && formData.repeatWeekly && formData.date && formData.repeatWeekly < formData.date) {
      errors.repeatWeekly = t('form.repeatBeforeStart');
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validate()) return;

    setSaving(true);
    setError(null);

    try {
      if (isCreate) {
        const firstLocal = `${formData.date}T${formData.startTime}`;
        const starts: string[] = formData.repeatWeekly
          ? weeklyLocalStarts(firstLocal, formData.repeatWeekly)
          : [firstLocal];

        const rows: EventInsert[] = starts.map((localStart) => {
          const datePart = localStart.slice(0, 10);
          const endLocal = formData.endTime ? `${datePart}T${formData.endTime}` : null;
          return {
            title: formData.title.trim(),
            kind: formData.kind,
            starts_at: fromOsloInput(localStart),
            ends_at: endLocal ? fromOsloInput(endLocal) : null,
            location: formData.location.trim() || null,
            description: formData.description.trim() || null,
            attendance_enabled: formData.attendanceEnabled,
            ...linkedIds,
          };
        });

        const created = await createEvents(rows);
        if (created.length === 1) {
          navigate(`/calendar/${created[0].id}`);
        } else {
          navigate('/calendar');
        }
      } else {
        const localStart = `${formData.date}T${formData.startTime}`;
        const endLocal = formData.endTime ? `${formData.date}T${formData.endTime}` : null;

        await updateEvent(id!, {
          title: formData.title.trim(),
          kind: formData.kind,
          starts_at: fromOsloInput(localStart),
          ends_at: endLocal ? fromOsloInput(endLocal) : null,
          location: formData.location.trim() || null,
          description: formData.description.trim() || null,
          attendance_enabled: formData.attendanceEnabled,
          ...linkedIds,
        });
        navigate(`/calendar/${id}`);
      }
    } catch {
      setError(t('form.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteEvent(id!);
      navigate('/calendar');
    } catch {
      setError(t('form.deleteError'));
    } finally {
      setDeleting(false);
      setDeleteDialogOpen(false);
    }
  }

  function handleCancel() {
    navigate('/calendar');
  }

  if (loading) {
    return (
      <Page width="narrow" title={isCreate ? t('newTitle') : t('editTitle')} backTo="/calendar">
        <Spinner />
      </Page>
    );
  }

  if (!isCreate && !event) {
    return (
      <Page width="narrow" title={t('editTitle')} backTo="/calendar">
        <EmptyState text={t('notFound')} />
      </Page>
    );
  }

  const kindOptions = [
    { value: 'rehearsal', label: t('kind.rehearsal') },
    { value: 'concert', label: t('kind.concert') },
    { value: 'other', label: t('kind.other') },
  ];

  return (
    <Page width="narrow" title={isCreate ? t('newTitle') : t('editTitle')} backTo="/calendar">
      {error && <ErrorMessage message={error} />}

      <form onSubmit={handleSubmit} noValidate>
        <Section title={t('form.sectionAbout')}>
          <Card>
            <Field
              label={t('form.title')}
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              error={formErrors.title}
              autoFocus
            />

            <Field
              label={t('form.kind')}
              as="select"
              value={formData.kind}
              onChange={(e) => changeKind(e.target.value as EventKind)}
            >
              {kindOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Field>

            {showSetlist && setlistChoices.length > 0 && (
              <Field
                label={ts('eventSetlist')}
                as="select"
                value={formData.setlistId}
                onChange={(e) => setFormData({ ...formData, setlistId: e.target.value })}
              >
                <option value="">{ts('noSetlist')}</option>
                {setlistChoices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Field>
            )}

            {showPracticeList && practiceListChoices.length > 0 && (
              <Field
                label={t('practiceList')}
                as="select"
                value={formData.practiceListId}
                onChange={(e) => setFormData({ ...formData, practiceListId: e.target.value })}
              >
                <option value="">{t('noPracticeList')}</option>
                {practiceListChoices.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </Field>
            )}

            <Field
              label={t('form.description')}
              as="textarea"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={3}
            />
          </Card>
        </Section>

        <Section title={t('form.sectionWhen')}>
          <Card>
            <DateField
              label={t('form.date')}
              value={formData.date}
              onChange={(date) => setFormData({ ...formData, date })}
              error={formErrors.date}
            />

            <div className={styles.times}>
              <TimeField
                label={t('form.startTime')}
                value={formData.startTime}
                onChange={(startTime) => setFormData({ ...formData, startTime })}
                error={formErrors.startTime}
              />
              <TimeField
                label={t('form.endTime')}
                value={formData.endTime}
                onChange={(endTime) => setFormData({ ...formData, endTime })}
                error={formErrors.endTime}
              />
            </div>

            <Field
              label={t('form.location')}
              value={formData.location}
              onChange={(e) => setFormData({ ...formData, location: e.target.value })}
            />

            {isCreate && (
              <DateField
                label={t('form.repeatWeekly')}
                value={formData.repeatWeekly}
                onChange={(repeatWeekly) => setFormData({ ...formData, repeatWeekly })}
                error={formErrors.repeatWeekly}
              />
            )}

            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={formData.attendanceEnabled}
                onChange={(e) => setFormData({ ...formData, attendanceEnabled: e.target.checked })}
              />
              {t('form.attendance')}
            </label>
          </Card>
        </Section>

        <div className={styles.footer}>
          {!isCreate && (
            <Button type="button" variant="danger" onClick={() => setDeleteDialogOpen(true)}>
              {t('form.delete')}
            </Button>
          )}
          <div className={styles.footerEnd}>
            <Button type="button" variant="secondary" onClick={handleCancel}>
              {t('actions.cancel')}
            </Button>
            <Button type="submit" busy={saving}>
              {t('actions.save')}
            </Button>
          </div>
        </div>
      </form>

      <Dialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title={t('form.deleteTitle')}
      >
        <p>{t('form.deleteText')}</p>
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setDeleteDialogOpen(false)}>
            {t('form.cancel')}
          </Button>
          <Button variant="danger" busy={deleting} onClick={handleDelete}>
            {t('form.confirmDelete')}
          </Button>
        </div>
      </Dialog>
    </Page>
  );
}
