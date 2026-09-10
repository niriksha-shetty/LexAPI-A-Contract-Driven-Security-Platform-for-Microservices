const path = require('path');
const fs = require('fs');

const GATEWAY_URL = process.env.GATEWAY_URL || 'http://localhost:4000';
const mockJwtsPath = path.join(__dirname, '../shared/mock-jwts.json');
const mockJwts = JSON.parse(fs.readFileSync(mockJwtsPath, 'utf8'));

const userToken = mockJwts.user.token;
const adminToken = mockJwts.admin.token;
const attackerToken = mockJwts.attacker.token;

async function runTests() {
  console.log('====================================================');
  console.log('      LexAPI Gateway Security Verification Suite    ');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  async function testCase(name, url, method = 'GET', token = null, expectedStatus = 200, expectedErrorCode = null) {
    console.log(`[TEST] ${name}`);
    console.log(`       --> ${method} ${url}`);
    
    const headers = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const res = await fetch(url, { method, headers });
      const status = res.status;
      let data = {};
      try {
        data = await res.json();
      } catch (e) {
        data = { text: await res.text() };
      }

      console.log(`       <-- Received Status: ${status}`);
      if (data.error) console.log(`       <-- Payload Error: ${data.error} (${data.message || ''})`);

      let success = status === expectedStatus;
      if (expectedErrorCode && data.error !== expectedErrorCode) {
        success = false;
      }

      if (success) {
        console.log('       [RESULT] PASSED ✅\n');
        passed++;
      } else {
        console.error(`       [RESULT] FAILED ❌ (Expected status ${expectedStatus}, expected error ${expectedErrorCode || 'N/A'})\n`);
        failed++;
      }
    } catch (err) {
      console.error(`       [RESULT] FAILED ❌ (Request failed: ${err.message})\n`);
      failed++;
    }
  }

  // Test 1: Public route test (Expected: 200)
  await testCase(
    '1. Public Route Access (Health Check)',
    `${GATEWAY_URL}/api/public/health`,
    'GET',
    null,
    200
  );

  // Test 2: Legitimate profile access (User 1001 accessing /api/users/usr_1001/profile) (Expected: 200)
  await testCase(
    '2. Legitimate Profile Access (usr_1001 -> /api/users/usr_1001/profile)',
    `${GATEWAY_URL}/api/users/usr_1001/profile`,
    'GET',
    userToken,
    200
  );

  // Test 3: BOLA attack simulation (User 2002 trying to access /api/users/usr_1001/profile) (Expected: 403 BOLA_VIOLATION)
  await testCase(
    '3. BOLA Attack Simulation (usr_2002 -> /api/users/usr_1001/profile)',
    `${GATEWAY_URL}/api/users/usr_1001/profile`,
    'GET',
    attackerToken,
    403,
    'BOLA_VIOLATION'
  );

  // Test 4: Unauthorized admin access (User 1001 trying to access /api/admin/system-logs) (Expected: 403 FORBIDDEN_ROLE)
  await testCase(
    '4. Unauthorized Admin Access (usr_1001 -> /api/admin/system-logs)',
    `${GATEWAY_URL}/api/admin/system-logs`,
    'GET',
    userToken,
    403,
    'FORBIDDEN_ROLE'
  );

  console.log('====================================================');
  console.log(`Summary: ${passed} Passed | ${failed} Failed`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
