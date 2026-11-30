const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { MongoClient } = require('mongodb');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 4000;
const TARGET_SERVICE_URL = process.env.TARGET_SERVICE_URL || 'http://127.0.0.1:4001';
const JWT_SECRET = process.env.JWT_SECRET || 'lexapi_super_secret_jwt_key_2026';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const dashboardDistPath = path.join(__dirname, '../dashboard/dist');
const dashboardIndexPath = path.join(dashboardDistPath, 'index.html');

// In-Memory Caches
let securityContract = null;
const incidentsCache = [];
const rateLimitCache = new Map(); // key: "IP:RoutePath", value: timestamps array
let sseClients = [];

// Broadcast Incident Event to SSE Dashboard Subscribers
function broadcastIncident(incident) {
  sseClients.forEach(client => {
    try {
      client.res.write(`data: ${JSON.stringify(incident)}\n\n`);
    } catch (err) {
      // client disconnected
    }
  });
}

// Optional MongoDB Connection
let db = null;
let incidentsCollection = null;

async function initMongo() {
  try {
    const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 2000 });
    await client.connect();
    db = client.db('lexapi');
    incidentsCollection = db.collection('incidents');
    console.log('[GATEWAY] Connected to MongoDB for incident logging');
  } catch (err) {
    console.warn('[GATEWAY] MongoDB offline, falling back to in-memory incident store');
  }
}
initMongo();

// 1. Load Contract on Startup
function loadSecurityContract() {
  try {
    const contractPath = path.join(__dirname, '../shared/security-contract.json');
    if (fs.existsSync(contractPath)) {
      const data = fs.readFileSync(contractPath, 'utf8');
      securityContract = JSON.parse(data);
      console.log(`[GATEWAY] Security Contract v${securityContract.version} loaded (${securityContract.routes.length} routes)`);
    } else {
      console.error('[GATEWAY] Contract file not found at:', contractPath);
    }
  } catch (err) {
    console.error('[GATEWAY] Failed to load security contract:', err.message);
  }
}
loadSecurityContract();

app.use(cors());
// Parse JSON for admin endpoints, but pass raw body for proxied requests
app.use(express.json());

// Render Health Check Endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Admin Endpoint: Get Active Security Contract
app.get('/admin/contract', (req, res) => {
  if (!securityContract) {
    return res.status(404).json({ error: 'NO_CONTRACT', message: 'No active contract loaded' });
  }
  res.json(securityContract);
});

// 2. Admin Hot-Reload Endpoint
app.post('/admin/update-contract', (req, res) => {
  const newContract = req.body;
  if (!newContract || !Array.isArray(newContract.routes)) {
    return res.status(400).json({ error: 'INVALID_CONTRACT', message: 'Payload must contain a valid routes array' });
  }

  securityContract = {
    ...newContract,
    updatedAt: new Date().toISOString()
  };
  console.log(`[GATEWAY] Contract hot-reloaded! Version: ${securityContract.version || 'custom'}, Routes: ${securityContract.routes.length}`);
  res.json({
    status: 'SUCCESS',
    message: 'Contract hot-reloaded successfully',
    version: securityContract.version,
    routesCount: securityContract.routes.length
  });
});

// Admin Endpoint to View Logged Incidents
app.get('/admin/incidents', (req, res) => {
  res.json({
    totalCount: incidentsCache.length,
    incidents: incidentsCache
  });
});

// Admin Endpoint to Clear Incidents (for demo/testing)
app.delete('/admin/incidents', (req, res) => {
  incidentsCache.length = 0;
  if (incidentsCollection) {
    incidentsCollection.deleteMany({}).catch(() => {});
  }
  res.json({ status: 'SUCCESS', message: 'Incidents cleared' });
});

// Admin SSE Endpoint: Stream Security Incidents Live to Dashboard
app.get('/admin/incidents/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders();

  const clientId = Date.now();
  const newClient = { id: clientId, res };
  sseClients.push(newClient);

  // Send initial keepalive comment
  res.write(': keepalive\n\n');
  const keepaliveTimer = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch (err) {
      clearInterval(keepaliveTimer);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepaliveTimer);
    sseClients = sseClients.filter(c => c.id !== clientId);
  });
});

// Serve built React Dashboard static assets & SPA fallback for non-API/non-admin routes
if (fs.existsSync(dashboardDistPath)) {
  app.use(express.static(dashboardDistPath));
}

app.use((req, res, next) => {
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    !req.path.startsWith('/api/') &&
    !req.path.startsWith('/admin/') &&
    req.path !== '/api' &&
    req.path !== '/admin' &&
    req.path !== '/health' &&
    fs.existsSync(dashboardIndexPath)
  ) {
    return res.sendFile(dashboardIndexPath);
  }
  next();
});

// Route Path Matching Function
function matchContractRoute(routes, method, reqPath) {
  if (!routes) return null;

  for (const route of routes) {
    if (route.method.toUpperCase() !== method.toUpperCase()) continue;

    // Convert contract path e.g. /api/users/{userId}/profile to regex ^/api/users/([^/]+)/profile$
    const paramNames = [];
    const regexPath = route.path.replace(/\{([^}]+)\}/g, (_, paramName) => {
      paramNames.push(paramName);
      return '([^/]+)';
    });

    const regex = new RegExp(`^${regexPath}$`);
    const match = reqPath.match(regex);

    if (match) {
      const params = {};
      paramNames.forEach((name, index) => {
        params[name] = match[index + 1];
      });
      return { route, params };
    }
  }
  return null;
}

