import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const migrations=fileURLToPath(new URL('../drizzle/',import.meta.url));
export function localDB(filename=':memory:'){
 const db=new DatabaseSync(filename);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 if(filename!==':memory:')db.exec('PRAGMA journal_mode=WAL;');
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec('CREATE TABLE IF NOT EXISTS local_schema_migrations (name TEXT PRIMARY KEY)');
  for(const f of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort()){
   if(db.prepare('SELECT name FROM local_schema_migrations WHERE name=?').get(f))continue;
   db.exec(readFileSync(migrations+f,'utf8'));
   db.prepare('INSERT INTO local_schema_migrations(name) VALUES (?)').run(f);
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');db.close();throw e}
 function statement(sql,args=[]){
  const execute=()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}});
  return {bind(...params){return statement(sql,params)},first:async()=>db.prepare(sql).get(...args),all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>execute(),execute};
 }
 return {prepare:statement,async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const out=stmts.map(st=>st.execute());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}},close(){db.close()}};
}
