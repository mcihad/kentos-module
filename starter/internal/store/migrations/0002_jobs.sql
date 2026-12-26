-- It belongs to the package internal/jobs.
CREATE TABLE jobs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL,
    -- The records that the job needs, such as a request and the user who gets a mail about it.
    numbers bigint[] NOT NULL,
    run_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0
);

-- The last day on which each nightly job started.
CREATE TABLE nights (
    kind text PRIMARY KEY,
    day date NOT NULL
);