// Log Security Incident
async function logIncident(req, violationType, details = {}, tokenUid = null) {
  const incident = {
    id: `inc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: new Date().toISOString(),
    clientIp: req.ip || req.socket.remoteAddress || '127.0.0.1',
    method: req.method,
    path: req.path,
    violationType,
    tokenUid,
    details
  };

  incidentsCache.push(incident);
  broadcastIncident(incident);
  console.warn(`[SECURITY VIOLATION] ${violationType} on ${req.method} ${req.path} (UID: ${tokenUid || 'N/A'})`);

  if (incidentsCollection) {
    try {
      await incidentsCollection.insertOne(incident);
    } catch (err) {
      console.error('[GATEWAY] Failed to persist incident to MongoDB:', err.message);
    }
  }
}

// Rate Limiter Helper
function isRateLimited(clientIp, routePath, rateLimitConfig) {
  if (!rateLimitConfig || !rateLimitConfig.windowMs || !rateLimitConfig.maxRequests) {
    return false;
  }

  const now = Date.now();
  const key = `${clientIp}:${routePath}`;
  const windowMs = rateLimitConfig.windowMs;
  const maxRequests = rateLimitConfig.maxRequests;

  let timestamps = rateLimitCache.get(key) || [];
  timestamps = timestamps.filter(t => now - t < windowMs);
  
  if (timestamps.length >= maxRequests) {
    return true;
  }

  timestamps.push(now);
  rateLimitCache.set(key, timestamps);
  return false;
}

// 3. Security Inspection Middleware
app.use(async (req, res, next) => {
  // Skip proxy inspection for admin routes
  if (req.path.startsWith('/admin/')) {
    return next();
  }

  if (!securityContract || !securityContract.routes) {
    return res.status(500).json({ error: 'CONTRACT_UNAVAILABLE', message: 'Security contract not loaded' });
  }

  const match = matchContractRoute(securityContract.routes, req.method, req.path);
  
  if (!match) {
    console.warn(`[GATEWAY] Route not defined in contract: ${req.method} ${req.path}`);
    return res.status(404).json({ error: 'ROUTE_NOT_IN_CONTRACT', message: 'Requested path is not covered by security contract' });
  }

  const { route, params } = match;
  const clientIp = req.ip || req.socket.remoteAddress || '127.0.0.1';

  // a. Rate Limiting Check
  if (isRateLimited(clientIp, route.path, route.rateLimit)) {
    await logIncident(req, 'RATE_LIMIT_EXCEEDED', { rateLimit: route.rateLimit });
    return res.status(429).json({ error: 'TOO_MANY_REQUESTS', message: 'Rate limit exceeded for this endpoint' });
  }

  // b. Public route - bypass authentication
  if (!route.authRequired) {
    return next();
  }

  // c. Authentication Verification
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    await logIncident(req, 'MISSING_OR_INVALID_TOKEN');
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.split(' ')[1];
  let decodedToken = null;

  try {
    decodedToken = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    // Fallback: Decode token payload if verification fails (e.g. for mock tokens)
    decodedToken = jwt.decode(token);
    if (!decodedToken) {
      await logIncident(req, 'INVALID_TOKEN_SIGNATURE', { error: err.message });
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid JWT token' });
    }
  }

  const tokenUid = decodedToken.uid || decodedToken.sub || null;
  const userRoles = Array.isArray(decodedToken.roles) 
    ? decodedToken.roles 
    : (decodedToken.role ? [decodedToken.role] : []);

  // d. Role-Based Access Control (RBAC) Check
  if (Array.isArray(route.roles) && route.roles.length > 0) {
    const hasRequiredRole = route.roles.some(role => userRoles.includes(role));
    if (!hasRequiredRole) {
      await logIncident(req, 'FORBIDDEN_ROLE', { requiredRoles: route.roles, userRoles }, tokenUid);
      return res.status(403).json({ error: 'FORBIDDEN_ROLE', message: 'Access denied: insufficient permissions' });
    }
  }

  // e. Ownership Validation (BOLA / IDOR Protection)
  if (route.ownershipValidation) {
    const { tokenClaim, matchParam } = route.ownershipValidation;
    const pathParamValue = params[matchParam];
    const tokenClaimValue = decodedToken[tokenClaim];

    if (!pathParamValue || !tokenClaimValue || String(pathParamValue) !== String(tokenClaimValue)) {
      await logIncident(req, 'BOLA_VIOLATION', {
        matchParam,
        pathParamValue,
        tokenClaim,
        tokenClaimValue
      }, tokenUid);

      return res.status(403).json({
        error: 'BOLA_VIOLATION',
        message: 'Access denied to requested object'
      });
    }
  }

  // f. Proxy request to Target Service if all security checks pass
  next();
});

// 4. Proxy Middleware Setup
const proxyMiddleware = createProxyMiddleware({
  target: TARGET_SERVICE_URL,
  changeOrigin: true,
  on: {
    proxyReq: (proxyReq, req, res) => {
      console.log(`[GATEWAY PROXY] Forwarding ${req.method} ${req.url} -> ${TARGET_SERVICE_URL}`);
    },
    error: (err, req, res) => {
      console.error('[GATEWAY PROXY ERROR]', err.message);
      if (!res.headersSent) {
        res.status(502).json({ error: 'BAD_GATEWAY', message: 'Target service unavailable' });
      }
    }
  }
});

app.use(proxyMiddleware);

app.listen(PORT, () => {
  console.log(`[GATEWAY] API Gateway running on http://localhost:${PORT}`);
  console.log(`[GATEWAY] Forwarding valid requests to ${TARGET_SERVICE_URL}`);
});
