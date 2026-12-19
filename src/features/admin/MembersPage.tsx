import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Page,
  Field,
  Tabs,
  List,
  ListItem,
  Pill,
  Spinner,
  EmptyState,
  ErrorMessage,
} from '../../components';
import type { Profile, VoicePart } from '../../types/db';
import {
  listMembers,
  approveMember,
  updateMember,
  type MemberStatus,
} from './api';
import { MemberDialog } from './MemberDialog';
import { useVoiceParts } from '../../lib/voiceParts';
import styles from './admin.module.css';

export default function MembersPage() {
  const { t } = useTranslation('admin');
  const voiceParts = useVoiceParts();
  const [members, setMembers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('waiting');
  // Open on "Aktive" when nobody is waiting; after that the admin's choice stands.
  const firstLoad = useRef(true);
  const [selectedMember, setSelectedMember] = useState<Profile | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listMembers();
      setMembers(data);
      if (firstLoad.current) {
        firstLoad.current = false;
        if (!data.some((m) => m.status === 'pending')) setActiveTab('active');
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : t('loadError');
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const handleSave = () => {
    setDialogOpen(false);
    setSelectedMember(null);
    loadMembers();
  };

  const handleMemberClick = (member: Profile) => {
    setSelectedMember(member);
    setDialogOpen(true);
  };

  const filteredMembers = members.filter((m) =>
    m.full_name.toLowerCase().includes(search.trim().toLowerCase())
  );

  const waitingMembers = filteredMembers
    .filter((m) => m.status === 'pending')
    .sort((a, b) => {
      const aRequested = a.approval_requested_at ? new Date(a.approval_requested_at).getTime() : 0;
      const bRequested = b.approval_requested_at ? new Date(b.approval_requested_at).getTime() : 0;
      if (aRequested !== bRequested) {
        return bRequested - aRequested;
      }
      return a.full_name.localeCompare(b.full_name);
    });

  const activeMembers = filteredMembers.filter((m) => m.status === 'active');

  const inactiveMembers = filteredMembers.filter((m) => m.status === 'inactive');

  const getVoicePartLabel = (vp: VoicePart | null): string => {
    if (!vp) return t('none');
    return voiceParts.label(vp);
  };

  const getRoleLabel = (role: string): string => {
    return t(`roles.${role}`, { defaultValue: role });
  };

  const renderMemberRow = (member: Profile) => (
    <ListItem
      key={member.id}
      onClick={() => handleMemberClick(member)}
      title={member.full_name}
      subtitle={member.status === 'pending' ? t('approvalRequested') : getVoicePartLabel(member.voice_part)}
      end={member.role !== 'member' ? <Pill tone="brand">{getRoleLabel(member.role)}</Pill> : undefined}
    />
  );

  const renderActiveMembersGrouped = () => {
    // The choir's parts in order, then parts no longer in the list, then members without one
    const known = voiceParts.parts.map((p) => p.code);
    const stray = [...new Set(activeMembers.map((m) => m.voice_part))].filter(
      (vp): vp is VoicePart => vp !== null && !known.includes(vp)
    );
    const order: (VoicePart | null)[] = [...known, ...stray, null];
    return order.map((vp) => {
      const groupMembers = activeMembers.filter((m) => m.voice_part === vp);
      if (groupMembers.length === 0) return null;
      const groupLabel = vp ? voiceParts.label(vp) : t('none');
      return (
        <div key={vp || 'none'}>
          <h3 className={styles.listHeading}>{groupLabel}</h3>
          <List>
            {groupMembers.map(renderMemberRow)}
          </List>
        </div>
      );
    });
  };

  if (loading) {
    return (
      <Page title={t('members')} backTo="/more">
        <Spinner />
      </Page>
    );
  }

  if (error) {
    return (
      <Page title={t('members')} backTo="/more">
        <ErrorMessage message={error} onRetry={loadMembers} />
      </Page>
    );
  }

  return (
    <>
      <Page title={t('members')} backTo="/more">
        <Field
          type="search"
          label={t('searchName')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Tabs
          tabs={[
            { id: 'waiting', label: `${t('waiting')} (${waitingMembers.length})` },
            { id: 'active', label: `${t('active')} (${activeMembers.length})` },
            { id: 'inactive', label: `${t('inactive')} (${inactiveMembers.length})` },
          ]}
          value={activeTab}
          onChange={setActiveTab}
        />
        {activeTab === 'waiting' && (
          waitingMembers.length === 0 ? (
            <EmptyState text={t('emptyWaiting')} />
          ) : (
            <List>{waitingMembers.map(renderMemberRow)}</List>
          )
        )}
        {activeTab === 'active' && (
          activeMembers.length === 0 ? (
            <EmptyState text={t('emptyActive')} />
          ) : (
            renderActiveMembersGrouped()
          )
        )}
        {activeTab === 'inactive' && (
          inactiveMembers.length === 0 ? (
            <EmptyState text={t('emptyInactive')} />
          ) : (
            <List>{inactiveMembers.map(renderMemberRow)}</List>
          )
        )}
      </Page>
      {selectedMember && (
        <MemberDialog
          member={selectedMember}
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onSaved={handleSave}
        />
      )}
    </>
  );
}
