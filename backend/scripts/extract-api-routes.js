/**
 * Diagnostic script to extract all registered Express routes and exact handler counts.
 */
const path = require('path');
process.env.NODE_ENV = 'test';
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const app = require('../src/app');

function printRoutes(stack, prefix = '') {
  const routes = [];
  stack.forEach(layer => {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods).join(', ').toUpperCase();
      routes.push({ method: methods, path: prefix + layer.route.path });
    } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
      let routerPath = '';
      if (layer.regexp) {
        const regStr = layer.regexp.toString();
        const match = regStr.match(/\\^\/([^\/\\]+)?/);
        if (match && match[1]) routerPath = '/' + match[1];
      }
      routes.push(...printRoutes(layer.handle.stack, prefix + routerPath));
    }
  });
  return routes;
}

try {
  const allRoutes = printRoutes(app._router.stack);
  console.log(`[API Inventory] Total registered route handlers: ${allRoutes.length}`);
  allRoutes.forEach((r, idx) => {
    console.log(`[${idx + 1}] ${r.method} ${r.path}`);
  });
} catch (err) {
  console.error('Error extracting routes:', err);
}
