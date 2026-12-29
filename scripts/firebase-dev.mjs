// Local development only. Firebase manages accounts; workspace data stays local.
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createFirebaseAuthServer} from './firebase-auth.mjs';
const args=process.argv.slice(2),i=args.indexOf('--port'),port=i>=0?Number(args[i+1]):5181;
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Choose a port between 1024 and 65535.');
const folder=fileURLToPath(new URL('../.local-data/',import.meta.url));
mkdirSync(folder,{recursive:true});
// Firebase web API key identifies the project, not an administrator credential.
const {server,closeDB}=createFirebaseAuthServer(folder+'nexflow-v6.sqlite',{
 projectId:process.env.FIREBASE_PROJECT_ID,
 apiKey:process.env.FIREBASE_WEB_API_KEY
});
server.listen(port,'127.0.0.1',()=>console.log('NexFlow V6 | http://127.0.0.1:'+port+' | Firebase: configured project | .local-data/nexflow-v6.sqlite'));
function stop(){server.close(()=>{closeDB();process.exit(0)})}
process.on('SIGINT',stop);process.on('SIGTERM',stop);

