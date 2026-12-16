const assert = require('assert');
const { verifyGoogleIdentity } = require('../services/googleIdentity');

async function testGoogleIdentity() {
  console.log('[Google Identity Test] Running verification test...');
  // Test invalid token
  const result = await verifyGoogleIdentity({ accessToken: 'invalid_token_123' });
  assert.strictEqual(result, null, 'Invalid token must return null');
  console.log('[Google Identity Test] PASSED successfully.');
}

if (require.main === module) {
  testGoogleIdentity().catch(err => {
    console.error('[Google Identity Test FAIL]', err);
    process.exit(1);
  });
}

module.exports = { testGoogleIdentity };
