-- 0001_schema: the whole Korista database. Run it once in a new Supabase project.
--
-- Every table has row level security; the policies and the SECURITY DEFINER helpers
-- below are where permissions are enforced, not in the app. Later changes go in new,
-- numbered files.

-- ============================================================================
-- Members: voice parts, profiles, groups, invitations
-- ============================================================================

-- Each choir sets its own parts (TTBB, SSAA, SATB, ...). The code is the key other
-- tables use; names, order and colour may change. A part's colour names one in the
-- app's palette (null: the app picks one from the part's position).
CREATE TABLE voice_parts (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z][A-Z0-9]{0,5}$'),
  name_nb text NOT NULL CHECK (length(btrim(name_nb)) BETWEEN 1 AND 40),
  name_en text NOT NULL CHECK (length(btrim(name_en)) BETWEEN 1 AND 40),
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  color text CHECK (color IN ('red', 'orange', 'green', 'teal', 'blue', 'purple', 'pink', 'brown'))
);

-- A part that members still have cannot be deleted: move them first.
CREATE TABLE profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  voice_part text REFERENCES voice_parts(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'editor', 'admin')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'inactive')),
  locale text NOT NULL DEFAULT 'nb' CHECK (locale IN ('nb', 'en')),
  approval_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Set by the files Worker when it stores or removes the member's picture (R2 avatars/<id>);
  -- the app shows it through signed links, to the same people who can read the profile.
  avatar_version text
);

-- Kinds: 'all' (every active member), 'admins', 'voice' (one per voice part, kept in
-- step by a trigger) and 'custom' (members listed in group_members).
CREATE TABLE groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name_nb text NOT NULL,
  name_en text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('all', 'admins', 'voice', 'custom')),
  voice_part text REFERENCES voice_parts(code) ON UPDATE CASCADE ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT groups_voice_kind_check CHECK ((kind = 'voice') = (voice_part IS NOT NULL))
);

CREATE TABLE group_members (
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE invite_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{8,}$'),
  voice_part text REFERENCES voice_parts(code) ON UPDATE CASCADE ON DELETE SET NULL,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'editor', 'admin')),
  expires_at timestamptz,
  max_uses int CHECK (max_uses > 0),
  uses int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_profiles_status ON profiles(status);
CREATE INDEX idx_group_members_user_id ON group_members(user_id);
CREATE UNIQUE INDEX groups_one_per_voice_part ON groups (voice_part) WHERE kind = 'voice';

CREATE OR REPLACE FUNCTION is_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT p.status = 'active' FROM profiles p WHERE p.id = auth.uid()),
    false
  );
$$;

CREATE OR REPLACE FUNCTION is_editor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT p.status = 'active' AND p.role IN ('editor', 'admin')
     FROM profiles p WHERE p.id = auth.uid()),
    false
  );
$$;

CREATE OR REPLACE FUNCTION is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT p.status = 'active' AND p.role = 'admin'
     FROM profiles p WHERE p.id = auth.uid()),
    false
  );
$$;

CREATE OR REPLACE FUNCTION in_group(g uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM profiles p
    JOIN groups grp ON grp.id = g
    WHERE p.id = auth.uid()
      AND p.status = 'active'
      AND (
        grp.kind = 'all'
        OR (grp.kind = 'admins' AND p.role = 'admin')
        OR (grp.kind = 'voice' AND p.voice_part = grp.voice_part)
        OR (grp.kind = 'custom' AND EXISTS (
              SELECT 1 FROM group_members gm
              WHERE gm.group_id = grp.id AND gm.user_id = p.id
            ))
      )
  );
$$;

CREATE OR REPLACE FUNCTION my_voice_part() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT voice_part FROM profiles WHERE id = auth.uid();
$$;

-- Validates and uses an invitation code, and activates the calling pending user.
CREATE OR REPLACE FUNCTION join_with_code(code text) RETURNS profiles
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  caller uuid := auth.uid();
  inv invite_codes%ROWTYPE;
  result profiles%ROWTYPE;
BEGIN
  SELECT * INTO inv
  FROM invite_codes ic
  WHERE ic.code = join_with_code.code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid invitation code' USING ERRCODE = '22023';
  END IF;

  IF inv.expires_at IS NOT NULL AND inv.expires_at < now() THEN
    RAISE EXCEPTION 'invitation code has expired' USING ERRCODE = '22023';
  END IF;

  IF inv.max_uses IS NOT NULL AND inv.uses >= inv.max_uses THEN
    RAISE EXCEPTION 'invitation code has reached maximum uses' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO result
  FROM profiles p
  WHERE p.id = caller
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile not found' USING ERRCODE = '42501';
  END IF;

  IF result.status <> 'pending' THEN
    RAISE EXCEPTION 'user is not pending' USING ERRCODE = '42501';
  END IF;

  UPDATE profiles
  SET status = 'active',
      voice_part = inv.voice_part,
      role = inv.role,
      updated_at = now()
  WHERE id = caller
  RETURNING * INTO result;

  UPDATE invite_codes
  SET uses = uses + 1
  WHERE id = inv.id;

  RETURN result;
END;
$$;

-- Marks the calling pending user as having asked for approval.
CREATE OR REPLACE FUNCTION request_approval() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE profiles
  SET approval_requested_at = now()
  WHERE id = auth.uid()
    AND status = 'pending';
