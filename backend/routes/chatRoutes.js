const express = require('express');
const router = express.Router();
const chatController = require('../controllers/chatController');

// Chat management routes
router.get('/', chatController.getAllChats);
router.get('/search', chatController.searchChats);
router.get('/:chatId', chatController.getChatById);
router.get('/:chatId/messages', chatController.getChatMessages);
router.post('/:chatId/read', chatController.markAsRead);
router.post('/:chatId/archive', chatController.archiveChat);
router.post('/:chatId/pin', chatController.pinChat);
router.delete('/:chatId/clear', chatController.clearChat);
router.delete('/:chatId', chatController.deleteChat);

module.exports = router;