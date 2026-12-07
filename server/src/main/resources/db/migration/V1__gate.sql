CREATE TABLE devices (
    device_id varchar(40) PRIMARY KEY,
    label text NOT NULL,
    last_seen_at timestamptz
);
CREATE TABLE passages (
    event_id uuid PRIMARY KEY,
    device_id varchar(40) NOT NULL REFERENCES devices(device_id),
    occurred_at timestamptz(3) NOT NULL,
    direction varchar(5) NOT NULL CHECK (direction IN ('ENTRY', 'EXIT')),
    card_id varchar(13) NOT NULL CHECK (card_id ~ '^DEMO-CARD-[0-9]{3}$'),
    received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX passages_time ON passages (occurred_at DESC, event_id DESC);
CREATE INDEX passages_device_time ON passages (device_id, occurred_at DESC, event_id DESC);
INSERT INTO devices (device_id, label) VALUES ('gate-demo-01', 'Главный вход');
