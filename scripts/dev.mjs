import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

console.log('\n==================================================');
console.log('☕ MEMULAI KONCOKU POS (LOCAL FULL-STACK)');
console.log('==================================================');
console.log('• Backend API  : http://localhost:3001');
console.log('• Frontend Web : http://localhost:5173');
console.log('• Database     : koncoku-local.db (SQLite lokal)');
console.log('--------------------------------------------------\n');

// 1. Jalankan Backend API Server (dengan --watch agar otomatis reload saat backend/shared berubah)
const apiProcess = spawn('npx', ['vite-node', '--watch', 'scripts/localApiServer.ts'], {
  cwd: rootDir,
  stdio: 'inherit',
  env: { ...process.env, PORT: '3001' },
});

// 2. Jalankan Frontend Vite Server (di dalam direktori apps/web agar Tailwind & Vite mendeteksi config lokal dengan presisi)
const webProcess = spawn('npx', ['vite'], {
  cwd: path.resolve(rootDir, 'apps/web'),
  stdio: 'inherit',
});

function cleanup() {
  console.log('\nMematikan dev server...');
  apiProcess.kill();
  webProcess.kill();
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
