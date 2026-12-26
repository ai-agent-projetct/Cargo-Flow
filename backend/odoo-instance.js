// A clone-engine process for one extra upstream instance (default: the DP
// World Event Logistics CargoFlo, ODOO_INSTANCE=dpw). It serves the same
// /api/odoo protocol from its own files and dw_* tables; the main backend
// proxies /api/odoo-dpw to it, so the Agency clone and CargoFlo are untouched.
//   ODOO_INSTANCE=dpw ODOO_INSTANCE_PORT=5101 node odoo-instance.js
require('dotenv').config();

process.env.ODOO_INSTANCE = process.env.ODOO_INSTANCE || 'dpw';
const PORT = Number(process.env.ODOO_INSTANCE_PORT || 5101);

const express = require('express');
const { sequelize } = require('./src/config/database');

const app = express();
app.set('trust proxy', 'loopback'); // the main backend passes the caller's address
app.use(express.json({ limit: '20mb' }));
app.get('/health', (req, res) => res.json({ status: 'UP', instance: process.env.ODOO_INSTANCE }));
app.use('/api/odoo', require('./src/routes/odoo'));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err.stack || err.message);
  res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Internal error in the clone service' });
});

(async () => {
  await sequelize.authenticate();
  const { ensureOdooTables, seedOdooMasters } = require('./src/odoo/seed');
  await ensureOdooTables(sequelize);
  await seedOdooMasters();
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Clone instance '${process.env.ODOO_INSTANCE}' on 127.0.0.1:${PORT}`);
    if (process.env.ODOO_INSTANCE !== 'dpw') return;
    // Alerts, scheduled reports, messages to other systems.
    const { tick } = require('./src/odoo/plus-core');
    setTimeout(tick, 60 * 1000).unref();
    setInterval(tick, 5 * 60 * 1000).unref();
  });
})().catch((e) => {
  console.error('Clone instance failed to start:', e.stack || e.message);
  process.exit(1);
});
