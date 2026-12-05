import Database from "@tauri-apps/plugin-sql";

// This will hold the database connection
let db: Database | null = null;

export async function getDb() {
  if (db) return db;

  // "sqlite:legerok.db" must match what we put in the Rust migrations
  db = await Database.load("sqlite:legerok.db");

  const cols = await db.select<{ name: string }[]>("PRAGMA table_info(boards)");
  if (!cols.some((c) => c.name === "pinned")) {
    await db.execute(
      "ALTER TABLE boards ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0"
    );
  }

  return db;
}

// Optional: helper to close the connection later if needed
export async function closeDb() {
  if (db) {
    await db.close();
    db = null;
  }
}