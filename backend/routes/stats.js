const express = require('express');
const router = express.Router();
const db = require('../config/db');

router.get('/', async (req, res) => {
  try {
    const [batches] = await db.query(
      'SELECT id, batch_code, drug_name, manufacturer_name, current_status, current_version, created_at FROM batches ORDER BY id DESC'
    );

    let recentLogs = [];
    const scanCounts = { VERIFIED: 0, TAMPERED: 0, RECALLED: 0, NOT_FOUND: 0 };

    try {
      const [logs] = await db.query('SELECT * FROM scan_logs ORDER BY id DESC LIMIT 15');
      recentLogs = Array.isArray(logs) ? logs : [];

      for (const row of recentLogs) {
        const st = row.result || row.verification_status || row.status;
        if (st && Object.prototype.hasOwnProperty.call(scanCounts, st)) {
          scanCounts[st] += 1;
        }
      }
    } catch (_) {
      recentLogs = [];
    }

    return res.json({
      batches: Array.isArray(batches) ? batches : [],
      scanCounts,
      recentLogs
    });
  } catch (err) {
    console.error('GET /api/stats error:', err);
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
