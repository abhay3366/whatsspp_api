const express = require('express');
const router = express.Router();
const messageController = require('../controllers/messageController');

// Message sending routes
router.post('/individual', messageController.sendIndividualMessage);
router.post('/bulk', messageController.sendBulkMessages);

module.exports = router;