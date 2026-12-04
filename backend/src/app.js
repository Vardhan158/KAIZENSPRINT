const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const path = require('path');
const fs = require('fs');

const requestIdMiddleware = require('../middleware/requestId');
const v1ApiRouter = require('./api/v1/index');

// Legacy routes
const authRoutes = require('../routes/authRoutes');
const userRoutes = require('../routes/userRoutes');
const projectRoutes = require('../routes/projectRoutes');
const sprintRoutes = require('../routes/sprintRoutes');
const taskRoutes = require('../routes/taskRoutes');
const bugRoutes = require('../routes/bugRoutes');
const progressRoutes = require('../routes/progressRoutes');
const analyticsRoutes = require('../routes/analyticsRoutes');
const notificationRoutes = require('../routes/notificationRoutes');
const settingsRoutes = require('../routes/settingsRoutes');
const auditLogRoutes = require('../routes/auditLogRoutes');
const exportRoutes = require('../routes/exportRoutes');

const uploadsDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

const app = express();

// Trust proxy for Render / load balancer environment
app.set('trust proxy', 1);

// Request ID Correlation Middleware
app.use(requestIdMiddleware);

// Security Headers & NoSQL Injection Protection
app.use(helmet({ contentSecurityPolicy: false }));
app.use(mongoSanitize());

// Bulletproof CORS configuration supporting credentials and all origins (localhost & production)
const corsOptions = {
  origin: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  credentials: true,
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json());

// Health Check Endpoints for Render
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'healthy', uptime: process.uptime(), timestamp: new Date() });
});

// Backend Fallback HTML Handler for Password Reset Links clicked from Email
app.get('/reset-password', (req, res) => {
  const token = req.query.token || '';
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Password — Kaizen Sprint</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-sans">
  <div class="w-full max-w-md bg-white p-10 rounded-2xl border border-slate-200 shadow-xl space-y-6">
    <div class="text-center space-y-2">
      <h1 class="text-2xl font-extrabold text-slate-900 tracking-tight">Reset Password</h1>
      <p class="text-xs text-slate-600 font-medium">Enter your secure new password below.</p>
    </div>
    <div id="alert" class="hidden p-3.5 rounded-xl text-xs font-semibold"></div>
    <form id="resetForm" class="space-y-4">
      <input type="hidden" id="token" value="${token}">
      <div class="space-y-1.5">
        <label class="block text-xs font-bold text-slate-800 uppercase tracking-wider">New Password</label>
        <input type="password" id="newPassword" required placeholder="••••••••" class="w-full border border-slate-300 rounded-xl h-11 px-4 text-sm font-medium focus:outline-none focus:border-blue-600">
        <p class="text-[11px] text-slate-500">Must be 8+ chars with uppercase, lowercase, number & special char.</p>
      </div>
      <div class="space-y-1.5">
        <label class="block text-xs font-bold text-slate-800 uppercase tracking-wider">Confirm Password</label>
        <input type="password" id="confirmPassword" required placeholder="••••••••" class="w-full border border-slate-300 rounded-xl h-11 px-4 text-sm font-medium focus:outline-none focus:border-blue-600">
      </div>
      <button type="submit" id="submitBtn" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm h-11 rounded-xl shadow-md transition-all cursor-pointer">Confirm New Password</button>
    </form>
    <div class="pt-4 border-t border-slate-200 text-center text-xs text-slate-600">
      <a href="/login" class="text-blue-600 font-bold hover:underline">Back to Login</a>
    </div>
  </div>
  <script>
    const form = document.getElementById('resetForm');
    const alertBox = document.getElementById('alert');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = document.getElementById('token').value;
      const newPassword = document.getElementById('newPassword').value;
      const confirmPassword = document.getElementById('confirmPassword').value;
      alertBox.classList.add('hidden');
      if (newPassword !== confirmPassword) {
        alertBox.textContent = 'Passwords do not match.';
        alertBox.className = 'p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold';
        alertBox.classList.remove('hidden');
        return;
      }
      try {
        const res = await fetch('/api/v1/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, newPassword })
        });
        const data = await res.json();
        if (res.ok) {
          alertBox.textContent = 'Password reset successful! Redirecting to login...';
          alertBox.className = 'p-5 bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-xl text-xs text-center font-bold';
          alertBox.classList.remove('hidden');
          setTimeout(() => { window.location.href = '/login'; }, 2000);
        } else {
          alertBox.textContent = data.error || 'Password reset failed.';
          alertBox.className = 'p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold';
          alertBox.classList.remove('hidden');
        }
      } catch (err) {
        alertBox.textContent = 'Network error during password reset.';
        alertBox.className = 'p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold';
        alertBox.classList.remove('hidden');
      }
    });
  </script>
