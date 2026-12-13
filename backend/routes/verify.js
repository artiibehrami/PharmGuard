
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { getTarRecord, computeCanonicalHash } = require('../services/compellio');

function normalizeDateOnly(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString().slice(0, 10);
}

router.get('/:code', async (req, res) => {
  try {
    const { code } = req.params;
    const [batches] = await db.query('SELECT * FROM batches WHERE batch_code = ?', [code]);

    if (batches.length === 0) {
      await db.query('INSERT INTO scan_logs (batch_code, result_status) VALUES (?, "NOT_FOUND")', [code]);
      return res.status(404).json({
        status: 'NOT_FOUND',
        message: 'Ky kod serie nuk ekziston në sistem! Kujdes: mund të jetë falsifikatë.',
        history: []
      });
    }

    const batch = batches[0];
    const [events] = await db.query(
      'SELECT version_number, actor_role, actor_name, action_type, payload_json, sha256_hash, created_at FROM batch_events WHERE batch_id = ? ORDER BY version_number ASC',
      [batch.id]
    );

    const safeEvents = Array.isArray(events) ? events : [];
    const latestEvent = safeEvents.length > 0 ? safeEvents[safeEvents.length - 1] : null;
    const dbExpiry = normalizeDateOnly(batch.expiry_date);

    const liveStatePayload = {
      batchCode: batch.batch_code,
      drugName: batch.drug_name,
      manufacturerName: batch.manufacturer_name,
      expiryDate: dbExpiry,
      status: batch.current_status,
      version: Number(batch.current_version)
    };

    const { checksum: liveDbChecksum } = computeCanonicalHash(liveStatePayload);

    let onChainTar = null;
    if (batch.tar_id && !String(batch.tar_id).startsWith('TAR-LOCAL-')) {
      try {
        onChainTar = await getTarRecord(batch.tar_id);
      } catch {
        onChainTar = null;
      }
    }

    const storedHash = latestEvent && latestEvent.sha256_hash ? String(latestEvent.sha256_hash).toUpperCase() : '';
    const chainHash = onChainTar && onChainTar.checksum ? String(onChainTar.checksum).toUpperCase() : null;

    const isDbTampered =
      !latestEvent ||
      Number(batch.current_version) !== Number(latestEvent.version_number) ||
      liveDbChecksum !== storedHash ||
      (chainHash && chainHash !== liveDbChecksum);

    let verificationStatus = 'VERIFIED';
    let message = 'Dokumenti dhe zinxhiri i furnizimit përputhen 100% me regjistrin në Blockchain.';

    if (isDbTampered) {
      verificationStatus = 'TAMPERED';
      message = 'ALARM SIGURIE: Të dhënat në databazë janë manipuluar dhe nuk përputhen me dëshminë kriptografike në Blockchain!';
    } else if (batch.current_status === 'RECALLED') {
      verificationStatus = 'RECALLED';
      message = 'KUJDES: Kjo seri e barnave është TËRHEQUR NGA TREGU (RECALLED) nga autoritetet/prodhuesi. Mos e përdorni!';
    } else if (dbExpiry && new Date(`${dbExpiry}T23:59:59Z`) < new Date()) {
      verificationStatus = 'RECALLED';
      message = 'KUJDES: Data e skadencës së kësaj serie ka kaluar!';
    }

    await db.query('INSERT INTO scan_logs (batch_code, result_status) VALUES (?, ?)', [code, verificationStatus]);

    res.json({
      verificationStatus,
      message,
      batch: {
        batch_code: batch.batch_code,
        drug_name: batch.drug_name,
        manufacturer_name: batch.manufacturer_name,
        expiry_date: dbExpiry,
        tar_id: batch.tar_id,
        current_version: batch.current_version,
        current_status: batch.current_status,
        qr_data: batch.qr_data
      },
      onChainChecksum: chainHash || storedHash,
      history: safeEvents
    });
  } catch (err) {
    console.error('GET /api/verify error:', err);
    res.status(500).json({ error: err.message, history: [] });
  }
});

module.exports = router;
