import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  ShieldAlert, 
  Activity, 
  Lock, 
  RefreshCw, 
  Trash2, 
  Terminal, 
  Radio, 
  CheckCircle2, 
  AlertTriangle,
  Server,
  Layers,
  FileCode,
  Zap,
  Users
} from 'lucide-react';

export default function App() {
  const [contract, setContract] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [gatewayStatus, setGatewayStatus] = useState('checking');
  const [activeTab, setActiveTab] = useState('stream'); // 'stream' | 'contract'
  const [actionMessage, setActionMessage] = useState('');

  // Fetch Gateway Contract
  const fetchContract = async () => {
    try {
      const res = await fetch('/admin/contract');
      if (res.ok) {
        const data = await res.json();
        setContract(data);
        setGatewayStatus('online');
      } else {
        setGatewayStatus('offline');
      }
    } catch (err) {
      setGatewayStatus('offline');
    }
  };

  // Fetch Existing Incidents
  const fetchIncidents = async () => {
    try {
      const res = await fetch('/admin/incidents');
      if (res.ok) {
        const data = await res.json();
        setIncidents(data.incidents || []);
      }
    } catch (err) {
      console.error('Failed to fetch incidents:', err);
    }
  };

  useEffect(() => {
    fetchContract();
    fetchIncidents();

    // Setup SSE Stream (relative path works via Vite proxy in dev and same-origin in production)
    let eventSource = null;
    try {
      eventSource = new EventSource('/admin/incidents/stream');
      
      eventSource.onmessage = (event) => {
        try {
          const newIncident = JSON.parse(event.data);
          setIncidents(prev => [newIncident, ...prev]);
        } catch (e) {
          // heartbeat
        }
      };

      eventSource.onerror = () => {
        eventSource.close();
      };
    } catch (err) {
      console.warn('SSE stream unavailable, falling back to polling');
    }

    // Fallback 3-second auto-polling
    const interval = setInterval(() => {
      fetchIncidents();
      fetchContract();
    }, 3000);

    return () => {
      if (eventSource) eventSource.close();
      clearInterval(interval);
    };
  }, []);

  const showNotification = (msg) => {
    setActionMessage(msg);
    setTimeout(() => setActionMessage(''), 3000);
  };

  // Mock JWTs matching shared/mock-jwts.json for interactive browser demos
  const MOCK_USER_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJ1c3JfMTAwMSIsImVtYWlsIjoiYWxpY2VAZXhhbXBsZS5jb20iLCJyb2xlcyI6WyJ1c2VyIl0sImlhdCI6MTcyNTk4NDAwMCwiZXhwIjoxNzU3NTIwMDAwfQ.mockSignatureUser1001';
  const MOCK_ATTACKER_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJ1c3JfMjAwMiIsImVtYWlsIjoiYm9iQGV4YW1wbGUuY29tIiwicm9sZXMiOlsidXNlciJdLCJpYXQiOjE3MjU5ODQwMDAsImV4cCI6MTc1NzUyMDAwMH0.mockSignatureUser2002';
  const MOCK_ADMIN_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJhZG1fOTk5OSIsImVtYWlsIjoiYWRtaW5AbGV4YXBpLmludGVybmFsIiwicm9sZXMiOlsiYWRtaW4iXSwiaWF0IjoxNzI1OTg0MDAwLCJleHAiOjE3NTc1MjAwMDB9.mockSignatureAdmin9999';

  // Test Authorized Request (200 OK)
  const triggerAuthorizedRequest = async () => {
    try {
      const res = await fetch('/api/users/usr_1001/profile', {
        headers: { 'Authorization': `Bearer ${MOCK_USER_TOKEN}` }
      });
      const data = await res.json();
      showNotification(`Authorized Request: ${res.status} OK (${data.name || data.userId || 'Profile Loaded'})`);
    } catch (err) {
      showNotification('Failed to execute authorized request');
    }
  };

  // Simulate BOLA Attack
  const triggerBolaAttack = async () => {
    try {
      const res = await fetch('/api/users/usr_1001/profile', {
        headers: { 'Authorization': `Bearer ${MOCK_ATTACKER_TOKEN}` }
      });
      const data = await res.json();
      showNotification(`BOLA Attack Triggered! Gateway Response: ${res.status} (${data.error || 'Blocked'})`);
      fetchIncidents();
    } catch (err) {
      showNotification('Failed to execute test request');
    }
  };

  // Simulate Admin Privilege Escalation Attack
  const triggerAdminAttack = async () => {
    try {
      const res = await fetch('/api/admin/system-logs', {
        headers: { 'Authorization': `Bearer ${MOCK_USER_TOKEN}` }
      });
      const data = await res.json();
      showNotification(`Admin Access Attack Triggered! Gateway Response: ${res.status} (${data.error || 'Blocked'})`);
      fetchIncidents();
    } catch (err) {
      showNotification('Failed to execute test request');
    }
  };

  // Simulate Rate Limit Burst (429 Too Many Requests)
  const triggerRateLimitBurst = async () => {
    try {
      let blockedAt = null;
      let blockedError = null;
      for (let i = 1; i <= 12; i++) {
        const res = await fetch('/api/admin/system-logs', {
          headers: { 'Authorization': `Bearer ${MOCK_ADMIN_TOKEN}` }
        });
        if (res.status === 429) {
          const data = await res.json();
          blockedAt = i;
          blockedError = data.error || 'TOO_MANY_REQUESTS';
          break;
        }
      }
      if (blockedAt) {
        showNotification(`Rate Limit Burst Blocked on request #${blockedAt}: 429 (${blockedError})`);
      } else {
        showNotification('Sent 12 burst requests; rate limit not triggered yet.');
      }
      fetchIncidents();
    } catch (err) {
      showNotification('Failed to execute rate limit burst');
    }
  };

  // Clear Incidents Log
  const clearIncidents = async () => {
    try {
      await fetch('/admin/incidents', { method: 'DELETE' });
      setIncidents([]);
      showNotification('Incident logs cleared');
    } catch (err) {
      showNotification('Failed to clear incident log');
    }
  };

  const getViolationBadge = (type) => {
    switch (type) {
      case 'BOLA_VIOLATION':
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-red-500/20 text-red-400 border border-red-500/30 flex items-center gap-1"><ShieldAlert className="w-3.5 h-3.5" /> BOLA_VIOLATION</span>;
      case 'FORBIDDEN_ROLE':
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center gap-1"><Lock className="w-3.5 h-3.5" /> FORBIDDEN_ROLE</span>;
      case 'RATE_LIMIT_EXCEEDED':
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-orange-500/20 text-orange-400 border border-orange-500/30 flex items-center gap-1"><Activity className="w-3.5 h-3.5" /> RATE_LIMIT_EXCEEDED</span>;
      default:
        return <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> {type}</span>;
    }
  };

  return (
    <div className="min-h-screen bg-[#090D16] text-gray-100 p-4 md:p-8 space-y-6">
      
      {/* Top Header & Navigation */}
      <header className="glass-card rounded-2xl p-5 border border-white/10 flex flex-col md:flex-row items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-cyan-500/10 border border-cyan-500/30 rounded-xl text-cyan-400">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-white">LexAPI</h1>
              <span className="bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs px-2 py-0.5 rounded-full font-mono">
                v1.0.0
              </span>
            </div>
            <p className="text-xs text-gray-400">Contract-Driven Security Platform for Microservices</p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-3">
          <button 
            onClick={triggerAuthorizedRequest}
            className="px-3.5 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Test Authorized Request
          </button>

          <button 
            onClick={triggerBolaAttack}
            className="px-3.5 py-2 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
          >
            <Zap className="w-4 h-4 text-red-400" /> Sim BOLA Attack
          </button>
          
          <button 
            onClick={triggerAdminAttack}
            className="px-3.5 py-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
          >
            <Lock className="w-4 h-4 text-amber-400" /> Sim Admin Attack
          </button>

          <button 
            onClick={triggerRateLimitBurst}
            className="px-3.5 py-2 bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30 text-orange-300 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
          >
            <Activity className="w-4 h-4 text-orange-400" /> Sim Rate Limit Burst
          </button>

          <button 
            onClick={fetchContract}
            className="px-3.5 py-2 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
          >
            <RefreshCw className="w-4 h-4" /> Reload Contract
          </button>

          <button 
            onClick={clearIncidents}
            className="px-3.5 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 rounded-xl text-xs font-medium transition flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" /> Clear Logs
          </button>
        </div>
      </header>

      {/* Action Notification Toast */}
      {actionMessage && (
        <div className="bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 px-4 py-2.5 rounded-xl text-sm font-mono flex items-center justify-between shadow-lg animate-fade-in">
          <span>{actionMessage}</span>
          <CheckCircle2 className="w-4 h-4 text-cyan-400" />
        </div>
      )}

      {/* Top Metric Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1 */}
        <div className="glass-card glass-card-hover rounded-2xl p-5 border border-white/10">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-medium uppercase tracking-wider">Incidents Blocked</span>
            <ShieldAlert className="w-5 h-5 text-red-400" />
          </div>
          <div className="text-3xl font-extrabold text-white font-mono">{incidents.length}</div>
          <p className="text-xs text-gray-400 mt-1 flex items-center gap-1">
            <Radio className="w-3 h-3 text-red-400 live-indicator" /> Live Policy Gate Active
          </p>
        </div>

        {/* Metric 2 */}
        <div className="glass-card glass-card-hover rounded-2xl p-5 border border-white/10">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-medium uppercase tracking-wider">Monitored Routes</span>
            <Layers className="w-5 h-5 text-cyan-400" />
          </div>
          <div className="text-3xl font-extrabold text-white font-mono">
            {contract?.routes?.length || 0}
          </div>
          <p className="text-xs text-gray-400 mt-1">OpenAPI Contract Enforced</p>
        </div>

        {/* Metric 3 */}
        <div className="glass-card glass-card-hover rounded-2xl p-5 border border-white/10">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-medium uppercase tracking-wider">Active Contract</span>
            <FileCode className="w-5 h-5 text-purple-400" />
          </div>
          <div className="text-3xl font-extrabold text-white font-mono">
            v{contract?.version || '1.0.0'}
          </div>
          <p className="text-xs text-gray-400 mt-1 truncate">
            {contract?.generatedAt ? new Date(contract.generatedAt).toLocaleTimeString() : 'Loaded'}
          </p>
        </div>

        {/* Metric 4 */}
        <div className="glass-card glass-card-hover rounded-2xl p-5 border border-white/10">
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-medium uppercase tracking-wider">Gateway Status</span>
            <Server className={`w-5 h-5 ${gatewayStatus === 'online' ? 'text-green-400' : 'text-red-400'}`} />
          </div>
          <div className="flex items-center gap-2">
            <span className={`w-3 h-3 rounded-full ${gatewayStatus === 'online' ? 'bg-green-500 live-indicator' : 'bg-red-500'}`}></span>
            <span className="text-2xl font-bold text-white capitalize">{gatewayStatus}</span>
          </div>
          <p className="text-xs text-gray-400 mt-1">Reverse Proxy &rarr; Target Service</p>
        </div>
      </div>

      {/* Main Tabbed Content Area */}
      <div className="glass-card rounded-2xl border border-white/10 overflow-hidden shadow-2xl">
        
        {/* Navigation Tabs */}
        <div className="flex items-center border-b border-gray-800 bg-gray-900/50 px-6 pt-4 gap-6">
          <button
            onClick={() => setActiveTab('stream')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition ${
              activeTab === 'stream'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <Activity className="w-4 h-4" /> Real-Time Incident Feed ({incidents.length})
          </button>
          
          <button
            onClick={() => setActiveTab('contract')}
            className={`pb-3 text-sm font-semibold flex items-center gap-2 border-b-2 transition ${
              activeTab === 'contract'
                ? 'border-cyan-400 text-cyan-400'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            <FileCode className="w-4 h-4" /> Security Contract Inspector
          </button>
        </div>

        {/* Tab 1: Real-Time Incident Feed */}
        {activeTab === 'stream' && (
          <div className="p-6">
            {incidents.length === 0 ? (
              <div className="text-center py-16 text-gray-500 space-y-3">
                <ShieldCheck className="w-12 h-12 text-cyan-500/40 mx-auto" />
                <p className="text-base font-medium">No security violations recorded yet</p>
                <p className="text-xs text-gray-600">Trigger test attacks using the controls above to observe live policy enforcement.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-800 text-gray-400 uppercase text-xs tracking-wider">
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Violation Type</th>
                      <th className="py-3 px-4">Target Path</th>
                      <th className="py-3 px-4">Attacker UID</th>
                      <th className="py-3 px-4">Client IP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/60 font-mono text-xs">
                    {incidents.map((inc, index) => (
                      <tr key={inc.id || index} className="hover:bg-gray-800/30 transition">
                        <td className="py-3.5 px-4 text-gray-400 whitespace-nowrap">
                          {new Date(inc.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {getViolationBadge(inc.violationType)}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-gray-200">
                          <span className="bg-gray-800 text-cyan-300 px-2 py-0.5 rounded text-[11px] mr-1.5">
                            {inc.method}
                          </span>
                          {inc.path}
                        </td>
                        <td className="py-3.5 px-4 text-amber-300 font-medium">
                          {inc.tokenUid || 'Unauthenticated'}
                        </td>
                        <td className="py-3.5 px-4 text-gray-400">
                          {inc.clientIp}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Security Contract Inspector */}
        {activeTab === 'contract' && (
          <div className="p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-white">Active Policy Contract Rules</h3>
                <p className="text-xs text-gray-400">Enforced synchronously by API Gateway on all incoming microservice traffic.</p>
              </div>
              <span className="text-xs font-mono text-cyan-400 bg-cyan-500/10 px-3 py-1 rounded-full border border-cyan-500/20">
                {contract?.routes?.length || 0} Endpoints Covered
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {contract?.routes?.map((r, i) => (
                <div key={i} className="bg-gray-900/60 border border-gray-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="bg-cyan-500/20 text-cyan-300 font-mono font-bold text-xs px-2 py-0.5 rounded">
                      {r.method}
                    </span>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded ${r.authRequired ? 'bg-amber-500/20 text-amber-300' : 'bg-green-500/20 text-green-300'}`}>
                      {r.authRequired ? 'AUTH REQUIRED' : 'PUBLIC'}
                    </span>
                  </div>

                  <div className="font-mono text-sm font-bold text-white break-all">
                    {r.path}
                  </div>

                  <div className="space-y-1.5 text-xs text-gray-300 pt-2 border-t border-gray-800 font-mono">
                    <div className="flex justify-between">
                      <span className="text-gray-400">Roles:</span>
                      <span className="text-cyan-400">{r.roles?.length ? r.roles.join(', ') : 'None'}</span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-gray-400">Ownership Check:</span>
                      <span className="text-amber-400">
                        {r.ownershipValidation ? `${r.ownershipValidation.tokenClaim} == ${r.ownershipValidation.matchParam}` : 'None'}
                      </span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-gray-400">Rate Limit:</span>
                      <span className="text-purple-400">
                        {r.rateLimit ? `${r.rateLimit.maxRequests} req / ${r.rateLimit.windowMs / 1000}s` : 'Default'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Raw JSON Accordion */}
            <div className="mt-4 pt-4 border-t border-gray-800">
              <h4 className="text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">Raw JSON Payload</h4>
              <pre className="bg-gray-950 p-4 rounded-xl text-xs font-mono text-cyan-300 overflow-x-auto border border-gray-800 max-h-64">
                {JSON.stringify(contract, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>

    </div>
  );
}
