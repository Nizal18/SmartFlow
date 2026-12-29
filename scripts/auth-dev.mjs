// Real local sign-in mode, separate database. Do not deploy to public networks.
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createLocalAuthServer} from './local-auth.mjs';
const args=process.argv.slice(2);
const i=args.indexOf('--port'),port=i>=0?Number(args[i+1]):5180;
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Choose a port between 1024 and 65535.');
const folder=fileURLToPath(new URL('../.local-data/',import.meta.url));
mkdirSync(folder,{recursive:true});
const {server,closeDB}=createLocalAuthServer(folder+'nexflow-v5.sqlite');
server.listen(port,'127.0.0.1',()=>console.log('NexFlow V5 (local authentication): http://127.0.0.1:'+port+' | persistent .local-data/nexflow-v5.sqlite'));
function stop(){server.close(()=>{closeDB();process.exit(0)})}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
