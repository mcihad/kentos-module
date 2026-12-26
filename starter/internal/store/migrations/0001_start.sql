CREATE TABLE users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    login text NOT NULL UNIQUE CHECK (login ~ '^[a-z0-9][a-z0-9._-]{1,49}$'),
    name text NOT NULL CHECK (name <> ''),
    role text NOT NULL CHECK (role IN ('admin', 'user')),
    password text NOT NULL,
    -- True for a password that somebody else chose or saw.
    must_change boolean NOT NULL DEFAULT true,
    active boolean NOT NULL DEFAULT true,
    failures integer NOT NULL DEFAULT 0,
    locked_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    -- Only the hash, so nobody can sign in with what stands in a backup.
    token bytea PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE requests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title text NOT NULL CHECK (title <> ''),
    description text NOT NULL,
    state text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'open', 'done')),
    owner_id bigint NOT NULL REFERENCES users,
    -- Grows with every change, so nobody overwrites the change of somebody else without seeing it.
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX requests_owner_id ON requests (owner_id);

-- Who did what and when. It never contains the content of a record.
CREATE TABLE audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    happened_at timestamptz NOT NULL DEFAULT now(),
    user_id bigint NOT NULL REFERENCES users,
    action text NOT NULL,
    record_id bigint NOT NULL
);

-- A search for "isik" also finds "IŞIK" and "ışık". Without this, "I" and "ı" are different letters for the database.
CREATE FUNCTION plain(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN lower(translate($1, 'ıİIğĞüÜşŞöÖçÇ', 'iiigguussoocc'));
