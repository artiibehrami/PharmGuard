const express = require('express');
const router = express.Router();
const QRCode = require('qrcode');
const db = require('../config/db');
const { registerTarRecord, updateTarRecord } = require('../services/compellio');

// 1. Listo të gjitha seritë e barnave
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM batches ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. Prodhuesi regjistron një seri të re -> TAR Version 1 + QR Code
router.post('/', async (req, res) => {
  try {
    const { batch_code, drug_name, manufacturer_name, expiry_date, actor_name } = req.body;

    if (!batch_code || !drug_name || !manufacturer_name || !expiry_date) {
      return res.status(400).json({ error: 'Plotëso të gjitha fushat e detyrueshme!' });
    }

    const tarPayload = {
      type: 'PharmaceuticalBatch',
      batchCode: batch_code,
      drugName: drug_name,
      manufacturer: manufacturer_name,
      expiryDate: expiry_date,
      status: 'PRODUCED',
      holderRole: 'manufacturer',
      holderName: actor_name || manufacturer_name,
      timestamp: new Date().toISOString()
    };

    // Regjistro në Compellio (kujdes: një kërkesë në kohë)
    const tarResult = await registerTarRecord(tarPayload);

    // Gjenero QR Code që çon te faqja verify.html?code=...
    const verifyUrl = `http://localhost:${process.env.PORT || 3000}/verify.html?code=${encodeURIComponent(batch_code)}`;
    const qrDataUrl = await QRCode.toDataURL(verifyUrl);

    // Ruaj në MySQL
    const [insertBatch] = await db.query(
      `INSERT INTO batches (batch_code, drug_name, manufacturer_name, expiry_date, tar_id, current_version, current_status, qr_data)
       VALUES (?, ?, ?, ?, ?, ?, 'PRODUCED', ?)`,
      [batch_code, drug_name, manufacturer_name, expiry_date, tarResult.tarId, tarResult.version, qrDataUrl]
    );

    await db.query(
      `INSERT INTO batch_events (batch_id, version_number, actor_role, actor_name, action_type, payload_json, sha256_hash, tar_id)
       VALUES (?, ?, 'manufacturer', ?, 'PRODUCE', ?, ?, ?)`,
      [insertBatch.insertId, tarResult.version, actor_name || manufacturer_name, JSON.stringify(tarPayload), tarResult.checksum, tarResult.tarId]
    );

    res.status(201).json({
      message: 'Seria u regjistrua në Blockchain!',
      batch_code,
      tar_id: tarResult.tarId,
      version: tarResult.version,
      checksum: tarResult.checksum,
      qr_data: qrDataUrl
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// 3. Kalimi i pronësisë ose Tërheqja (Recall) -> Krijon Version të ri në Compellio
router.post('/:code/transition', async (req, res) => {
  try {
    const { code } = req.params;
    const { new_status, actor_role, actor_name, action_type } = req.body;

    const [batches] = await db.query('SELECT * FROM batches WHERE batch_code = ?', [code]);
    if (batches.length === 0) return res.status(404).json({ error: 'Seria nuk u gjet' });

    const batch = batches[0];
    const expiryFormatted = new Date(batch.expiry_date).toISOString().split('T')[0];

    const tarPayload = {
      type: 'PharmaceuticalBatch',
      batchCode: batch.batch_code,
      drugName: batch.drug_name,
      manufacturer: batch.manufacturer_name,
      expiryDate: expiryFormatted,
      status: new_status,
      holderRole: actor_role,
      holderName: actor_name,
      previousVersion: batch.current_version,
      timestamp: new Date().toISOString()
    };

    const tarResult = await updateTarRecord(batch.tar_id, tarPayload);
    const nextVersion = tarResult.version || (batch.current_version + 1);

    await db.query(
      'UPDATE batches SET current_version = ?, current_status = ? WHERE id = ?',
      [nextVersion, new_status, batch.id]
    );

    await db.query(
      `INSERT INTO batch_events (batch_id, version_number, actor_role, actor_name, action_type, payload_json, sha256_hash, tar_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [batch.id, nextVersion, actor_role, actor_name, action_type || new_status, JSON.stringify(tarPayload), tarResult.checksum, batch.tar_id]
    );

    res.json({
      message: `Statusi u përditësua në ${new_status} (Versioni ${nextVersion})`,
      version: nextVersion,
      checksum: tarResult.checksum
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;