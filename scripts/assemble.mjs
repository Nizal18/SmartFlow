import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(p,'utf8').replace(/\r\n/g,'\n');
const script=read('web/app.js')+'\n'+read('web/collaboration.js')+'\n'+read('web/notifications.js')+'\nstartApp();';
const html=read('web/index.html').replace('__CSS__',()=>read('web/style.css')).replace('__JS__',()=>script);
writeFileSync('worker/index.js','const HTML='+JSON.stringify(html)+';\nconst SCRIPT_HASH='+JSON.stringify(createHash('sha256').update(script).digest('base64'))+';\n'+read('worker/shared.js')+'\n'+read('worker/notifications.js')+'\n'+read('worker/api.js'));