</body>
</html>`);
});

// Serve frontend fallback UI for browser visits to backend domain
app.get(['/', '/login', '/dashboard', '/admin', '/employee', '/forgot-password', '/activate-account'], (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>KaizenSprint — Enterprise Agile OS</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-sans">
  <div class="w-full max-w-md bg-white p-10 rounded-2xl border border-slate-200 shadow-xl space-y-6">
    <div class="text-center space-y-2">
      <h1 class="text-2xl font-extrabold text-[#172554] tracking-tight">Sign In to Workspace</h1>
      <p class="text-xs text-slate-500 font-medium">Enter your corporate email and password to access KaizenSprint.</p>
    </div>
    <div id="alert" class="hidden p-3.5 rounded-xl text-xs font-semibold"></div>
    <form id="loginForm" class="space-y-4">
      <div class="space-y-1.5">
        <label class="block text-xs font-bold text-slate-700 uppercase tracking-wider">Corporate Email Address</label>
        <input type="email" id="email" required placeholder="name@company.com" class="w-full border border-slate-300 rounded-xl h-11 px-4 text-sm font-medium focus:outline-none focus:border-blue-600">
      </div>
      <div class="space-y-1.5">
        <label class="block text-xs font-bold text-slate-700 uppercase tracking-wider">Password</label>
        <input type="password" id="password" required placeholder="••••••••" class="w-full border border-slate-300 rounded-xl h-11 px-4 text-sm font-medium focus:outline-none focus:border-blue-600">
      </div>
      <button type="submit" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm h-11 rounded-xl shadow-md transition-all cursor-pointer">Sign In to Workspace</button>
    </form>
    <div class="pt-4 border-t border-slate-200 text-center text-xs text-slate-500">
      <a href="/forgot-password" class="text-blue-600 font-semibold hover:underline">Forgot password?</a>
    </div>
  </div>
  <script>
    const form = document.getElementById('loginForm');
    const alertBox = document.getElementById('alert');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      alertBox.classList.add('hidden');
      try {
        const res = await fetch('/api/v1/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (res.ok) {
          localStorage.setItem('jira_token', data.token);
          localStorage.setItem('jira_user', JSON.stringify(data.user));
          alertBox.textContent = 'Sign in successful! Redirecting...';
          alertBox.className = 'p-4 bg-emerald-50 text-emerald-900 border border-emerald-300 rounded-xl text-xs text-center font-bold';
          alertBox.classList.remove('hidden');
          setTimeout(() => {
            window.location.href = data.user.role === 'admin' ? '/admin/dashboard' : '/employee/dashboard';
          }, 1000);
        } else {
          alertBox.textContent = data.error || 'Invalid credentials.';
          alertBox.className = 'p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold';
          alertBox.classList.remove('hidden');
        }
      } catch (err) {
        alertBox.textContent = 'Network error during sign in.';
        alertBox.className = 'p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold';
        alertBox.classList.remove('hidden');
      }
    });
  </script>
</body>
</html>`);
});

// Auth Endpoint Rate Limiting
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skip: (req) => req.method === 'OPTIONS',
  message: { error: 'Too many authentication attempts. Please try again after 15 minutes.' }
});

app.use('/api/v1/auth', authLimiter);
app.use('/api/auth', authLimiter);

app.use('/uploads', express.static(uploadsDir));

// V1 API Endpoints
app.use('/api/v1', v1ApiRouter);

// Legacy API Endpoints for complete backward compatibility
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/sprints', sprintRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/bugs', bugRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/audit-logs', auditLogRoutes);
app.use('/api/export', exportRoutes);

module.exports = app;
