const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 4001;

app.use(cors());
app.use(express.json());

// Request logging middleware
app.use((req, res, next) => {
  console.log(`[TARGET-SERVICE] ${req.method} ${req.url}`);
  next();
});

// 1. Health check endpoint (Public)
app.get('/api/public/health', (req, res) => {
  res.json({
    status: 'UP',
    service: 'target-service',
    timestamp: new Date().toISOString()
  });
});

// 2. User profile endpoint (Mock internal - no auth checks performed here)
app.get('/api/users/:userId/profile', (req, res) => {
  const { userId } = req.params;
  res.json({
    userId,
    name: `Mock User (${userId})`,
    email: `${userId.toLowerCase()}@example.com`,
    role: 'user',
    joinedAt: '2026-01-15T08:00:00.000Z'
  });
});

// 3. Admin system logs endpoint (Mock internal - no auth checks performed here)
app.get('/api/admin/system-logs', (req, res) => {
  res.json([
    {
      id: 'log_88321',
      level: 'INFO',
      message: 'System audit log retrieved from target-service',
      timestamp: new Date().toISOString()
    },
    {
      id: 'log_88322',
      level: 'WARN',
      message: 'High CPU utilization detected on worker node 3',
      timestamp: new Date().toISOString()
    }
  ]);
});

// Fallback 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: 'Target service route not found' });
});

app.listen(PORT, () => {
  console.log(`[TARGET-SERVICE] Microservice running on http://localhost:${PORT}`);
});
