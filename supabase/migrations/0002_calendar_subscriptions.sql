-- Private, revocable read-only calendar feeds. Only a one-way hash of each feed
-- token is stored; the Worker is the sole reader of feed event data.

ALTER TABLE events
  ADD COLUMN calendar_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN calendar_sequence integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION calendar_touch_event() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.calendar_updated_at := now();
    NEW.calendar_sequence := 0;
  ELSE
    NEW.calendar_updated_at := clock_timestamp();
    NEW.calendar_sequence := OLD.calendar_sequence + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER events_calendar_touch
  BEFORE INSERT OR UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION calendar_touch_event();

CREATE TABLE calendar_subscriptions (
  user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE calendar_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE calendar_subscriptions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE calendar_subscriptions TO service_role;

CREATE TABLE calendar_event_deletions (
  event_id uuid PRIMARY KEY,
  title text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  location text,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  sequence integer NOT NULL CHECK (sequence >= 1)
);

ALTER TABLE calendar_event_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE calendar_event_deletions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE calendar_event_deletions TO service_role;

CREATE OR REPLACE FUNCTION calendar_remember_deleted_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO calendar_event_deletions (event_id, title, starts_at, ends_at, location, deleted_at, sequence)
  VALUES (OLD.id, OLD.title, OLD.starts_at, OLD.ends_at, OLD.location, clock_timestamp(), OLD.calendar_sequence + 1)
  ON CONFLICT (event_id) DO UPDATE
    SET title = EXCLUDED.title,
        starts_at = EXCLUDED.starts_at,
        ends_at = EXCLUDED.ends_at,
        location = EXCLUDED.location,
        deleted_at = EXCLUDED.deleted_at,
        sequence = EXCLUDED.sequence;
  RETURN OLD;
END;
$$;

CREATE TRIGGER events_calendar_remember_delete
  AFTER DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION calendar_remember_deleted_event();

CREATE OR REPLACE FUNCTION calendar_clear_deleted_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM calendar_event_deletions WHERE event_id = NEW.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER events_calendar_clear_deleted
  AFTER INSERT ON events
  FOR EACH ROW EXECUTE FUNCTION calendar_clear_deleted_event();

CREATE OR REPLACE FUNCTION rotate_calendar_subscription(p_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'invalid calendar subscription' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'active member required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO calendar_subscriptions (user_id, token_hash)
  VALUES (auth.uid(), p_token_hash)
  ON CONFLICT (user_id) DO UPDATE
    SET token_hash = EXCLUDED.token_hash,
        created_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION revoke_calendar_subscription() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM calendar_subscriptions WHERE user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION calendar_subscription_enabled() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM calendar_subscriptions s
    JOIN profiles p ON p.id = s.user_id
    WHERE s.user_id = auth.uid() AND p.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION calendar_feed_events(p_token_hash text)
RETURNS TABLE (
  event_id uuid,
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  location text,
  updated_at timestamptz,
  sequence integer,
  cancelled boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.title, e.starts_at, e.ends_at, e.location,
         e.calendar_updated_at, e.calendar_sequence, false
  FROM events e
  WHERE EXISTS (
    SELECT 1
    FROM calendar_subscriptions s
    JOIN profiles p ON p.id = s.user_id
    WHERE s.token_hash = p_token_hash AND p.status = 'active'
  )
  UNION ALL
  SELECT d.event_id, d.title, d.starts_at, d.ends_at, d.location,
         d.deleted_at, d.sequence, true
  FROM calendar_event_deletions d
  WHERE EXISTS (
    SELECT 1
    FROM calendar_subscriptions s
    JOIN profiles p ON p.id = s.user_id
    WHERE s.token_hash = p_token_hash AND p.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION calendar_feed_token_valid(p_token_hash text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM calendar_subscriptions s
    JOIN profiles p ON p.id = s.user_id
    WHERE s.token_hash = p_token_hash AND p.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION rotate_calendar_subscription(text),
  revoke_calendar_subscription(), calendar_subscription_enabled(), calendar_feed_events(text),
  calendar_feed_token_valid(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rotate_calendar_subscription(text),
  revoke_calendar_subscription(), calendar_subscription_enabled()
  TO authenticated;
GRANT EXECUTE ON FUNCTION calendar_feed_events(text), calendar_feed_token_valid(text) TO service_role;

REVOKE ALL ON FUNCTION calendar_remember_deleted_event(), calendar_clear_deleted_event()
  FROM PUBLIC, anon, authenticated, service_role;
