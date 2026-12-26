import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { build } from 'esbuild';

const rootDir = process.cwd();
const outDir = path.resolve(rootDir, '..', 'DhartiAgri-Deploy-Only');

console.log('1/4 Building minified client (dist/, no sourcemaps)...');
execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });

console.log('2/4 Preparing clean runtime directory:', outDir);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'api'), { recursive: true });

console.log('3/4 Compiling & minifying server bundle (no TS source included)...');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const runtimeDeps = {
  '@google/genai': pkg.dependencies['@google/genai'],
  dotenv: pkg.dependencies['dotenv'],
  express: pkg.dependencies['express'],
  qrcode: pkg.dependencies['qrcode'],
};

await build({
  entryPoints: [path.join(rootDir, 'server.ts')],
  bundle: true,
  minify: true,
  sourcemap: false,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: path.join(outDir, 'server.mjs'),
  external: [...Object.keys(runtimeDeps), 'vite'],
  banner: {
    js: '// Compiled runtime bundle for Dharti Agri Rentals (source excluded)',
  },
});

fs.writeFileSync(
  path.join(outDir, 'api', 'index.mjs'),
  "import app from '../server.mjs';\nexport default app;\n",
  'utf8'
);

console.log('4/4 Copying static runtime assets & deployment configs...');
fs.cpSync(path.join(rootDir, 'dist'), path.join(outDir, 'dist'), { recursive: true });
if (fs.existsSync(path.join(rootDir, 'public'))) {
  fs.cpSync(path.join(rootDir, 'public'), path.join(outDir, 'public'), { recursive: true });
}

for (const file of ['.env.example']) {
  const p = path.join(rootDir, file);
  if (fs.existsSync(p)) {
    fs.copyFileSync(p, path.join(outDir, file));
  }
}

fs.writeFileSync(
  path.join(outDir, '.gitignore'),
  'node_modules/\ndata/\n.vercel/\n.DS_Store\n*.log\n.env*\n!.env.example\n',
  'utf8'
);

fs.writeFileSync(
  path.join(outDir, '.vercelignore'),
  'node_modules\ndata\n.env*\n.vercel\nOpen Dharti Agri.bat\n*.log\n',
  'utf8'
);

fs.writeFileSync(
  path.join(outDir, 'vercel.json'),
  JSON.stringify(
    {
      version: 2,
      buildCommand: 'echo Using prebuilt dist bundle',
      outputDirectory: 'dist',
      functions: {
        'api/index.mjs': {
          maxDuration: 30,
        },
      },
      rewrites: [
        { source: '/api/(.*)', destination: '/api/index.mjs' },
        { source: '/(.*)', destination: '/index.html' },
      ],
    },
    null,
    2
  ) + '\n',
  'utf8'
);

fs.writeFileSync(
  path.join(outDir, 'package.json'),
  JSON.stringify(
    {
      name: 'dharti-agri-rentals-runtime',
      private: true,
      version: pkg.version || '1.0.0',
      type: 'module',
      scripts: {
        start: 'node server.mjs',
        'vercel-build': 'echo Using prebuilt runtime bundle',
      },
      dependencies: runtimeDeps,
    },
    null,
    2
  ) + '\n',
  'utf8'
);

fs.writeFileSync(
  path.join(outDir, 'Open Dharti Agri.bat'),
  `@echo off
setlocal
title Dharti Agri Rentals (Runtime)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [Error] Node.js is not installed. Please install Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)
if not exist "node_modules\\express\\package.json" (
  echo Installing runtime dependencies...
  call npm install --omit=dev
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
start "" /b node -e "const cp=require('child_process');let n=0;const t=setInterval(()=>{n++;fetch('http://localhost:3000/api/health').then(r=>{if(r.ok){clearInterval(t);cp.spawn('cmd',['/c','start','','http://localhost:3000'],{detached:true,stdio:'ignore'}).unref();}}).catch(()=>{});if(n>40)clearInterval(t);},500);"
set NODE_ENV=production
node server.mjs
if errorlevel 1 pause
`,
  'utf8'
);

console.log('Done! Compiled deploy-only package ready at:', outDir);
