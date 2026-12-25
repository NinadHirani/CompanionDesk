'use strict';
// Synthetic developer-only SQLite benchmark. Uses Node's built-in SQLite,
// not the packaged sql.js runtime; no user data, network, or dependencies.
// Run with Node >=22.13 (node:sqlite availability varies by Node release).
const sqlite = typeof process.getBuiltinModule === 'function' ? process.getBuiltinModule('node:sqlite') : null;
if (!sqlite) throw new Error('This optional benchmark requires a Node runtime with built-in node:sqlite (22.13+).');
const { DatabaseSync } = sqlite;
const { performance } = require('node:perf_hooks');
const CH = require('../src/chat-history');
const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE conversations(id INTEGER PRIMARY KEY,title TEXT,created_at TEXT,updated_at TEXT); CREATE TABLE chat_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,role TEXT,content TEXT,created_at TEXT); CREATE INDEX idx_chat_messages_conv ON chat_messages(conversation_id,id);');
db.exec("INSERT INTO conversations VALUES(1,'Fixture','2026-12-25','2026-12-25'); BEGIN");
const insert = db.prepare('INSERT INTO chat_messages VALUES(?,?,?,?,?)');
for (let i=1;i<=10000;i++) insert.run(i,1,i%2?'user':'assistant','synthetic message '.repeat(24)+i,'2026-12-25');
db.exec('COMMIT');
const adapter = { all(sql,params=[]) { return db.prepare(sql).all(...params); } };
function measure(fn) {
  for (let i=0;i<5;i++) fn();
  const times=[]; let rows=0;
  for (let i=0;i<30;i++) {
    const start=performance.now(); const r=fn(); times.push(performance.now()-start); rows=r.messages.length;
  }
  times.sort((a,b)=>a-b); return {rows,p50_ms:+times[14].toFixed(3),p95_ms:+times[28].toFixed(3)};
}
const baseline = measure(()=>CH.getMessages(adapter,1));
const page = measure(()=>CH.getMessagesPage(adapter,1,{pageSize:50}));
const context = measure(()=>CH.getMessagesPage(adapter,1,{pageSize:CH.MAX_CONTEXT_TURNS}));
console.log(JSON.stringify({runtime:process.version,fixture_rows:10000,samples:30,baseline,page,context,scope:'Node SQLite synthetic query/materialization only; not sql.js, app startup, M1/Android or model latency'},null,2));
db.close();
