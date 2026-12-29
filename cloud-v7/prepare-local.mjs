import {randomBytes} from 'node:crypto';
import {writeFileSync,existsSync} from 'node:fs';
const file=new URL('.dev.vars',import.meta.url);
if(!existsSync(file)){writeFileSync(file,'NEXFLOW_SESSION_KEY='+randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600});console.log('Created local session secret without displaying it.')}
else console.log('Local secret file already exists; unchanged.');
