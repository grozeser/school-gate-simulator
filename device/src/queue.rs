use rusqlite::{Connection, params};
use std::time::Duration;

pub struct Queue(Connection);

pub struct Pending {
    pub id: String,
    pub payload: String,
    pub drop_reply: bool,
    pub attempts: u32,
}

impl Queue {
    pub fn open(path: &str) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(3))?;
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=FULL;
             CREATE TABLE IF NOT EXISTS queue (
               event_id TEXT PRIMARY KEY,
               payload TEXT NOT NULL,
               drop_reply INTEGER NOT NULL,
               attempts INTEGER NOT NULL DEFAULT 0,
               next_attempt INTEGER NOT NULL DEFAULT 0
             );",
        )?;
        Ok(Self(db))
    }

    pub fn push(&self, id: &str, payload: &str, drop_reply: bool) -> rusqlite::Result<()> {
        self.0.execute(
            "INSERT INTO queue (event_id,payload,drop_reply) VALUES (?,?,?)",
            params![id, payload, drop_reply],
        )?;
        Ok(())
    }

    pub fn ready(&self) -> rusqlite::Result<Vec<Pending>> {
        let mut query = self.0.prepare(
            "SELECT event_id,payload,drop_reply,attempts FROM queue
             WHERE next_attempt <= unixepoch() ORDER BY rowid LIMIT 20",
        )?;
        query.query_map([], |row| {
            Ok(Pending {
                id: row.get(0)?,
                payload: row.get(1)?,
                drop_reply: row.get(2)?,
                attempts: row.get(3)?,
            })
        })?.collect()
    }

    pub fn settle(&self, pending: &Pending, acked: bool) -> rusqlite::Result<()> {
        if acked {
            self.0.execute("DELETE FROM queue WHERE event_id = ?", [&pending.id])?;
        } else {
            let delay = 1u32 << (pending.attempts.saturating_add(1).min(4));
            self.0.execute(
                "UPDATE queue SET attempts=attempts+1,next_attempt=unixepoch()+? WHERE event_id=?",
                params![delay, pending.id],
            )?;
        }
        Ok(())
    }

    pub fn count(&self) -> rusqlite::Result<u64> {
        self.0.query_row("SELECT count(*) FROM queue", [], |row| row.get(0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsent_event_survives_reopen_and_ack_removes_it() -> anyhow::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("queue.sqlite");
        let path = path.to_str().unwrap();
        Queue::open(path)?.push("test-event", "payload", true)?;
        let db = Queue::open(path)?;
        let pending = db.ready()?.pop().unwrap();
        assert_eq!(pending.id, "test-event");
        assert_eq!(pending.payload, "payload");
        assert!(pending.drop_reply);
        db.settle(&pending, false)?;
        assert_eq!(db.count()?, 1);
        assert!(db.ready()?.is_empty());
        db.settle(&pending, true)?;
        assert_eq!(Queue::open(path)?.count()?, 0);
        Ok(())
    }
}
