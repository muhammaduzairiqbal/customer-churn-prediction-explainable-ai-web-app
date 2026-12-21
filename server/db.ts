import Database from "better-sqlite3";
import fs from "node:fs";import path from "node:path";
export type DB=ReturnType<typeof Database>;
export function openDb(file=process.env.DATABASE_PATH||"./data/churn.db"):DB{
  if(file!==":memory:")fs.mkdirSync(path.dirname(path.resolve(file)),{recursive:true});
  const db=new Database(file);db.pragma("journal_mode = WAL");db.pragma("foreign_keys = ON");
  db.exec(`
  CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,city TEXT DEFAULT '',joined_month INTEGER DEFAULT 1,
    loyalty INTEGER DEFAULT 0,distance_km REAL DEFAULT 2,complaints INTEGER DEFAULT 0,discount_rate REAL DEFAULT 0.2,
    churned INTEGER,source TEXT DEFAULT 'sample',features TEXT);
  CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY AUTOINCREMENT,customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    month INTEGER NOT NULL,day INTEGER NOT NULL,category TEXT NOT NULL,items INTEGER NOT NULL,amount INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_p_cust ON purchases(customer_id,month);
  CREATE TABLE IF NOT EXISTS models(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at TEXT NOT NULL,kind TEXT NOT NULL,label TEXT NOT NULL,
    metrics TEXT NOT NULL,params TEXT NOT NULL,medians TEXT NOT NULL,importance TEXT NOT NULL,active INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS snapshots(month INTEGER PRIMARY KEY,label TEXT NOT NULL,customers INTEGER,churn_rate REAL,high_risk INTEGER,
    medium_risk INTEGER,revenue_at_risk INTEGER,saved INTEGER,lost INTEGER,accuracy REAL,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS retention(id INTEGER PRIMARY KEY AUTOINCREMENT,customer_id INTEGER NOT NULL,offer TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS mapping_memory(fingerprint TEXT PRIMARY KEY,mapping TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS uploads(id INTEGER PRIMARY KEY AUTOINCREMENT,filename TEXT,rows INTEGER,created_at TEXT);
  `);
  return db;
}
