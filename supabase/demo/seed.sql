-- The public demo's data (docs/DEMO.md). Run this file once in the demo's Supabase project,
-- after supabase/migrations/0001_schema.sql, then supabase/demo/supabase.sql. Never run it in
-- a choir's database: demo_reset() deletes every song, event and message.
--
-- demo_reset() puts the demo back as it was: a made-up choir with fictional members, songs,
-- setlists, a calendar around today, messages and a poll. It first gives the three shared logins
-- their addresses back, then refuses to run if any user outside the demo (an e-mail address not
-- ending in @example.org) exists.

CREATE OR REPLACE FUNCTION demo_uuid(n int) RETURNS uuid
LANGUAGE sql IMMUTABLE AS $$
  SELECT ('d0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

-- An Oslo wall-clock time, weeks from the Monday of this week.
CREATE OR REPLACE FUNCTION demo_time(weeks int, weekday int, at_time time) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  SELECT (date_trunc('week', now() AT TIME ZONE 'Europe/Oslo')
          + make_interval(weeks => weeks, days => weekday - 1) + at_time) AT TIME ZONE 'Europe/Oslo';
$$;

CREATE OR REPLACE FUNCTION demo_reset() RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_admin uuid := demo_uuid(1);
  v_editor uuid := demo_uuid(2);
  v_member uuid := demo_uuid(3);
  v_alle uuid;
  v_sopran uuid;
  v_party uuid;
  v_concert uuid := demo_uuid(301);
  -- The concert is five weeks ahead; its term names the practice list and the concert.
  v_concert_at timestamptz := demo_time(5, 6, '18:00');
  v_concert_term boolean := extract(month FROM v_concert_at AT TIME ZONE 'Europe/Oslo') <= 6;
  v_concert_name text := CASE WHEN v_concert_term THEN 'Vårkonsert' ELSE 'Høstkonsert' END;
  v_christmas uuid := demo_uuid(302);
  v_term uuid := demo_uuid(311);
  v_coffee uuid := demo_uuid(501);
  v_poll uuid := demo_uuid(601);
BEGIN
  -- A visitor may have changed a shared login's address, which would trip the guard below.
  UPDATE auth.users u SET email = v.email
  FROM (VALUES (demo_uuid(1), 'admin@example.org'), (demo_uuid(2), 'editor@example.org'),
               (demo_uuid(3), 'member@example.org')) AS v(id, email)
  WHERE u.id = v.id AND u.email IS DISTINCT FROM v.email;

  IF EXISTS (SELECT 1 FROM auth.users WHERE email IS NULL OR email NOT LIKE '%@example.org') THEN
    RAISE EXCEPTION 'demo_reset: this database has users outside the demo; refusing to reset it';
  END IF;

  TRUNCATE songs, practice_lists, setlists, events, messages, message_reads, polls, invite_codes,
    push_subscriptions, group_members CASCADE;

  -- People: the three shared logins first, then the rest of the choir.
  DROP TABLE IF EXISTS pg_temp.demo_people;
  CREATE TEMP TABLE demo_people (n int, name text, email text, part text, role text);
  INSERT INTO demo_people VALUES
    (1, 'Ingrid Berg', 'admin@example.org', 'S', 'admin'),
    (2, 'Lars Haugen', 'editor@example.org', 'B', 'editor'),
    (3, 'Sofie Lund', 'member@example.org', 'A', 'member'),
    (4, 'Marte Dahl', 'marte@example.org', 'S', 'member'),
    (5, 'Hanne Moe', 'hanne@example.org', 'S', 'member'),
    (6, 'Eli Strand', 'eli@example.org', 'A', 'member'),
    (7, 'Nora Bakke', 'nora@example.org', 'A', 'member'),
    (8, 'Per Lie', 'per@example.org', 'T', 'member'),
    (9, 'Ola Nygård', 'ola@example.org', 'T', 'member'),
    (10, 'Jonas Sæther', 'jonas@example.org', 'T', 'editor'),
    (11, 'Erik Holm', 'erik@example.org', 'B', 'member'),
    (12, 'Anders Fjeld', 'anders@example.org', 'B', 'member'),
    (13, 'Knut Rød', 'knut@example.org', 'B', 'member');

  INSERT INTO auth.users (id, email, raw_user_meta_data)
  SELECT demo_uuid(n), email, jsonb_build_object('full_name', name) FROM demo_people
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;

  -- A mixed choir: SATB instead of the default TTBB. The voice part trigger keeps one group
  -- per part, also when the demo's admin has renamed or deleted one.
  UPDATE profiles SET voice_part = NULL WHERE voice_part NOT IN ('S', 'A', 'T', 'B');
  DELETE FROM voice_parts WHERE code NOT IN ('S', 'A', 'T', 'B');
  INSERT INTO voice_parts (code, name_nb, name_en, sort, color) VALUES
    ('S', 'Sopran', 'Soprano', 10, 'red'),
    ('A', 'Alt', 'Alto', 20, 'orange'),
    ('T', 'Tenor', 'Tenor', 30, 'green'),
    ('B', 'Bass', 'Bass', 40, 'blue')
  ON CONFLICT (code) DO UPDATE
  SET name_nb = EXCLUDED.name_nb, name_en = EXCLUDED.name_en, sort = EXCLUDED.sort, color = EXCLUDED.color;

  UPDATE profiles p
  SET full_name = d.name, email = d.email, voice_part = d.part, role = d.role, status = 'active',
      locale = 'nb', phone = NULL, approval_requested_at = NULL
  FROM demo_people d
  WHERE p.id = demo_uuid(d.n);

  DELETE FROM groups WHERE kind = 'custom';
  INSERT INTO groups (slug, name_nb, name_en, kind) VALUES
    ('alle', 'Alle', 'All', 'all'),
    ('admins', 'Administratorer', 'Admins', 'admins')
  ON CONFLICT (slug) DO UPDATE SET name_nb = EXCLUDED.name_nb, name_en = EXCLUDED.name_en, kind = EXCLUDED.kind;
  INSERT INTO groups (slug, name_nb, name_en, kind) VALUES ('festkomiteen', 'Festkomiteen', 'Party committee', 'custom')
  RETURNING id INTO v_party;
  INSERT INTO group_members (group_id, user_id)
  SELECT v_party, demo_uuid(n) FROM unnest(ARRAY[3, 5, 9, 12]) AS n;
  SELECT id INTO v_alle FROM groups WHERE slug = 'alle';
  SELECT id INTO v_sopran FROM groups WHERE kind = 'voice' AND voice_part = 'S';

  INSERT INTO invite_codes (code, voice_part, role, expires_at, max_uses, created_by)
  VALUES ('KORDEMO1', 'A', 'member', now() + interval '30 days', 10, v_admin);

  -- Songs, all in the public domain.
  INSERT INTO songs (id, title, composer, arranger, language, status, lyrics, notes) VALUES
    (demo_uuid(101), 'Ave verum corpus', 'W. A. Mozart', NULL, 'la', 'active',
     E'[Ave verum corpus,]{S+A} natum de Maria virgine,\nvere passum, immolatum in cruce pro homine,\n\n[cujus latus perforatum]{T+B} unda fluxit et sanguine:\nesto nobis praegustatum in mortis examine.',
     'Rolig, legato. Pust etter «homine».'),
    (demo_uuid(102), 'Cantate Domino', 'H. L. Hassler', NULL, 'la', 'active',
     E'Cantate Domino canticum novum,\ncantate Domino omnis terra.\n\nCantate Domino et benedicite nomini ejus,\nannuntiate de die in diem salutare ejus.',
     NULL),
    (demo_uuid(103), 'Ja, vi elsker', 'Rikard Nordraak', NULL, 'nb', 'active',
     E'Ja, vi elsker dette landet,\nsom det stiger frem,\nfuret, værbitt over vannet,\nmed de tusen hjem.\n\n[Elsker, elsker det og tenker]{T+B}\npå vår far og mor\nog den saganatt som senker\ndrømmer på vår jord.',
     'Tekst: Bjørnstjerne Bjørnson.'),
    (demo_uuid(104), 'Shenandoah', 'Tradisjonell', NULL, 'en', 'active',
     E'Oh Shenandoah, I long to see you,\n[Away, you rolling river.]{A+T+B}\nOh Shenandoah, I long to see you,\nAway, I''m bound away\n''Cross the wide Missouri.',
     'Solo i første vers.'),
    (demo_uuid(105), 'Vårsøg', 'Edvard Grieg', NULL, 'nn', 'upcoming', NULL, 'Tekst: A. O. Vinje.'),
    (demo_uuid(106), 'Kjerringa med staven', 'Folketone', NULL, 'nb', 'upcoming', NULL, NULL),
    (demo_uuid(107), 'Deep River', 'Spiritual', NULL, 'en', 'upcoming', NULL, NULL),
    (demo_uuid(108), 'Den store hvite flokk', 'Folketone', 'Edvard Grieg', 'nb', 'archive', NULL, NULL),
    (demo_uuid(109), 'Locus iste', 'Anton Bruckner', NULL, 'la', 'archive', NULL, NULL);

  -- The concert's term's practice list («Vår 2027»).
  INSERT INTO practice_lists (id, name, notes, is_current) VALUES
    (v_term, CASE WHEN v_concert_term THEN 'Vår ' ELSE 'Høst ' END
               || extract(year FROM v_concert_at AT TIME ZONE 'Europe/Oslo')::int,
     'Det vi øver på dette semesteret.', true);
  INSERT INTO practice_list_songs (practice_list_id, song_id, position) VALUES
    (v_term, demo_uuid(101), 1), (v_term, demo_uuid(102), 2), (v_term, demo_uuid(103), 3),
    (v_term, demo_uuid(104), 4), (v_term, demo_uuid(105), 5), (v_term, demo_uuid(106), 6);

  INSERT INTO setlists (id, name, notes, practice_list_id) VALUES
    (v_concert, v_concert_name, 'Svart antrekk. Oppmøte 17:00 for oppvarming.', v_term);
  INSERT INTO setlists (id, name, archived) VALUES (v_christmas, 'Julekonsert i fjor', true);
  INSERT INTO setlist_items (setlist_id, position, kind, song_id, title, note) VALUES
    (v_concert, 1, 'heading', NULL, 'Første avdeling', NULL),
    (v_concert, 2, 'song', demo_uuid(102), NULL, 'Blandet oppstilling'),
    (v_concert, 3, 'song', demo_uuid(101), NULL, NULL),
    (v_concert, 4, 'break', NULL, 'Pause, 20 min', NULL),
    (v_concert, 5, 'heading', NULL, 'Andre avdeling', NULL),
    (v_concert, 6, 'external', NULL, 'Kulturskolens strykere', 'To satser fra Holbergsuiten'),
    (v_concert, 7, 'song', demo_uuid(104), NULL, 'Solo: Ola'),
    (v_concert, 8, 'song', demo_uuid(105), NULL, NULL),
    (v_concert, 9, 'song', demo_uuid(103), NULL, 'Publikum synger med'),
    (v_christmas, 1, 'song', demo_uuid(108), NULL, NULL),
    (v_christmas, 2, 'song', demo_uuid(109), NULL, NULL),
    (v_christmas, 3, 'song', demo_uuid(107), NULL, NULL);

  -- A rehearsal every Tuesday from four weeks ago, a seminar and the concert.
  INSERT INTO events (id, title, kind, starts_at, ends_at, location, description, setlist_id, practice_list_id)
  SELECT demo_uuid(200 + w + 10), 'Øvelse', 'rehearsal', demo_time(w, 2, '18:30'), demo_time(w, 2, '21:00'),
         'Øvingslokalet', NULL, NULL, v_term
  FROM generate_series(-4, 7) AS w;
  INSERT INTO events (id, title, kind, starts_at, ends_at, location, description, setlist_id) VALUES
    (demo_uuid(250), 'Korseminar', 'other', demo_time(3, 6, '10:00'), demo_time(3, 6, '16:00'),
     'Kulturhuset', 'Hele dagen med gjestedirigent. Lunsj er inkludert.', NULL),
    (demo_uuid(251), v_concert_name, 'concert', v_concert_at, demo_time(5, 6, '20:00'),
     'Kulturhuset', 'Generalprøve kl. 15:00.', v_concert);

  -- Answers from the rest of the choir; the shared logins answer the past only, so the
  -- visitor can answer the coming ones. Attendance is recorded as the demo's editor.
  PERFORM set_config('request.jwt.claim.sub', v_editor::text, true);
  INSERT INTO attendance (event_id, user_id, response, present)
  SELECT e.id, demo_uuid(d.n),
         (ARRAY['yes', 'yes', 'yes', 'yes', 'yes', 'yes', 'no', 'maybe'])[1 + abs(hashtext(e.id::text || d.n)) % 8],
         CASE WHEN e.starts_at < now() THEN abs(hashtext(d.n || e.id::text)) % 6 <> 0 END
  FROM events e CROSS JOIN demo_people d
  WHERE e.attendance_enabled AND (e.starts_at < now() OR d.n > 3);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  INSERT INTO messages (id, group_id, author_id, body, parent_id, created_at, as_choir) VALUES
    (demo_uuid(500), v_alle, v_admin,
     E'Velkommen til Demokoret! Her kan du se hvordan Korista fungerer. Se deg gjerne rundt, alt nullstilles hver hele time.',
     NULL, now() - interval '3 days', true),
    (demo_uuid(502), v_alle, v_editor, 'Vi starter med Vårsøg på tirsdag, så se gjerne gjennom den på forhånd.',
     NULL, now() - interval '2 days', false),
    (v_coffee, v_alle, demo_uuid(8), 'Er det noen som kan ta med kaffe på tirsdag?', NULL, now() - interval '20 hours', false);
  INSERT INTO messages (group_id, author_id, body, parent_id, created_at) VALUES
    (v_alle, demo_uuid(5), 'Jeg tar med!', v_coffee, now() - interval '19 hours'),
    (v_sopran, demo_uuid(4), 'Sopraner: vi tar en ekstra runde på slutten av Ave verum før øvelsen.', NULL, now() - interval '5 hours'),
    (v_party, demo_uuid(9), 'Forslag til sted for sommeravslutningen?', NULL, now() - interval '1 day');

  -- The shared logins have read up to yesterday, so the newest messages show as unread.
  INSERT INTO message_reads (user_id, group_id, last_read_at)
  SELECT demo_uuid(n), g.id, now() - interval '1 day' FROM unnest(ARRAY[1, 2, 3]) AS n CROSS JOIN groups g;

  INSERT INTO polls (id, group_id, question, multiple, closes_at, created_by)
  VALUES (v_poll, v_alle, 'Hvilken dag passer best for ekstraøvelse før konserten?', true, now() + interval '7 days', v_editor);
  INSERT INTO poll_options (id, poll_id, label, position) VALUES
    (demo_uuid(611), v_poll, 'Torsdag kveld', 1),
    (demo_uuid(612), v_poll, 'Lørdag formiddag', 2),
    (demo_uuid(613), v_poll, 'Søndag ettermiddag', 3);
  INSERT INTO poll_votes (poll_id, option_id, user_id)
  SELECT v_poll, demo_uuid(611 + (n % 3)), demo_uuid(n) FROM generate_series(4, 12) AS n;
END;
$$;

-- Only the database owner (the hourly job) may reset the demo or use its helpers.
REVOKE ALL ON FUNCTION demo_reset(), demo_uuid(int), demo_time(int, int, time) FROM PUBLIC, anon, authenticated;
