// Hand-written types matching supabase/migrations. Keep in sync with the SQL.

// ============================================================================
// Constants and derived types
// ============================================================================

/** A voice part code from the voice_parts table, e.g. 'T1' or 'S2' (each choir sets its own). */
export type VoicePart = string;

/** Colours a voice part can have in the lyrics (voice_parts.color); tokens --voice-<name> in global.css. */
export const VOICE_COLORS = ['blue', 'red', 'green', 'purple', 'orange', 'teal', 'pink', 'brown'] as const;
export type VoiceColor = (typeof VOICE_COLORS)[number];

/** A row of voice_parts. */
export interface VoicePartDef {
  code: VoicePart;
  name_nb: string;
  name_en: string;
  sort: number;
  color?: VoiceColor | null;
}

/** The parts every installation starts with (seeded by the schema). */
export const DEFAULT_VOICE_PARTS: VoicePartDef[] = [
  { code: 'T1', name_nb: '1. tenor', name_en: '1st tenor', sort: 10 },
  { code: 'T2', name_nb: '2. tenor', name_en: '2nd tenor', sort: 20 },
  { code: 'B1', name_nb: '1. bass', name_en: '1st bass', sort: 30 },
  { code: 'B2', name_nb: '2. bass', name_en: '2nd bass', sort: 40 },
];

export const ROLES = ['member', 'editor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const SONG_STATUSES = ['active', 'upcoming', 'archive'] as const;
export type SongStatus = (typeof SONG_STATUSES)[number];

export type MemberStatus = 'pending' | 'active' | 'inactive';
export type FileKind = 'score' | 'audio' | 'lyrics' | 'other';
export type EventKind = 'rehearsal' | 'concert' | 'other';
export type AttendanceResponse = 'yes' | 'no' | 'maybe';
export type GroupKind = 'all' | 'admins' | 'voice' | 'custom';
export type SetlistItemKind = 'song' | 'break' | 'heading' | 'external';

// ============================================================================
// Annotation shape types (from project brief)
// ============================================================================

export type PenShape = {
  t: 'pen';
  c: string;
  w: number;
  p: [number, number][];
};

export type HighlightShape = {
  t: 'hl';
  c: string;
  x: number;
  y: number;
  wd: number;
  h: number;
};

export type TextShape = {
  t: 'text';
  c: string;
  x: number;
  y: number;
  s: string;
};

export type Shape = PenShape | HighlightShape | TextShape;

export type AnnotationData = {
  shapes: Shape[];
};

// ============================================================================
// Table row types
// ============================================================================

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  voice_part: VoicePart | null;
  role: Role;
  status: MemberStatus;
  locale: 'nb' | 'en';
  approval_requested_at: string | null;
  /** Set by the files Worker when the member has a profile picture. */
  avatar_version?: string | null;
  created_at: string;
  updated_at: string;
};

export type Group = {
  id: string;
  slug: string;
  name_nb: string;
  name_en: string;
  kind: GroupKind;
  voice_part: VoicePart | null;
  created_at: string;
};

export type GroupMember = {
  group_id: string;
  user_id: string;
  created_at: string;
};

export type InviteCode = {
  id: string;
  code: string;
  voice_part: VoicePart | null;
  role: Role;
  expires_at: string | null;
  max_uses: number | null;
  uses: number;
  created_by: string | null;
  created_at: string;
};

export type Song = {
  id: string;
  created_at: string;
  title: string;
  composer: string | null;
  arranger: string | null;
  language: string | null;
  status: SongStatus;
  lyrics: string | null;
  notes: string | null;
  updated_at: string;
};

export type SongFile = {
  id: string;
  created_at: string;
  song_id: string;
  kind: FileKind;
  voice_part: VoicePart | null;
  r2_key: string;
  filename: string;
  mime: string;
  size_bytes: number;
  uploaded_by: string | null;
};

export type ScoreAnnotation = {
  id: string;
  created_at: string;
  file_id: string;
  page: number;
  author_id: string;
  group_id: string | null;
  data: AnnotationData;
  updated_at: string;
};

export type Event = {
  id: string;
  title: string;
  kind: EventKind;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  description: string | null;
  attendance_enabled: boolean;
  setlist_id: string | null;
  /** The practice list the event rehearses. */
  practice_list_id: string | null;
  created_at: string;
  calendar_updated_at: string;
  calendar_sequence: number;
};

export type Setlist = {
  id: string;
  name: string;
  notes: string | null;
  archived: boolean;
  created_at: string;
  /** The practice list (term) the concert belongs to. */
  practice_list_id: string | null;
};

/** A song from the repertoire, a break in the concert, or a heading for a part of the programme. */
export type SetlistItem = {
  id: string;
  setlist_id: string;
  kind: SetlistItemKind;
  /** Set for songs only. */
  song_id: string | null;
  /** Break or heading text; required for headings. */
  title: string | null;
  position: number;
  note: string | null;
  created_at: string;
};

