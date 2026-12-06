// LAN address discovery + self-signed HTTPS certificate.
// Phones only allow camera access on secure (https) pages, so the server
// always runs HTTPS with a certificate that covers every LAN IP of this laptop.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import selfsigned from 'selfsigned';

export function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  // Prefer typical home-router ranges first.
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  return out.sort((a, b) => rank(a) - rank(b));
}

export function loadOrCreateCert(dir) {
  const ips = lanAddresses();
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  const metaFile = path.join(dir, 'meta.json');
  try {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const covered = ips.every((ip) => meta.ips.includes(ip));
    if (covered && Date.now() < meta.expires) {
      return { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
    }
  } catch { /* no cached cert yet */ }

  const allIps = Array.from(new Set(['127.0.0.1', ...ips]));
  const pems = selfsigned.generate([{ name: 'commonName', value: 'utsav-live.local' }], {
    keySize: 2048,
    days: 825,
    algorithm: 'sha256',
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          ...allIps.map((ip) => ({ type: 7, ip })),
        ],
      },
    ],
  });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(keyFile, pems.private, { mode: 0o600 });
  fs.writeFileSync(certFile, pems.cert);
  fs.writeFileSync(metaFile, JSON.stringify({ ips: allIps, expires: Date.now() + 800 * 864e5 }));
  return { key: pems.private, cert: pems.cert };
}
