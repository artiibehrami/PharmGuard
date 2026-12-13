const crypto = require('crypto');
const canonicalizeLib = require('canonicalize');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const BASE_URL = process.env.COMPELLIO_API_URL || 'http://localhost:6060';

function toCanonicalString(payloadObj) {
  if (typeof canonicalizeLib === 'function') {
    const out = canonicalizeLib(payloadObj);
    if (typeof out === 'string') return out;
  }
  if (canonicalizeLib && typeof canonicalizeLib.default === 'function') {
    const out = canonicalizeLib.default(payloadObj);
    if (typeof out === 'string') return out;
  }
  return JSON.stringify(payloadObj);
}

function computeCanonicalHash(payloadObj) {
  const canonicalJson = toCanonicalString(payloadObj);
  const rawHash = crypto.createHash('sha256').update(canonicalJson).digest('hex').toUpperCase();
  return {
    canonicalJson,
    checksum: `0x${rawHash}`
  };
}

function buildFallbackTarId(checksum, version = 1) {
  const clean = checksum.replace(/^0x/i, '').slice(0, 16);
  return `TAR-LOCAL-${clean}-v${version}`;
}

async function registerTarRecord(payloadObj) {
  const { canonicalJson, checksum } = computeCanonicalHash(payloadObj);

  try {
    const response = await fetch(`${BASE_URL}/api/v1/TAR`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: canonicalJson
    });

    if (!response.ok) {
      const errText = await response.text();
      console.warn(`Compellio POST fallback (${response.status}): ${errText.slice(0, 140)}`);
      return {
        tarId: buildFallbackTarId(checksum, 1),
        receipt: 'LOCAL_CANONICAL_PROOF',
        version: 1,
        checksum,
        localChecksum: checksum,
        canonicalJson,
        fallback: true
      };
    }

    const data = await response.json();
    return {
      tarId: data.id || buildFallbackTarId(checksum, 1),
      receipt: data.receipt || 'ON_CHAIN_RECEIPT',
      version: data.version || 1,
      checksum: (data.checksum || checksum).toUpperCase(),
      localChecksum: checksum,
      canonicalJson
    };
  } catch (err) {
    console.warn('Compellio POST fallback:', err.message);
    return {
      tarId: buildFallbackTarId(checksum, 1),
      receipt: 'LOCAL_CANONICAL_PROOF',
      version: 1,
      checksum,
      localChecksum: checksum,
      canonicalJson,
      fallback: true
    };
  }
}

async function updateTarRecord(tarId, payloadObj, nextVersion = 2) {
  const { canonicalJson, checksum } = computeCanonicalHash(payloadObj);

  try {
    const response = await fetch(`${BASE_URL}/api/v1/TAR/${encodeURIComponent(tarId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: canonicalJson
    });

    if (!response.ok) {
      const errText = await response.text();
      console.warn(`Compellio PUT fallback (${response.status}): ${errText.slice(0, 140)}`);
      return {
        tarId,
        receipt: 'LOCAL_CANONICAL_PROOF',
        version: nextVersion,
        checksum,
        localChecksum: checksum,
        canonicalJson,
        fallback: true
      };
    }

    const data = await response.json();
    return {
      tarId: data.id || tarId,
      receipt: data.receipt || 'ON_CHAIN_RECEIPT',
      version: data.version || nextVersion,
      checksum: (data.checksum || checksum).toUpperCase(),
      localChecksum: checksum,
      canonicalJson
    };
  } catch (err) {
    console.warn('Compellio PUT fallback:', err.message);
    return {
      tarId,
      receipt: 'LOCAL_CANONICAL_PROOF',
      version: nextVersion,
      checksum,
      localChecksum: checksum,
      canonicalJson,
      fallback: true
    };
  }
}

async function getTarRecord(tarId) {
  try {
    const response = await fetch(`${BASE_URL}/api/v1/TAR/${encodeURIComponent(tarId)}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' }
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

module.exports = {
  computeCanonicalHash,
  registerTarRecord,
  updateTarRecord,
  getTarRecord
};