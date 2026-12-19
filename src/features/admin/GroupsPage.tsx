import { useState, useEffect, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Page,
  Section,
  Card,
  Button,
  Field,
  List,
  ListItem,
  Pill,
  Dialog,
  ErrorMessage,
  Spinner,
  EmptyState,
} from '../../components';
import styles from './admin.module.css';
import type { Group, Profile } from '../../types/db';
import {
  listGroups,
  createCustomGroup,
  renameGroup,
  deleteGroup,
  listGroupMemberIds,
  addGroupMember,
  removeGroupMember,
  listMembers,
} from './api';

const SLUG_PATTERN = /^[a-z0-9-]+$/;

export default function GroupsPage() {
  const { t } = useTranslation('admin');
  const [groups, setGroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
  const [showMembersDialog, setShowMembersDialog] = useState(false);
  const [groupMemberIds, setGroupMemberIds] = useState<string[]>([]);
  const [addMemberId, setAddMemberId] = useState('');

  // Create form state
  const [createNameNb, setCreateNameNb] = useState('');
  const [createNameEn, setCreateNameEn] = useState('');
  const [createSlug, setCreateSlug] = useState('');

  // Rename form state
  const [renameNameNb, setRenameNameNb] = useState('');
  const [renameNameEn, setRenameNameEn] = useState('');

  const errorMessage = (e: unknown): string =>
    e instanceof Error ? e.message : t('loadError');

  const refreshGroups = async () => {
    try {
      setGroups(await listGroups());
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const refreshGroupMemberIds = async (groupId: string) => {
    try {
      setGroupMemberIds(await listGroupMemberIds(groupId));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [groupData, memberData] = await Promise.all([listGroups(), listMembers()]);
      setGroups(groupData);
      setMembers(memberData);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const closeDialog = () => {
    setShowMembersDialog(false);
    setSelectedGroup(null);
    setAddMemberId('');
  };

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!SLUG_PATTERN.test(createSlug) || !createNameNb.trim()) return;
    try {
      await createCustomGroup({
        slug: createSlug,
        name_nb: createNameNb.trim(),
        name_en: createNameEn.trim() || createNameNb.trim(),
      });
      setCreateNameNb('');
      setCreateNameEn('');
      setCreateSlug('');
      await refreshGroups();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleRenameGroup = async () => {
    if (!selectedGroup) return;
    try {
      await renameGroup(selectedGroup.id, renameNameNb.trim(), renameNameEn.trim());
      closeDialog();
      await refreshGroups();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleDeleteGroup = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteGroup(deleteTarget.id);
      setDeleteTarget(null);
      await refreshGroups();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  const handleOpenMembers = async (group: Group) => {
    setSelectedGroup(group);
    setRenameNameNb(group.name_nb);
    setRenameNameEn(group.name_en);
    setAddMemberId('');
    setShowMembersDialog(true);
    await refreshGroupMemberIds(group.id);
  };

  const handleAddMember = async () => {
    if (!selectedGroup || !addMemberId) return;
    try {
      await addGroupMember(selectedGroup.id, addMemberId);
      setAddMemberId('');
      await refreshGroupMemberIds(selectedGroup.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selectedGroup) return;
    try {
      await removeGroupMember(selectedGroup.id, userId);
      await refreshGroupMemberIds(selectedGroup.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const getGroupKindLabel = (kind: Group['kind']): string => {
    switch (kind) {
      case 'all':
        return t('all');
      case 'admins':
        return t('admins');
      case 'voice':
        return t('voiceGroup');
      case 'custom':
        return t('custom');
      default:
        return kind;
    }
  };

  const isBuiltIn = (kind: Group['kind']): boolean =>
    kind === 'all' || kind === 'admins' || kind === 'voice';

  // Built-in groups fill themselves (same rules as in_group() in the database); only custom groups have a member list
  const autoMembers = (g: Group): Profile[] =>
    members.filter(
      (m) =>
        m.status === 'active' &&
        (g.kind === 'all' ||
          (g.kind === 'admins' && m.role === 'admin') ||
          (g.kind === 'voice' && m.voice_part === g.voice_part))
    );

  if (loading) {
    return (
      <Page title={t('groups')} backTo="/more">
        <Spinner />
      </Page>
    );
  }

  const candidates = members.filter((m) => !groupMemberIds.includes(m.id));
  const currentMembers = members.filter((m) => groupMemberIds.includes(m.id));

  return (
    <Page title={t('groups')} backTo="/more">
      {error && <ErrorMessage message={error} onRetry={loadAll} />}

      <div className={styles.block}>
        {groups.length === 0 ? (
          <Card>
            <EmptyState text={t('emptyGroups')} />
          </Card>
        ) : (
          <Card padded={false}>
            <ul className={styles.rows}>
              {groups.map((g) => (
                <li key={g.id} className={styles.row}>
                  <div className={styles.rowHead}>
                    <div className={styles.rowBody}>
                      <span className={styles.rowTitle}>{g.name_nb}</span>
                      {g.name_en && g.name_en !== g.name_nb && (
                        <span className={styles.rowMeta}>{g.name_en}</span>
                      )}
                      {isBuiltIn(g.kind) && (
                        <span className={styles.rowMeta}>{t('autoMembers', { count: autoMembers(g).length })}</span>
                      )}
                    </div>
                    {getGroupKindLabel(g.kind) !== g.name_nb && (
                      <Pill tone={g.kind === 'custom' ? 'brand' : 'neutral'}>{getGroupKindLabel(g.kind)}</Pill>
                    )}
                  </div>
                  <div className={styles.rowActions}>
                    {g.kind === 'custom' && (
                      <Button variant="ghost" size="sm" onClick={() => void handleOpenMembers(g)}>
                        {t('manageGroup')}
                      </Button>
                    )}
                    {g.kind === 'admins' && (
                      <Button variant="ghost" size="sm" onClick={() => void handleOpenMembers(g)}>
                        {t('renameGroup')}
                      </Button>
                    )}
                    <span className={styles.spacer} />
                    {!isBuiltIn(g.kind) && (
                      <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(g)}>
                        {t('delete')}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <Section title={t('newGroup')}>
        <Card>
          <form onSubmit={handleCreateGroup}>
            <div className={styles.pair}>
              <Field
                type="text"
                label={t('nameNorwegian')}
                value={createNameNb}
                onChange={(e) => setCreateNameNb(e.target.value)}
              />
              <Field
                type="text"
                label={t('nameEnglish')}
                value={createNameEn}
                onChange={(e) => setCreateNameEn(e.target.value)}
              />
            </div>
            <Field
              type="text"
              label={t('slug')}
              value={createSlug}
              onChange={(e) => setCreateSlug(e.target.value)}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
            />
            <p className={styles.fieldHint}>{t('slugHint')}</p>
            <div className={styles.formFooter}>
              <Button type="submit" disabled={!SLUG_PATTERN.test(createSlug) || !createNameNb.trim()}>
                {t('create')}
              </Button>
            </div>
          </form>
        </Card>
      </Section>

      {showMembersDialog && selectedGroup && (
        <Dialog open={showMembersDialog} onClose={closeDialog} title={selectedGroup.name_nb}>
          <div className={styles.dialogBlock}>
            <div className={styles.pair}>
              <Field
                type="text"
                label={t('nameNorwegian')}
                value={renameNameNb}
                onChange={(e) => setRenameNameNb(e.target.value)}
              />
              <Field
                type="text"
                label={t('nameEnglish')}
                value={renameNameEn}
                onChange={(e) => setRenameNameEn(e.target.value)}
              />
            </div>
            <div className={styles.formFooter}>
              <Button variant="secondary" size="sm" onClick={() => void handleRenameGroup()}>
                {t('save')}
              </Button>
            </div>
          </div>

          {selectedGroup.kind === 'custom' ? (
            <>
              <div className={styles.dialogBlock}>
                <div className={styles.withButton}>
                  <Field
                    as="select"
                    label={t('addMember')}
                    value={addMemberId}
                    onChange={(e) => setAddMemberId(e.target.value)}
                  >
                    <option value="">{t('chooseMember')}</option>
                    {candidates.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name}
                      </option>
                    ))}
                  </Field>
                  <Button variant="secondary" disabled={!addMemberId} onClick={() => void handleAddMember()}>
                    {t('addMember')}
                  </Button>
                </div>
              </div>

              <h3 className={styles.dialogHeading}>{t('groupMembers', { count: currentMembers.length })}</h3>
              {currentMembers.length === 0 ? (
                <p className={styles.dialogNote}>{t('emptyGroupMembers')}</p>
              ) : (
                <List>
                  {currentMembers.map((m) => (
                    <ListItem
                      key={m.id}
                      title={m.full_name}
                      end={
                        <Button variant="ghost" size="sm" onClick={() => void handleRemoveMember(m.id)}>
                          {t('remove')}
                        </Button>
                      }
                    />
                  ))}
                </List>
              )}
            </>
          ) : (
            <p className={styles.dialogNote}>{t('autoMembersNote')}</p>
          )}
        </Dialog>
      )}

      <Dialog open={deleteTarget !== null} onClose={() => setDeleteTarget(null)} title={t('deleteGroupTitle')}>
        <p>{t('deleteGroupText', { name: deleteTarget?.name_nb ?? '' })}</p>
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            {t('cancel')}
          </Button>
          <Button variant="danger" busy={deleting} onClick={() => void handleDeleteGroup()}>
            {t('delete')}
          </Button>
        </div>
      </Dialog>
    </Page>
  );
}
