// Server cold start and warm response benchmark utility
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');

async function runBenchmark() {
  console.log('=== RENDER STARTUP & WARM RESPONSE BENCHMARK ===');

  const startTime = Date.now();
  const serverPath = path.join(__dirname, '../server.js');

  // Measure cold startup time (spawn server process)
  const serverProcess = spawn('node', [serverPath], {
    env: { ...process.env, PORT: '5001' },
    stdio: 'ignore'
  });

  let coldStartMs = 0;
  const maxWait = 15000;
  const interval = 100;
  let elapsed = 0;

  while (elapsed < maxWait) {
    try {
      await new Promise((resolve, reject) => {
        const req = http.get('http://localhost:5001/api/health', (res) => {
          if (res.statusCode === 200 || res.statusCode === 404) resolve();
          else reject(new Error(`Status ${res.statusCode}`));
        });
        req.on('error', reject);
        req.setTimeout(50, () => { req.destroy(); reject(new Error('timeout')); });
      });
      coldStartMs = Date.now() - startTime;
      console.log(`[COLD START] Server started & health check responded in: ${coldStartMs}ms`);
      break;
    } catch {
      await new Promise(r => setTimeout(r, interval));
      elapsed += interval;
    }
  }

  if (!coldStartMs) {
    console.error('[COLD START] Failed to start server within timeout.');
    serverProcess.kill();
    process.exit(1);
  }

  // Measure warm response times (subsequent requests)
  console.log('[WARM RESPONSE] Measuring warm response times...');
  const warmTimes = [];
  for (let i = 0; i < 5; i++) {
    const warmStart = Date.now();
    await new Promise((resolve) => {
      http.get('http://localhost:5001/api/health', (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          warmTimes.push(Date.now() - warmStart);
          resolve();
        });
      }).on('error', resolve);
    });
  }

  const avgWarmTime = warmTimes.reduce((a, b) => a + b, 0) / warmTimes.length;
  console.log(`[WARM RESPONSE] Samples: ${warmTimes.join('ms, ')}ms`);
  console.log(`[WARM RESPONSE] Average warm response time: ${avgWarmTime.toFixed(2)}ms`);

  serverProcess.kill();
  console.log('=== BENCHMARK COMPLETED SUCCESSFULLY ===');
  process.exit(0);
}

runBenchmark().catch(err => {
  console.error('Benchmark error:', err);
  process.exit(1);
});