/** A practice list (Øveliste): the songs the choir rehearses, in order. */
export type PracticeList = {
  id: string;
  name: string;
  notes: string | null;
  archived: boolean;
  /** The one list the repertoire page opens, at most one, never an archived one. */
  is_current: boolean;
  created_at: string;
};

export type PracticeListSong = {
  practice_list_id: string;
  song_id: string;
  position: number;
};

export type Attendance = {
  event_id: string;
  user_id: string;
  response: AttendanceResponse | null;
  comment: string | null;
  present: boolean | null;
  updated_at: string;
};

export type Message = {
  id: string;
  group_id: string;
  author_id: string;
  body: string;
  parent_id: string | null;
  created_at: string;
  edited_at: string | null;
  /** Posted by an editor in the choir's name. */
  as_choir: boolean;
};

export type MessageRead = {
  user_id: string;
  group_id: string;
  last_read_at: string;
};

export type PushSubscription = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
};

export type Poll = {
  id: string;
  group_id: string;
  question: string;
  multiple: boolean;
  closes_at: string | null;
  created_by: string;
  created_at: string;
};

export type PollOption = {
  id: string;
  poll_id: string;
  label: string;
  position: number;
};

export type PollVote = {
  poll_id: string;
  option_id: string;
  user_id: string;
  created_at: string;
};

// ============================================================================
// Insert types
// ============================================================================

export type ProfileInsert = Omit<Profile, 'id' | 'created_at' | 'updated_at'> &
  Partial<Pick<Profile, 'id' | 'created_at' | 'updated_at'>>;

export type GroupInsert = Omit<Group, 'id' | 'created_at'> &
  Partial<Pick<Group, 'id' | 'created_at'>>;

export type GroupMemberInsert = Omit<GroupMember, 'created_at'> &
  Partial<Pick<GroupMember, 'created_at'>>;

export type InviteCodeInsert = Omit<InviteCode, 'id' | 'created_at'> &
  Partial<Pick<InviteCode, 'id' | 'created_at'>>;

export type SongInsert = Omit<Song, 'id' | 'created_at' | 'updated_at'> &
  Partial<Pick<Song, 'id' | 'created_at' | 'updated_at'>>;

export type SongFileInsert = Omit<SongFile, 'id' | 'created_at'> &
  Partial<Pick<SongFile, 'id' | 'created_at'>>;

export type ScoreAnnotationInsert = Omit<ScoreAnnotation, 'id' | 'created_at' | 'updated_at'> &
  Partial<Pick<ScoreAnnotation, 'id' | 'created_at' | 'updated_at'>>;

export type EventInsert = Omit<Event, 'id' | 'created_at' | 'calendar_updated_at' | 'calendar_sequence'> &
  Partial<Pick<Event, 'id' | 'created_at'>>;

export type SetlistInsert = Omit<Setlist, 'id' | 'created_at'> &
  Partial<Pick<Setlist, 'id' | 'created_at'>> &
  Partial<Pick<Setlist, 'practice_list_id'>>;

export type SetlistItemInsert = Omit<SetlistItem, 'id' | 'created_at'> &
  Partial<Pick<SetlistItem, 'id' | 'created_at'>>;

export type AttendanceInsert = Omit<Attendance, 'updated_at'> &
  Partial<Pick<Attendance, 'updated_at'>>;

export type MessageInsert = Omit<Message, 'id' | 'created_at'> &
  Partial<Pick<Message, 'id' | 'created_at'>>;

export type MessageReadInsert = Omit<MessageRead, 'last_read_at'> &
  Partial<Pick<MessageRead, 'last_read_at'>>;

export type PushSubscriptionInsert = Omit<PushSubscription, 'id' | 'created_at'> &
  Partial<Pick<PushSubscription, 'id' | 'created_at'>>;

export type PollInsert = Omit<Poll, 'id' | 'created_at'> &
  Partial<Pick<Poll, 'id' | 'created_at'>>;

export type PollOptionInsert = Omit<PollOption, 'id'> &
  Partial<Pick<PollOption, 'id'>>;

export type PollVoteInsert = Omit<PollVote, 'created_at'> &
  Partial<Pick<PollVote, 'created_at'>>;

export type PracticeListInsert = Omit<PracticeList, 'id' | 'created_at'> &
  Partial<Pick<PracticeList, 'id' | 'created_at'>>;

/** The table has no timestamp of its own, so an insert is the whole row. */
export type PracticeListSongInsert = PracticeListSong;

// ============================================================================
// SQL function return types
// ============================================================================

export type UnreadCount = {
  group_id: string;
  unread: number;
};

export type AttendanceSummary = {
  user_id: string;
  full_name: string;
  voice_part: VoicePart | null;
  events: number;
  present: number;
  absent: number;
  responded_yes: number;
};

export type PollResult = {
  option_id: string;
  votes: number;
};
