import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Profile, Group } from '../../types/db';

const mockListMembers = vi.fn();
const mockApproveMember = vi.fn();
const mockUpdateMember = vi.fn();
const mockDeletePendingMember = vi.fn();
const mockListInviteCodes = vi.fn();
const mockCreateInviteCode = vi.fn();
const mockDeleteInviteCode = vi.fn();
const mockListGroups = vi.fn();
const mockCreateCustomGroup = vi.fn();
const mockRenameGroup = vi.fn();
const mockDeleteGroup = vi.fn();
const mockListGroupMemberIds = vi.fn();
const mockAddGroupMember = vi.fn();
const mockRemoveGroupMember = vi.fn();

vi.mock('./api', () => ({
  listMembers: (...args: unknown[]) => mockListMembers(...args),
  approveMember: (...args: unknown[]) => mockApproveMember(...args),
  updateMember: (...args: unknown[]) => mockUpdateMember(...args),
  deletePendingMember: (...args: unknown[]) => mockDeletePendingMember(...args),
  listInviteCodes: (...args: unknown[]) => mockListInviteCodes(...args),
  createInviteCode: (...args: unknown[]) => mockCreateInviteCode(...args),
  deleteInviteCode: (...args: unknown[]) => mockDeleteInviteCode(...args),
  listGroups: (...args: unknown[]) => mockListGroups(...args),
  createCustomGroup: (...args: unknown[]) => mockCreateCustomGroup(...args),
  renameGroup: (...args: unknown[]) => mockRenameGroup(...args),
  deleteGroup: (...args: unknown[]) => mockDeleteGroup(...args),
  listGroupMemberIds: (...args: unknown[]) => mockListGroupMemberIds(...args),
  addGroupMember: (...args: unknown[]) => mockAddGroupMember(...args),
  removeGroupMember: (...args: unknown[]) => mockRemoveGroupMember(...args),
}));

import { generateInviteCode, INVITE_CODE_ALPHABET } from './inviteCode';
import MembersPage from './MembersPage';
import InviteCodesPage from './InviteCodesPage';
import GroupsPage from './GroupsPage';

function makePendingProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'pending-user-id',
    full_name: 'Test Pending User',
    email: 'pending@test.com',
    phone: null,
    voice_part: null,
    role: 'member',
    status: 'pending',
    locale: 'nb',
    approval_requested_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeActiveProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'active-user-id',
    full_name: 'Test Active User',
    email: 'active@test.com',
    phone: null,
    voice_part: 'T2',
    role: 'member',
    status: 'active',
    locale: 'nb',
    approval_requested_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function makeCustomGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: 'group-id',
    slug: 'test-group',
    name_nb: 'Test Gruppe',
    name_en: 'Test Group',
    kind: 'custom',
    voice_part: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('Admin features', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateInviteCode', () => {
    it('generates a code with default length 8', () => {
      expect(generateInviteCode()).toHaveLength(8);
    });

    it('generates a code with a custom length', () => {
      expect(generateInviteCode(12)).toHaveLength(12);
    });

    it('uses only characters from INVITE_CODE_ALPHABET', () => {
      const code = generateInviteCode();
      for (const char of code) {
        expect(INVITE_CODE_ALPHABET).toContain(char);
      }
    });

    it('excludes ambiguous characters 0, O, 1 and I', () => {
      expect(INVITE_CODE_ALPHABET).not.toContain('0');
      expect(INVITE_CODE_ALPHABET).not.toContain('O');
      expect(INVITE_CODE_ALPHABET).not.toContain('1');
      expect(INVITE_CODE_ALPHABET).not.toContain('I');
    });
  });

  describe('MembersPage', () => {
    it('approves a pending member with voice part T2 and default role member', async () => {
      const pendingMember = makePendingProfile();
      mockListMembers.mockResolvedValue([pendingMember]);
      mockApproveMember.mockResolvedValue(undefined);

      render(<MembersPage />, { wrapper: MemoryRouter });

      await userEvent.click(await screen.findByText('Test Pending User'));

      const voicePartSelect = await screen.findByLabelText(/^stemme$/i);
      await userEvent.selectOptions(voicePartSelect, 'T2');

      await userEvent.click(await screen.findByRole('button', { name: 'Godkjenn' }));

      await waitFor(() => {
        expect(mockApproveMember).toHaveBeenCalledWith(pendingMember.id, 'T2', 'member');
      });
    });

    it('blocks a pending member after confirming, which makes the account inactive', async () => {
      const pendingMember = makePendingProfile();
      mockListMembers.mockResolvedValue([pendingMember]);
      mockUpdateMember.mockResolvedValue(undefined);

      render(<MembersPage />, { wrapper: MemoryRouter });
      await userEvent.click(await screen.findByText('Test Pending User'));
      await userEvent.click(await screen.findByRole('button', { name: 'Blokker' }));

      const confirm = screen.getByRole('group', { name: 'Blokker' });
      expect(confirm).toHaveTextContent('Blokkere Test Pending User?');
      expect(mockUpdateMember).not.toHaveBeenCalled();
      await userEvent.click(within(confirm).getByRole('button', { name: 'Blokker' }));

      await waitFor(() => {
        expect(mockUpdateMember).toHaveBeenCalledWith(pendingMember.id, { status: 'inactive' });
      });
      expect(mockDeletePendingMember).not.toHaveBeenCalled();
    });

    it('deletes a pending member after confirming, and can cancel first', async () => {
      const pendingMember = makePendingProfile();
      mockListMembers.mockResolvedValue([pendingMember]);
      mockDeletePendingMember.mockResolvedValue(undefined);

      render(<MembersPage />, { wrapper: MemoryRouter });
      await userEvent.click(await screen.findByText('Test Pending User'));

      await userEvent.click(await screen.findByRole('button', { name: 'Slett' }));
      await userEvent.click(within(screen.getByRole('group', { name: 'Slett' })).getByRole('button', { name: 'Avbryt' }));
      expect(screen.queryByRole('group', { name: 'Slett' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Godkjenn' })).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Slett' }));
      await userEvent.click(within(screen.getByRole('group', { name: 'Slett' })).getByRole('button', { name: 'Slett' }));

      await waitFor(() => {
        expect(mockDeletePendingMember).toHaveBeenCalledWith(pendingMember.id);
      });
      expect(mockApproveMember).not.toHaveBeenCalled();
    });

    it('shows the delete error and keeps the dialog open', async () => {
      mockListMembers.mockResolvedValue([makePendingProfile()]);
      mockDeletePendingMember.mockRejectedValue(new Error('No pending member with that id'));

      render(<MembersPage />, { wrapper: MemoryRouter });
      await userEvent.click(await screen.findByText('Test Pending User'));
      await userEvent.click(await screen.findByRole('button', { name: 'Slett' }));
      await userEvent.click(within(screen.getByRole('group', { name: 'Slett' })).getByRole('button', { name: 'Slett' }));

      expect(await screen.findByText('No pending member with that id')).toBeInTheDocument();
    });

    it('offers block and delete only for pending members', async () => {
      mockListMembers.mockResolvedValue([makeActiveProfile()]);
      render(<MembersPage />, { wrapper: MemoryRouter });
      await userEvent.click(await screen.findByText(makeActiveProfile().full_name));
      await screen.findByRole('button', { name: 'Lagre' });
      expect(screen.queryByRole('button', { name: 'Blokker' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Slett' })).not.toBeInTheDocument();
    });
  });

  describe('InviteCodesPage', () => {
    it('creates a code with the entered values', async () => {
      mockListInviteCodes.mockResolvedValue([]);
      mockCreateInviteCode.mockResolvedValue({});

      render(<InviteCodesPage />, { wrapper: MemoryRouter });

      const codeInput = await screen.findByLabelText(/^kode$/i);
      await userEvent.clear(codeInput);
      await userEvent.type(codeInput, 'TEST2024');

      await userEvent.selectOptions(screen.getByLabelText(/^stemmegruppe$/i), 'T2');

      await userEvent.click(screen.getByRole('button', { name: 'Opprett' }));

      await waitFor(() => {
        expect(mockCreateInviteCode).toHaveBeenCalledWith(
          expect.objectContaining({
            code: 'TEST2024',
            voice_part: 'T2',
            role: 'member',
            max_uses: null,
            expires_at: null,
          })
        );
      });
    });
  });

  describe('GroupsPage', () => {
    it('removes a current member and adds another to a custom group', async () => {
      const customGroup = makeCustomGroup();
      const member1 = makeActiveProfile({ id: 'member-1', full_name: 'Member One' });
      const member2 = makeActiveProfile({ id: 'member-2', full_name: 'Member Two' });

      mockListGroups.mockResolvedValue([customGroup]);
      mockListMembers.mockResolvedValue([member1, member2]);
      mockListGroupMemberIds.mockResolvedValue([member1.id]);
      mockRemoveGroupMember.mockResolvedValue(undefined);
      mockAddGroupMember.mockResolvedValue(undefined);

      render(<GroupsPage />, { wrapper: MemoryRouter });

      await screen.findByText('Test Gruppe');
      await userEvent.click(screen.getByRole('button', { name: 'Medlemmer og navn' }));

      const dialog = await screen.findByRole('dialog', { name: 'Test Gruppe' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Fjern' }));

      await waitFor(() => {
        expect(mockRemoveGroupMember).toHaveBeenCalledWith(customGroup.id, member1.id);
      });

      const dialogAfter = screen.getByRole('dialog', { name: 'Test Gruppe' });
      const addSelect = within(dialogAfter).getByLabelText('Legg til medlem');
      await userEvent.selectOptions(addSelect, member2.id);
      await userEvent.click(
        within(dialogAfter).getByRole('button', { name: 'Legg til medlem' })
      );

      await waitFor(() => {
        expect(mockAddGroupMember).toHaveBeenCalledWith(customGroup.id, member2.id);
      });
    });

    it('fills built-in groups automatically and offers no member list for them', async () => {
      const all = makeCustomGroup({ id: 'g-all', slug: 'alle', name_nb: 'Alle', name_en: 'All', kind: 'all' });
      const bass = makeCustomGroup({ id: 'g-b1', slug: 'b1', name_nb: '1. bass', name_en: '1st bass', kind: 'voice', voice_part: 'B1' });
      const admins = makeCustomGroup({ id: 'g-adm', slug: 'admins', name_nb: 'Administratorer', name_en: 'Admins', kind: 'admins' });
      mockListGroups.mockResolvedValue([all, bass, admins]);
      mockListMembers.mockResolvedValue([
        makeActiveProfile({ id: 'a', full_name: 'Anne', voice_part: 'B1', role: 'admin' }),
        makeActiveProfile({ id: 'b', full_name: 'Bjørn', voice_part: 'T1' }),
        makePendingProfile({ id: 'c', voice_part: 'B1' }),
      ]);
      mockListGroupMemberIds.mockResolvedValue([]);

      render(<GroupsPage />, { wrapper: MemoryRouter });
      const row = (name: string) => screen.getByText(name, { selector: 'span' }).closest('li')!;
      await screen.findByText('Alle', { selector: 'span' });

      expect(row('Alle')).toHaveTextContent('Automatisk: 2 medlemmer');
      expect(row('1. bass')).toHaveTextContent('Automatisk: 1 medlem');
      expect(row('Administratorer')).toHaveTextContent('Automatisk: 1 medlem');
      expect(within(row('Alle')).queryByRole('button')).not.toBeInTheDocument();
      expect(within(row('1. bass')).queryByRole('button')).not.toBeInTheDocument();

      await userEvent.click(within(row('Administratorer')).getByRole('button', { name: 'Endre navn' }));
      const dialog = await screen.findByRole('dialog', { name: 'Administratorer' });
      expect(dialog).toHaveTextContent('Medlemmene velges automatisk');
      expect(within(dialog).queryByLabelText('Legg til medlem')).not.toBeInTheDocument();
      expect(within(dialog).getByLabelText('Navn (norsk)')).toBeInTheDocument();
    });

    it('asks before deleting a group, and deletes only after confirming', async () => {
      const customGroup = makeCustomGroup();
      mockListGroups.mockResolvedValue([customGroup]);
      mockListMembers.mockResolvedValue([]);
      mockDeleteGroup.mockResolvedValue(undefined);

      render(<GroupsPage />, { wrapper: MemoryRouter });
      await screen.findByText('Test Gruppe');
      await userEvent.click(screen.getByRole('button', { name: 'Slett' }));

      const dialog = await screen.findByRole('dialog', { name: 'Slette gruppen?' });
      expect(dialog).toHaveTextContent('meldinger og avstemninger');
      expect(mockDeleteGroup).not.toHaveBeenCalled();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Slett' }));
      await waitFor(() => expect(mockDeleteGroup).toHaveBeenCalledWith(customGroup.id));
    });
  });
});
