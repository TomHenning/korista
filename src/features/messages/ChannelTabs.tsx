import { useTranslation } from 'react-i18next';
import { Badge, ChipNav } from '../../components';
import type { Group } from '../../types/db';

interface ChannelTabsProps {
  groups: Group[];
  activeId: string | undefined;
  unread: Record<string, number>;
}

/** The user's groups as a row of chips; a badge marks groups with unread messages. */
export default function ChannelTabs({ groups, activeId, unread }: ChannelTabsProps) {
  const { t, i18n } = useTranslation('messages');

  if (groups.length < 2) return null;

  const items = groups.map((g) => {
    const name = i18n.language.startsWith('en') ? g.name_en || g.name_nb : g.name_nb;
    const count = g.id === activeId ? 0 : (unread[g.id] ?? 0);
    return {
      id: g.id,
      label: name,
      to: `/messages/${g.id}`,
      extra: count > 0 ? <Badge count={count} label={t('unread', { count })} /> : undefined,
    };
  });

  return <ChipNav label={t('channels')} items={items} activeId={activeId} />;
}
