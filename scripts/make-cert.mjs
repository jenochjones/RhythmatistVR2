// Self-signed cert for LAN HTTPS (Quest WebXR requires a secure context).
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
mkdirSync(new URL('../certs', import.meta.url), { recursive: true });
const sans = ['DNS:localhost', 'IP:127.0.0.1'];
for (const list of Object.values(networkInterfaces())) for (const n of list ?? []) if (n.family === 'IPv4' && !n.internal) sans.push(`IP:${n.address}`);
try {
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','365',
    '-keyout','certs/key.pem','-out','certs/cert.pem','-subj','/CN=rithmatic-arena',
    '-addext',`subjectAltName=${sans.join(',')}`], { stdio: 'inherit', cwd: new URL('..', import.meta.url) });
  console.log('Wrote certs/key.pem + certs/cert.pem for', sans.join(' '));
  console.log('On the Quest, open the https URL once and accept the certificate warning.');
} catch { console.error('openssl not found. Install openssl, or use a tunnel (ngrok/cloudflared) for HTTPS.'); process.exit(1); }
