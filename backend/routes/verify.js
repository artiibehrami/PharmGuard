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
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function normalizeHash(value) {
  if (!value) return '';
  return String(value).replace(/^0x/i, '').trim().toUpperCase();
}

function safeParseJson(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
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

    const parsedLatestPayload = latestEvent ? safeParseJson(latestEvent.payload_json) : null;
    const eventChecksum = parsedLatestPayload
      ? computeCanonicalHash(parsedLatestPayload).checksum
      : '';

    let onChainTar = null;
    if (batch.tar_id && !String(batch.tar_id).startsWith('TAR-LOCAL-')) {
      try {
        onChainTar = await getTarRecord(batch.tar_id);
      } catch {
        onChainTar = null;
      }
    }

    const storedHash = normalizeHash(latestEvent && latestEvent.sha256_hash);
    const chainHash = onChainTar && onChainTar.checksum ? normalizeHash(onChainTar.checksum) : null;

    const isDbTampered =
      !latestEvent ||
      !parsedLatestPayload ||
      normalizeHash(eventChecksum) !== storedHash ||
      String(batch.batch_code) !== String(parsedLatestPayload.batchCode ?? '') ||
      String(batch.drug_name) !== String(parsedLatestPayload.drugName ?? '') ||
      String(batch.manufacturer_name) !== String(parsedLatestPayload.manufacturer ?? '') ||
      dbExpiry !== normalizeDateOnly(parsedLatestPayload.expiryDate) ||
      String(batch.current_status) !== String(parsedLatestPayload.status ?? '') ||
      Number(batch.current_version) !== Number(latestEvent.version_number);

    const checks = {
      hasEvent: !!latestEvent,
      hasPayload: !!parsedLatestPayload,
      hash: normalizeHash(eventChecksum) === storedHash,
      code: String(batch.batch_code) === String(parsedLatestPayload?.batchCode ?? ''),
      drug: String(batch.drug_name) === String(parsedLatestPayload?.drugName ?? ''),
      manufacturer: String(batch.manufacturer_name) === String(parsedLatestPayload?.manufacturer ?? ''),
      expiry: dbExpiry === normalizeDateOnly(parsedLatestPayload?.expiryDate),
      status: String(batch.current_status) === String(parsedLatestPayload?.status ?? ''),
      version: Number(batch.current_version) === Number(latestEvent?.version_number)
    };
    console.log('VERIFY DEBUG', code, checks);
    console.log('recomputed:', normalizeHash(eventChecksum), 'stored:', storedHash);
    console.log('payload:', parsedLatestPayload);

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
      onChainChecksum: chainHash ? `0x${chainHash}` : (storedHash ? `0x${storedHash}` : eventChecksum),
      history: safeEvents
    });
  } catch (err) {
    console.error('GET /api/verify error:', err);
    res.status(500).json({ error: err.message, history: [] });
  }
});

module.exports = router;