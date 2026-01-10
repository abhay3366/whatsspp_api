const express = require('express');
const router = express.Router();
const statusController = require('../controllers/statusController');

// Status and utility routes
router.get('/status', statusController.getServerStatus);
router.get('/queue', statusController.getQueueStatus);
router.get('/qr', statusController.getQR);
router.post('/restart', statusController.restartWhatsApp);

module.exports = router;