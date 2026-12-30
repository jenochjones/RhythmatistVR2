// Runs the WS/game server (:8443) and the Vite HTTPS dev client (:5173) together.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
if (!existsSync(new URL('../certs/cert.pem', import.meta.url))) {
  try { execFileSync('node', ['scripts/make-cert.mjs'], { stdio: 'inherit' }); }
  catch { console.warn('Could not make a cert; game server will run HTTP (Quest needs HTTPS or a tunnel).'); }
}
const procs = [
  spawn('npm', ['run','dev:server'], { stdio:'inherit', shell:true }),
  spawn('npm', ['run','dev:client'], { stdio:'inherit', shell:true }),
];
const stop=()=>procs.forEach(p=>p.kill('SIGINT'));
process.on('SIGINT',stop); process.on('SIGTERM',stop);
procs.forEach(p=>p.on('exit',code=>{ if(code) { stop(); process.exit(code); } }));
