const express = require('express');
const router = express.Router();
const db = require('../config/db');

// Login i shpejtë me llogaritë e databazës
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const [rows] = await db.query('SELECT id, name, role, email, password_hash FROM users WHERE email = ?', [email]);

    if (rows.length === 0 || rows[0].password_hash !== password) {
      return res.status(401).json({ error: 'Email ose fjalëkalim i gabuar' });
    }

    const user = rows[0];
    res.json({
      id: user.id,
      name: user.name,
      role: user.role,
      email: user.email
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;