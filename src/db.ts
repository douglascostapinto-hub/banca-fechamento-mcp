import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

export const db = new Database(path.join(dataDir, "banca.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS cruzamento_groups (
  name TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS logins (
  login TEXT PRIMARY KEY,
  cruzamento_group TEXT REFERENCES cruzamento_groups(name)
);

CREATE TABLE IF NOT EXISTS socios (
  nome TEXT PRIMARY KEY,
  partes INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS weeks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  memoria_inicial REAL NOT NULL,
  resultado_semana REAL,
  comissao_pct REAL NOT NULL DEFAULT 0.30,
  ganho_semana REAL,
  comissao_override REAL,
  comissao_paga REAL,
  memoria_final REAL,
  total_eds REAL,
  carry_in_snapshot TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT
);

CREATE TABLE IF NOT EXISTS week_results (
  week_id INTEGER NOT NULL REFERENCES weeks(id),
  login TEXT NOT NULL,
  resultado REAL NOT NULL,
  PRIMARY KEY (week_id, login)
);

CREATE TABLE IF NOT EXISTS carry_balances (
  entity TEXT PRIMARY KEY,
  credito REAL NOT NULL DEFAULT 0,
  saldo_devedor REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week_id INTEGER NOT NULL REFERENCES weeks(id),
  entity TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('recebido','pago')),
  amount REAL NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

function seedIfEmpty() {
  const groupCount = db.prepare("SELECT COUNT(*) AS c FROM cruzamento_groups").get() as { c: number };
  if (groupCount.c === 0) {
    const insertGroup = db.prepare("INSERT INTO cruzamento_groups (name) VALUES (?)");
    const insertLogin = db.prepare("INSERT INTO logins (login, cruzamento_group) VALUES (?, ?)");
    const seed: Record<string, string[]> = {
      "Dinho/Antonio": ["EDILEYCAMPOS", "ANTONIOCOSTA"],
      "Jarlan/Lucio": ["JARLANRIBEIRO", "LUCIODANTASRN"],
      "Calvin/Abraão/Julio": ["CALVINKLAUS", "ABRAAO84", "JULIOBARBOSA"],
    };
    const tx = db.transaction(() => {
      for (const [group, members] of Object.entries(seed)) {
        insertGroup.run(group);
        for (const login of members) insertLogin.run(login, group);
      }
    });
    tx();
  }

  const socioCount = db.prepare("SELECT COUNT(*) AS c FROM socios").get() as { c: number };
  if (socioCount.c === 0) {
    const insertSocio = db.prepare("INSERT INTO socios (nome, partes) VALUES (?, ?)");
    insertSocio.run("Alvaro", 2);
    insertSocio.run("Douglas", 1);
  }

  const memoria = db.prepare("SELECT value FROM state WHERE key = 'memoria_atual'").get();
  if (!memoria) {
    db.prepare("INSERT INTO state (key, value) VALUES ('memoria_atual', '0')").run();
  }
}

seedIfEmpty();