$$;

-- Admin approves a member: sets status active, voice part and role.
CREATE OR REPLACE FUNCTION approve_member(p_user uuid, p_voice_part text, p_role text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'only admins may approve members' USING ERRCODE = '42501';
  END IF;

  UPDATE profiles
  SET status = 'active',
      voice_part = p_voice_part,
      role = p_role,
      updated_at = now()
  WHERE id = p_user;
END;
$$;

REVOKE ALL ON FUNCTION is_active(), is_editor(), is_admin(), in_group(uuid), my_voice_part(),
  join_with_code(text), request_approval(), approve_member(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_active(), is_editor(), is_admin(), in_group(uuid), my_voice_part(),
  join_with_code(text), request_approval(), approve_member(uuid, text, text)
  TO authenticated;

-- Members may change their own name, phone, language and voice part (which also moves
-- them to that part's group). Role, status and the e-mail shown to others need an admin, and
-- only the files Worker (with the service key) sets avatar_version, so a member cannot point
-- the app at a picture the Worker has not checked. The checks run only for signed-in users:
-- the Worker's service role may not call is_admin(), and Postgres does not promise to test
-- current_user first in an AND.
CREATE OR REPLACE FUNCTION profiles_prevent_unauthorized_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'authenticated' THEN
    IF (NEW.role, NEW.status, NEW.email) IS DISTINCT FROM (OLD.role, OLD.status, OLD.email)
       AND NOT is_admin()
    THEN
      RAISE EXCEPTION 'only admins may change role, status or e-mail' USING ERRCODE = '42501';
    END IF;
    IF NEW.avatar_version IS DISTINCT FROM OLD.avatar_version THEN
      RAISE EXCEPTION 'only the files Worker sets the profile picture' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_before_update
BEFORE UPDATE ON profiles
FOR EACH ROW EXECUTE FUNCTION profiles_prevent_unauthorized_update();

-- Every new login gets a pending profile.
CREATE OR REPLACE FUNCTION profiles_create_on_auth_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name text;
BEGIN
  v_name := COALESCE(
    NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
    NULLIF(NEW.raw_user_meta_data->>'name', ''),
    NEW.email,
    ''
  );
  INSERT INTO profiles (id, full_name, email)
  VALUES (NEW.id, v_name, COALESCE(NEW.email, ''))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_after_auth_user_insert
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION profiles_create_on_auth_user();

-- Adding a voice part adds its group, renaming renames it, deleting deletes it (with
-- the group's messages).
CREATE OR REPLACE FUNCTION voice_parts_sync_group() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_slug text := lower(NEW.code);
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A custom group may already use the plain slug.
    IF EXISTS (SELECT 1 FROM groups WHERE slug = v_slug) THEN
      v_slug := 'voice-' || v_slug;
    END IF;
    INSERT INTO groups (slug, name_nb, name_en, kind, voice_part)
    VALUES (v_slug, btrim(NEW.name_nb), btrim(NEW.name_en), 'voice', NEW.code);
  ELSE
    UPDATE groups
    SET name_nb = btrim(NEW.name_nb), name_en = btrim(NEW.name_en)
    WHERE kind = 'voice' AND voice_part = NEW.code;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER voice_parts_sync_group
AFTER INSERT OR UPDATE OF name_nb, name_en ON voice_parts
FOR EACH ROW EXECUTE FUNCTION voice_parts_sync_group();

-- Admins may rename any group, but not change what kind it is or which part it follows.
CREATE OR REPLACE FUNCTION groups_prevent_kind_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_user = 'authenticated'
     AND (NEW.kind, NEW.voice_part) IS DISTINCT FROM (OLD.kind, OLD.voice_part)
  THEN
    RAISE EXCEPTION 'a group cannot change kind or voice part' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER groups_prevent_kind_change
BEFORE UPDATE ON groups
FOR EACH ROW EXECUTE FUNCTION groups_prevent_kind_change();

-- A new choir starts as TTBB; the trigger above adds the four voice groups.
INSERT INTO groups (slug, name_nb, name_en, kind) VALUES
  ('alle', 'Alle', 'All', 'all'),
  ('admins', 'Administratorer', 'Admins', 'admins');

INSERT INTO voice_parts (code, name_nb, name_en, sort) VALUES
  ('T1', '1. tenor', '1st tenor', 10),
  ('T2', '2. tenor', '2nd tenor', 20),
  ('B1', '1. bass', '1st bass', 30),
  ('B2', '2. bass', '2nd bass', 40);

ALTER TABLE voice_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE invite_codes ENABLE ROW LEVEL SECURITY;

-- voice_parts: everyone signed in reads (the join and profile pages need the names);
-- admins change them.
CREATE POLICY read_voice_parts ON voice_parts
FOR SELECT TO authenticated
USING (true);

CREATE POLICY admin_insert_voice_parts ON voice_parts
FOR INSERT TO authenticated
WITH CHECK (is_admin());

CREATE POLICY admin_update_voice_parts ON voice_parts
FOR UPDATE TO authenticated
USING (is_admin())
WITH CHECK (is_admin());

CREATE POLICY admin_delete_voice_parts ON voice_parts
FOR DELETE TO authenticated
USING (is_admin());

-- profiles: everyone reads and updates their own row (the trigger guards role, status
-- and e-mail); active members read active profiles; admins read and update all.
CREATE POLICY own_profile_read ON profiles
FOR SELECT
USING (auth.uid() = id);

CREATE POLICY own_profile_update ON profiles
FOR UPDATE
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

CREATE POLICY active_read_profiles ON profiles
FOR SELECT
USING (is_active() AND status = 'active');

CREATE POLICY admin_read_profiles ON profiles
FOR SELECT
USING (is_admin());

CREATE POLICY admin_update_profiles ON profiles
FOR UPDATE
USING (is_admin())
WITH CHECK (is_admin());

-- groups: active members read; admins add and delete custom groups (voice groups go
-- with their part, and the app needs "all" and "admins") and rename any group.
CREATE POLICY active_read_groups ON groups
FOR SELECT
USING (is_active());

CREATE POLICY admin_insert_groups ON groups
FOR INSERT
WITH CHECK (is_admin() AND kind = 'custom');

CREATE POLICY admin_update_groups ON groups
FOR UPDATE
USING (is_admin())
WITH CHECK (is_admin());

CREATE POLICY admin_delete_groups ON groups
FOR DELETE
USING (is_admin() AND kind = 'custom');

-- group_members: admins only.
CREATE POLICY admin_read_group_members ON group_members
FOR SELECT
USING (is_admin());

CREATE POLICY admin_insert_group_members ON group_members
FOR INSERT
WITH CHECK (is_admin());

CREATE POLICY admin_delete_group_members ON group_members
FOR DELETE
USING (is_admin());

-- invite_codes: admins only (joining goes through join_with_code).
CREATE POLICY admin_read_invite_codes ON invite_codes
FOR SELECT
USING (is_admin());

CREATE POLICY admin_insert_invite_codes ON invite_codes
FOR INSERT
WITH CHECK (is_admin());

CREATE POLICY admin_update_invite_codes ON invite_codes
FOR UPDATE
USING (is_admin())
WITH CHECK (is_admin());

CREATE POLICY admin_delete_invite_codes ON invite_codes
FOR DELETE
USING (is_admin());

-- ============================================================================
-- Repertoire: songs, files, score notes
-- ============================================================================

CREATE TABLE songs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  title text NOT NULL,
  composer text,
  arranger text,
  language text,
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('active', 'upcoming', 'archive')),
  lyrics text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The files Worker serves whatever R2 object r2_key names, so a row may only point into
-- its own song's folder (songs/<song_id>/<uuid>-<file name>), never at other objects such
-- as the backups. The MIME list is ALLOWED_MIME_TYPES in worker/src/files.ts. A lyrics file
-- («Sangtekst», such as a PDF of the words) is for the whole choir, like a score.
CREATE TABLE song_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  song_id uuid NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('score', 'audio', 'lyrics', 'other')),
  voice_part text REFERENCES voice_parts(code) ON UPDATE CASCADE ON DELETE SET NULL,
  r2_key text NOT NULL UNIQUE,
  filename text NOT NULL,
  mime text NOT NULL,
  size_bytes bigint NOT NULL,
  uploaded_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  CONSTRAINT song_files_r2_key_in_song_folder
    CHECK (r2_key LIKE 'songs/' || song_id::text || '/%' AND r2_key NOT LIKE '%..%'),
  CONSTRAINT song_files_mime_allowed
    CHECK (mime IN ('application/pdf', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav',
                    'audio/ogg', 'application/vnd.recordare.musicxml+xml', 'application/xml',
                    'text/xml', 'image/png', 'image/jpeg'))
);

-- group_id null: private to the author; otherwise shared with that group.
CREATE TABLE score_annotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  file_id uuid NOT NULL REFERENCES song_files(id) ON DELETE CASCADE,
  page int NOT NULL CHECK (page >= 1),
  author_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  group_id uuid REFERENCES groups(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{"shapes":[]}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (file_id, page, author_id, group_id)
);

CREATE INDEX idx_song_files_song_id ON song_files(song_id);
CREATE INDEX idx_score_annotations_file_id ON score_annotations(file_id);
CREATE INDEX idx_score_annotations_author_id ON score_annotations(author_id);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER songs_before_update
BEFORE UPDATE ON songs
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER score_annotations_before_update
BEFORE UPDATE ON score_annotations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Only editors and admins draw on the layer shared with the whole choir; members keep
-- their private layer and the layers of their own groups.
CREATE OR REPLACE FUNCTION may_draw_in(g uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT g IS NULL
    OR (in_group(g)
        AND (is_editor() OR NOT EXISTS (SELECT 1 FROM groups WHERE id = g AND kind = 'all')));
$$;

REVOKE ALL ON FUNCTION may_draw_in(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION may_draw_in(uuid) TO authenticated;

ALTER TABLE songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE song_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE score_annotations ENABLE ROW LEVEL SECURITY;

CREATE POLICY songs_select_active ON songs
FOR SELECT
USING (is_active());

CREATE POLICY songs_insert_editor ON songs
FOR INSERT
WITH CHECK (is_editor());

CREATE POLICY songs_update_editor ON songs
FOR UPDATE
USING (is_editor())
WITH CHECK (is_editor());

CREATE POLICY songs_delete_editor ON songs
FOR DELETE
USING (is_editor());

-- Audio for one voice part is for that part (and editors).
CREATE POLICY song_files_select_active ON song_files
FOR SELECT
USING (
  is_active()
  AND (
    kind <> 'audio'
    OR voice_part IS NULL
    OR is_editor()
    OR voice_part = my_voice_part()
  )
);

CREATE POLICY song_files_insert_editor ON song_files
FOR INSERT
WITH CHECK (is_editor());

CREATE POLICY song_files_update_editor ON song_files
FOR UPDATE
USING (is_editor())
WITH CHECK (is_editor());

CREATE POLICY song_files_delete_editor ON song_files
FOR DELETE
USING (is_editor());

CREATE POLICY score_annotations_select ON score_annotations
FOR SELECT
USING (
  is_active()
  AND (
    author_id = auth.uid()
    OR (group_id IS NOT NULL AND in_group(group_id))
  )
);

CREATE POLICY score_annotations_insert ON score_annotations
FOR INSERT
WITH CHECK (is_active() AND author_id = auth.uid() AND may_draw_in(group_id));

CREATE POLICY score_annotations_update ON score_annotations
FOR UPDATE
USING (is_active() AND author_id = auth.uid())
WITH CHECK (is_active() AND author_id = auth.uid() AND may_draw_in(group_id));

CREATE POLICY score_annotations_delete ON score_annotations
FOR DELETE
USING (
  is_active()
  AND author_id = auth.uid()
);

-- ============================================================================
-- Calendar: events, setlists, attendance
-- ============================================================================

-- Practice lists («Øveliste» in the app): the songs the choir rehearses for a period, such as
-- «Høst 2027». The current one is what the repertoire page opens. A setlist is a concert
-- programme («Kirkekonsert 9. sept.») and may belong to a practice list; it can still hold any
-- song. A rehearsal may name the practice list it works on.
CREATE TABLE practice_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  notes text,
  archived boolean NOT NULL DEFAULT false,
  is_current boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT practice_lists_current_not_archived CHECK (NOT (is_current AND archived))
);
CREATE UNIQUE INDEX practice_lists_one_current ON practice_lists (is_current) WHERE is_current;

CREATE TABLE practice_list_songs (
  practice_list_id uuid NOT NULL REFERENCES practice_lists(id) ON DELETE CASCADE,
  song_id uuid NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position int NOT NULL,
  PRIMARY KEY (practice_list_id, song_id),
  CONSTRAINT practice_list_songs_position_key UNIQUE (practice_list_id, position)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE setlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  archived boolean NOT NULL DEFAULT false,
  practice_list_id uuid REFERENCES practice_lists(id) ON DELETE SET NULL
);

CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('rehearsal', 'concert', 'other')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  location text,
  description text,
  attendance_enabled boolean NOT NULL DEFAULT true,
  setlist_id uuid REFERENCES setlists(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  practice_list_id uuid REFERENCES practice_lists(id) ON DELETE SET NULL
);

-- An item is a song from the repertoire, a break ("Interval, 15 min", title optional), a
-- heading ("Part 2", title required) or a contribution by others ("Kulturskolens strykere",
-- title required: it says who).
CREATE TABLE setlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setlist_id uuid NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
  song_id uuid REFERENCES songs(id) ON DELETE CASCADE,
  position int NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL DEFAULT 'song' CHECK (kind IN ('song', 'break', 'heading', 'external')),
  title text,
  CONSTRAINT setlist_items_position_key UNIQUE (setlist_id, position) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT setlist_items_song_check CHECK ((kind = 'song') = (song_id IS NOT NULL)),
  CONSTRAINT setlist_items_title_required_check CHECK (kind NOT IN ('heading', 'external') OR title IS NOT NULL),
  CONSTRAINT setlist_items_title_length CHECK (title IS NULL OR char_length(title) <= 200)
);

-- Members answer yes/no/maybe; only editors record who was present.
CREATE TABLE attendance (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  response text CHECK (response IN ('yes', 'no', 'maybe')),
  comment text,
  present boolean,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX idx_events_starts_at ON events(starts_at);
CREATE INDEX idx_setlist_items_setlist_id ON setlist_items(setlist_id);
CREATE INDEX idx_setlist_items_song_id ON setlist_items(song_id);
CREATE INDEX idx_practice_list_songs_song_id ON practice_list_songs(song_id);
CREATE INDEX idx_setlists_practice_list_id ON setlists(practice_list_id);
CREATE INDEX idx_events_practice_list_id ON events(practice_list_id);
CREATE INDEX idx_attendance_user_id ON attendance(user_id);

CREATE OR REPLACE FUNCTION attendance_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT is_editor() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.present := NULL;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.present := OLD.present;
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER attendance_before_insert_or_update
BEFORE INSERT OR UPDATE ON attendance
FOR EACH ROW EXECUTE FUNCTION attendance_guard();

-- Per-member counts for the attendance report; editors only.
CREATE OR REPLACE FUNCTION attendance_summary(from_date date, to_date date)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  voice_part text,
  events int,
  present int,
  absent int,
  responded_yes int
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
BEGIN
  IF NOT is_editor() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id AS user_id,
    p.full_name,
    p.voice_part,
    COUNT(DISTINCT e.id)::int AS events,
    COUNT(DISTINCT CASE WHEN a.present = TRUE THEN e.id END)::int AS present,
    COUNT(DISTINCT CASE WHEN a.present = FALSE THEN e.id END)::int AS absent,
    COUNT(DISTINCT CASE WHEN a.response = 'yes' THEN e.id END)::int AS responded_yes
  FROM profiles p
  LEFT JOIN events e ON (
    (e.starts_at AT TIME ZONE 'Europe/Oslo')::date BETWEEN from_date AND to_date
    AND e.attendance_enabled = TRUE
  )
  LEFT JOIN attendance a ON (
    a.user_id = p.id
    AND a.event_id = e.id
  )
  WHERE p.status = 'active'
  GROUP BY p.id, p.full_name, p.voice_part
  ORDER BY p.full_name;
END;
$$;

REVOKE ALL ON FUNCTION attendance_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION attendance_summary(date, date) TO authenticated;

-- An event's answers counted per voice part, for every active member. No row may describe
-- fewer than 3 people, or a member's answer could be worked out: parts that small and members
-- without a part are pooled into one row (voice_part NULL), and while that pool has only 1 or 2
-- people the smallest remaining part joins it. Same rule as groupForPrivacy in the app.
-- The caller is not counted when sizing parts, so a member cannot move into a small part,
-- subtract their own answer and learn the others'; they are still counted in their row.
CREATE OR REPLACE FUNCTION event_response_counts(p_event_id uuid)
RETURNS TABLE (voice_part text, yes int, no int, maybe int, unanswered int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  pooled text[];
  pool_size int;
  smallest text;
BEGIN
  IF NOT is_active() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(array_agg(p.voice_part), '{}') INTO pooled
  FROM (
    SELECT voice_part FROM profiles
    WHERE status = 'active' AND voice_part IS NOT NULL AND id <> auth.uid()
    GROUP BY voice_part
    HAVING count(*) < 3
  ) p;

  LOOP
    SELECT count(*) INTO pool_size FROM profiles
    WHERE status = 'active' AND id <> auth.uid() AND (voice_part IS NULL OR voice_part = ANY (pooled));
    EXIT WHEN pool_size = 0 OR pool_size >= 3;

    SELECT pr.voice_part INTO smallest
    FROM profiles pr
    LEFT JOIN voice_parts vp ON vp.code = pr.voice_part
    WHERE pr.status = 'active' AND pr.id <> auth.uid()
      AND pr.voice_part IS NOT NULL AND NOT pr.voice_part = ANY (pooled)
    GROUP BY pr.voice_part, vp.sort
    ORDER BY count(*), vp.sort DESC NULLS LAST, pr.voice_part DESC
    LIMIT 1;
    EXIT WHEN smallest IS NULL;
    pooled := pooled || smallest;
  END LOOP;

  RETURN QUERY
  SELECT
    g.part,
    count(*) FILTER (WHERE a.response = 'yes')::int,
    count(*) FILTER (WHERE a.response = 'no')::int,
    count(*) FILTER (WHERE a.response = 'maybe')::int,
    count(*) FILTER (WHERE a.response IS NULL)::int
  FROM (
    SELECT pr.id,
      CASE WHEN pr.voice_part = ANY (pooled) THEN NULL ELSE pr.voice_part END AS part
    FROM profiles pr
    WHERE pr.status = 'active'
  ) g
  LEFT JOIN attendance a ON a.user_id = g.id AND a.event_id = p_event_id
  LEFT JOIN voice_parts vp ON vp.code = g.part
  GROUP BY g.part, vp.sort
  ORDER BY g.part IS NULL, vp.sort, g.part;
END;
$$;

REVOKE ALL ON FUNCTION event_response_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION event_response_counts(uuid) TO authenticated;

-- Saves a setlist's name, notes and items in one transaction, so a failed save never
-- leaves it empty. p_items is a JSON array in programme order of objects with kind
-- ('song' | 'break' | 'heading' | 'external'), song_id, title, note. SECURITY INVOKER: the caller's
-- row level security applies; the explicit check gives a clear error first.
CREATE OR REPLACE FUNCTION save_setlist(p_id uuid, p_name text, p_notes text, p_items jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT is_editor() THEN
    RAISE EXCEPTION 'Only editors can change setlists' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'A setlist needs a name' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Items must be a JSON array' USING ERRCODE = '22023';
  END IF;

  UPDATE setlists SET name = btrim(p_name), notes = nullif(btrim(coalesce(p_notes, '')), '')
  WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setlist not found' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM setlist_items WHERE setlist_id = p_id;

  INSERT INTO setlist_items (setlist_id, position, kind, song_id, title, note)
  SELECT p_id,
         t.ord::int,
         coalesce(t.e->>'kind', 'song'),
         nullif(t.e->>'song_id', '')::uuid,
         nullif(btrim(coalesce(t.e->>'title', '')), ''),
         nullif(btrim(coalesce(t.e->>'note', '')), '')
  FROM jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) WITH ORDINALITY AS t(e, ord);
END;
$$;

REVOKE ALL ON FUNCTION save_setlist(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_setlist(uuid, text, text, jsonb) TO authenticated;

-- Saves a practice list's name, notes and songs in one transaction, like save_setlist.
-- p_song_ids is in list order. SECURITY INVOKER: the caller's row level security applies;
-- the explicit check gives a clear error first.
CREATE OR REPLACE FUNCTION save_practice_list(p_id uuid, p_name text, p_notes text, p_song_ids uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT is_editor() THEN
    RAISE EXCEPTION 'Only editors can change practice lists' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'A practice list needs a name' USING ERRCODE = '22023';
  END IF;

  UPDATE practice_lists SET name = btrim(p_name), notes = nullif(btrim(coalesce(p_notes, '')), '')
  WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practice list not found' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM practice_list_songs WHERE practice_list_id = p_id;
  INSERT INTO practice_list_songs (practice_list_id, song_id, position)
  SELECT p_id, t.song_id, t.ord::int
  FROM unnest(coalesce(p_song_ids, '{}')) WITH ORDINALITY AS t(song_id, ord);
END;
$$;

-- Marks a practice list as current (and the previous one as not) or unmarks it.
CREATE OR REPLACE FUNCTION set_current_practice_list(p_id uuid, p_current boolean)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT is_editor() THEN
    RAISE EXCEPTION 'Only editors can change practice lists' USING ERRCODE = '42501';
  END IF;
  IF p_current THEN
    UPDATE practice_lists SET is_current = false WHERE is_current AND id <> p_id;
  END IF;
  UPDATE practice_lists SET is_current = p_current WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practice list not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION save_practice_list(uuid, text, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_practice_list(uuid, text, text, uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION set_current_practice_list(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_current_practice_list(uuid, boolean) TO authenticated;

ALTER TABLE practice_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE practice_list_songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE setlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE setlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;

CREATE POLICY practice_lists_select_active ON practice_lists
FOR SELECT USING (is_active());
CREATE POLICY practice_lists_insert_editor ON practice_lists
FOR INSERT WITH CHECK (is_editor());
CREATE POLICY practice_lists_update_editor ON practice_lists
FOR UPDATE USING (is_editor()) WITH CHECK (is_editor());
CREATE POLICY practice_lists_delete_editor ON practice_lists
FOR DELETE USING (is_editor());

CREATE POLICY practice_list_songs_select_active ON practice_list_songs
FOR SELECT USING (is_active());
CREATE POLICY practice_list_songs_insert_editor ON practice_list_songs
FOR INSERT WITH CHECK (is_editor());
CREATE POLICY practice_list_songs_update_editor ON practice_list_songs
FOR UPDATE USING (is_editor()) WITH CHECK (is_editor());
CREATE POLICY practice_list_songs_delete_editor ON practice_list_songs
FOR DELETE USING (is_editor());

CREATE POLICY events_select_active ON events
FOR SELECT
USING (is_active());

CREATE POLICY events_insert_editor ON events
FOR INSERT
WITH CHECK (is_editor());

CREATE POLICY events_update_editor ON events
FOR UPDATE
USING (is_editor())
WITH CHECK (is_editor());

CREATE POLICY events_delete_editor ON events
FOR DELETE
USING (is_editor());

CREATE POLICY setlists_select_active ON setlists
FOR SELECT
USING (is_active());

CREATE POLICY setlists_insert_editor ON setlists
FOR INSERT
WITH CHECK (is_editor());

CREATE POLICY setlists_update_editor ON setlists
FOR UPDATE
USING (is_editor())
WITH CHECK (is_editor());

CREATE POLICY setlists_delete_editor ON setlists
FOR DELETE
USING (is_editor());

CREATE POLICY setlist_items_select_active ON setlist_items
FOR SELECT
USING (is_active());

CREATE POLICY setlist_items_insert_editor ON setlist_items
FOR INSERT
WITH CHECK (is_editor());

CREATE POLICY setlist_items_update_editor ON setlist_items
FOR UPDATE
USING (is_editor())
WITH CHECK (is_editor());

CREATE POLICY setlist_items_delete_editor ON setlist_items
FOR DELETE
USING (is_editor());

-- Members read only their own answers; everyone else's are shown as counts per voice part
-- (event_response_counts). Editors read all, to record who was present.
CREATE POLICY attendance_select_own_or_editor ON attendance
FOR SELECT
USING (is_active() AND (user_id = auth.uid() OR is_editor()));

CREATE POLICY attendance_insert_member ON attendance
FOR INSERT
WITH CHECK (
  is_active()
  AND (
    is_editor()
    OR (user_id = auth.uid() AND is_active())
  )
);

CREATE POLICY attendance_update_member ON attendance
FOR UPDATE
USING (
  is_active()
  AND (
    is_editor()
    OR (user_id = auth.uid() AND is_active())
  )
)
WITH CHECK (
  is_active()
  AND (
    is_editor()
    OR (user_id = auth.uid() AND is_active())
  )
);

CREATE POLICY attendance_delete_editor ON attendance
FOR DELETE
USING (is_editor());

-- ============================================================================
-- Messages and polls
-- ============================================================================

-- as_choir: posted in the choir's name by an editor; the author is still stored.
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  parent_id uuid NULL REFERENCES messages(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz NULL,
  as_choir boolean NOT NULL DEFAULT false
);

CREATE TABLE message_reads (
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, group_id)
);

CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- The Worker POSTs to every stored endpoint, so a member must not be able to point it at
  -- any URL. These are the browsers' push services: Firebase (Chrome, Edge on Android,
  -- Samsung Internet, Opera), Mozilla (Firefox), Apple (Safari) and Windows (Edge on Windows).
  CONSTRAINT push_subscriptions_endpoint_push_service CHECK (
    endpoint ~ '^https://(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
  )
);

CREATE TABLE polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  question text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 500),
  multiple boolean NOT NULL DEFAULT false,
  closes_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE poll_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 300),
  position int NOT NULL
);

-- (id, poll_id) lets a vote's option be checked against the vote's poll.
CREATE UNIQUE INDEX idx_poll_options_id_poll_id ON poll_options(id, poll_id);
CREATE INDEX idx_poll_options_poll_id ON poll_options(poll_id);

CREATE TABLE poll_votes (
  poll_id uuid NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  option_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (option_id, user_id),
  FOREIGN KEY (option_id, poll_id) REFERENCES poll_options(id, poll_id) ON DELETE CASCADE
);

CREATE INDEX idx_messages_group_id_created_at ON messages(group_id, created_at);
CREATE INDEX idx_messages_parent_id ON messages(parent_id);
CREATE INDEX idx_messages_created_at ON messages(created_at);
CREATE INDEX idx_message_reads_last_read_at ON message_reads(last_read_at);

-- A comment belongs to a message in the same group.
CREATE OR REPLACE FUNCTION messages_parent_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM messages m
      WHERE m.id = NEW.parent_id AND m.group_id = NEW.group_id
    ) THEN
      RAISE EXCEPTION 'parent message must exist in the same group' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER messages_before_insert
BEFORE INSERT ON messages
FOR EACH ROW EXECUTE FUNCTION messages_parent_check();

CREATE TRIGGER messages_before_update
BEFORE UPDATE ON messages
FOR EACH ROW EXECUTE FUNCTION messages_parent_check();

CREATE OR REPLACE FUNCTION messages_prevent_immutable_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.group_id <> OLD.group_id
     OR NEW.author_id <> OLD.author_id
     OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
     OR NEW.created_at <> OLD.created_at
  THEN
    RAISE EXCEPTION 'cannot modify immutable columns' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER messages_before_update_immutable
BEFORE UPDATE ON messages
FOR EACH ROW EXECUTE FUNCTION messages_prevent_immutable_change();

-- A message's time is set by the database. Otherwise a member could date a post in the future,
-- keep it at the top and make it count as unread for everyone. Requests through the API run as
-- anon or authenticated; the demo seed and the Worker's service role may still set past times.
CREATE OR REPLACE FUNCTION messages_set_created_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    NEW.created_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER messages_before_insert_created_at
BEFORE INSERT ON messages
FOR EACH ROW EXECUTE FUNCTION messages_set_created_at();

-- A vote needs an open poll, and a single-choice poll takes one vote per member.
CREATE OR REPLACE FUNCTION poll_votes_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  poll_closed boolean;
  is_multiple boolean;
BEGIN
  -- Serialise votes by the same user in the same poll until the transaction ends.
  PERFORM pg_advisory_xact_lock(hashtext(NEW.poll_id::text || ':' || NEW.user_id::text));

  SELECT (p.closes_at IS NOT NULL AND p.closes_at <= now()), p.multiple
    INTO poll_closed, is_multiple
  FROM polls p
  WHERE p.id = NEW.poll_id;

  IF poll_closed THEN
    RAISE EXCEPTION 'poll is closed' USING ERRCODE = '42501';
  END IF;

  IF is_multiple IS FALSE AND EXISTS (
    SELECT 1 FROM poll_votes pv
    WHERE pv.poll_id = NEW.poll_id AND pv.user_id = NEW.user_id
  ) THEN
    RAISE EXCEPTION 'single choice poll: one vote only' USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER poll_votes_before_insert
BEFORE INSERT ON poll_votes
FOR EACH ROW EXECUTE FUNCTION poll_votes_check();

CREATE OR REPLACE FUNCTION unread_counts()
RETURNS TABLE(group_id uuid, unread int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT g.id, COALESCE(count(m.id), 0)::int
  FROM groups g
  LEFT JOIN messages m ON m.group_id = g.id AND m.parent_id IS NULL
  LEFT JOIN message_reads mr ON mr.group_id = g.id AND mr.user_id = auth.uid()
  WHERE is_active() AND in_group(g.id)
    AND m.author_id <> auth.uid()
    AND (mr.last_read_at IS NULL OR m.created_at > mr.last_read_at)
  GROUP BY g.id;
$$;

REVOKE ALL ON FUNCTION unread_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION unread_counts() TO authenticated;

-- Vote counts per option, for members of the poll's group (votes themselves stay private).
CREATE OR REPLACE FUNCTION poll_results(p uuid)
RETURNS TABLE(option_id uuid, votes int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT po.id, COALESCE(count(pv.option_id), 0)::int
  FROM poll_options po
  LEFT JOIN poll_votes pv ON pv.option_id = po.id
  WHERE po.poll_id = p
    AND EXISTS (
      SELECT 1 FROM polls p2
      WHERE p2.id = p AND is_active() AND in_group(p2.group_id)
    )
  GROUP BY po.id
  ORDER BY po.position;
$$;

REVOKE ALL ON FUNCTION poll_results(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION poll_results(uuid) TO authenticated;

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE poll_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE poll_votes ENABLE ROW LEVEL SECURITY;

CREATE POLICY messages_select ON messages
FOR SELECT
USING (is_active() AND in_group(group_id));

CREATE POLICY messages_insert ON messages
FOR INSERT
WITH CHECK (
  is_active() AND in_group(group_id) AND author_id = auth.uid()
  AND (NOT as_choir OR is_editor())
);

CREATE POLICY messages_update ON messages
FOR UPDATE
USING (author_id = auth.uid() AND is_active() AND in_group(group_id))
WITH CHECK (
  author_id = auth.uid() AND is_active() AND in_group(group_id)
  AND (NOT as_choir OR is_editor())
);

CREATE POLICY messages_delete ON messages
FOR DELETE
USING ((author_id = auth.uid() AND is_active() AND in_group(group_id)) OR is_admin());

CREATE POLICY message_reads_select ON message_reads
FOR SELECT
USING (user_id = auth.uid() AND is_active() AND in_group(group_id));

CREATE POLICY message_reads_insert ON message_reads
FOR INSERT
WITH CHECK (user_id = auth.uid() AND is_active() AND in_group(group_id));

CREATE POLICY message_reads_update ON message_reads
FOR UPDATE
USING (user_id = auth.uid() AND is_active() AND in_group(group_id))
WITH CHECK (user_id = auth.uid() AND is_active() AND in_group(group_id));

CREATE POLICY message_reads_delete ON message_reads
FOR DELETE
USING (user_id = auth.uid() AND is_active() AND in_group(group_id));

CREATE POLICY push_subscriptions_select ON push_subscriptions
FOR SELECT
USING (user_id = auth.uid() AND is_active());

CREATE POLICY push_subscriptions_insert ON push_subscriptions
FOR INSERT
WITH CHECK (user_id = auth.uid() AND is_active());

CREATE POLICY push_subscriptions_delete ON push_subscriptions
FOR DELETE
USING (user_id = auth.uid() AND is_active());

CREATE POLICY polls_select ON polls
FOR SELECT
USING (is_active() AND in_group(group_id));

CREATE POLICY polls_insert ON polls
FOR INSERT
WITH CHECK (is_editor() AND created_by = auth.uid() AND in_group(group_id));

CREATE POLICY polls_update ON polls
FOR UPDATE
USING (is_editor())
WITH CHECK (is_editor());

CREATE POLICY polls_delete ON polls
FOR DELETE
USING (is_editor());

CREATE POLICY poll_options_select ON poll_options
FOR SELECT
USING (EXISTS (
  SELECT 1 FROM polls p
  WHERE p.id = poll_id AND is_active() AND in_group(p.group_id)
));

CREATE POLICY poll_options_insert ON poll_options
FOR INSERT
WITH CHECK (is_editor());

CREATE POLICY poll_options_update ON poll_options
FOR UPDATE
USING (is_editor())
WITH CHECK (is_editor());

CREATE POLICY poll_options_delete ON poll_options
FOR DELETE
USING (is_editor());

CREATE POLICY poll_votes_select ON poll_votes
FOR SELECT
USING (EXISTS (
  SELECT 1 FROM polls p
  WHERE p.id = poll_id AND is_active() AND in_group(p.group_id)
));

CREATE POLICY poll_votes_insert ON poll_votes
FOR INSERT
WITH CHECK (
  user_id = auth.uid()
  AND is_active()
  AND EXISTS (
    SELECT 1 FROM polls p
    WHERE p.id = poll_id
      AND in_group(p.group_id)
      AND (p.closes_at IS NULL OR p.closes_at > now())
  )
);

CREATE POLICY poll_votes_delete ON poll_votes
FOR DELETE
USING (
  user_id = auth.uid()
  AND is_active()
  AND EXISTS (
    SELECT 1 FROM polls p
    WHERE p.id = poll_id
      AND in_group(p.group_id)
      AND (p.closes_at IS NULL OR p.closes_at > now())
  )
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE messages;
  END IF;
END $$;

-- ============================================================================
-- Table privileges
-- ============================================================================

-- New Supabase projects grant the API roles no row access on new tables, so it is
-- granted here; row level security then decides which rows each user sees or changes.
-- Visitors who are not signed in get nothing, and no API role may TRUNCATE (it ignores
-- row level security).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  profiles, groups, group_members, invite_codes,
  songs, song_files, score_annotations,
  events, setlists, setlist_items, attendance,
  messages, message_reads, polls, poll_options
  TO authenticated;
-- The practice list tables get exactly the privileges the app uses, as in the live databases.
REVOKE ALL ON TABLE practice_lists, practice_list_songs FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE practice_lists, practice_list_songs TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE push_subscriptions, poll_votes TO authenticated;

-- A file's place, size and type are set by the Worker's upload; signed-in users may only
-- change its descriptive fields.
REVOKE UPDATE ON TABLE song_files FROM authenticated;
GRANT UPDATE (kind, voice_part, filename) ON TABLE song_files TO authenticated;

-- A voice part's code is the key other tables use: names, order and colour may change.
REVOKE ALL ON TABLE voice_parts FROM authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE voice_parts TO authenticated;
GRANT UPDATE (name_nb, name_en, sort, color) ON TABLE voice_parts TO authenticated;

-- The service role (the files Worker's secret key: backups, reminders, push) bypasses row
-- level security and gets full row access, also to tables added later.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON TABLE voice_parts TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
