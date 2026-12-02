// Migración de esquema v1 -> v2: añade historial de épocas de llave.
// Idempotente: puede ejecutarse varias veces sin efectos secundarios.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const dataDir = path.resolve(process.env.DATA_DIR || "./data");
const db = new Database(path.join(dataDir, "study.db"));
db.pragma("journal_mode = WAL");

const cols = db.prepare("PRAGMA table_info(events)").all().map((c) => c.name);
if (!cols.includes("key_epoch")) {
  db.exec("ALTER TABLE events ADD COLUMN key_epoch INTEGER NOT NULL DEFAULT 1");
  console.log("events: columna key_epoch añadida");
} else {
  console.log("events: key_epoch ya presente");
}
db.exec(fs.readFileSync("server/schema.sql", "utf8"));
console.log("room_key_epochs:", db.prepare("select count(*) c from room_key_epochs").get().c);
console.log("events:", db.prepare("select count(*) c from events").get().c,
            "| usuarios:", db.prepare("select count(*) c from users").get().c,
            "| salas:", db.prepare("select count(*) c from rooms").get().c);
db.close();
