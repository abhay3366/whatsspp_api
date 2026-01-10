const express = require('express');
const router = express.Router();
const groupController = require('../controllers/groupController');

// Group management routes
router.get('/', groupController.getAllGroups);
router.get('/:groupId', groupController.getGroupById);
router.post('/create', groupController.createGroup);
router.post('/:groupId/add', groupController.addParticipants);
router.post('/:groupId/remove', groupController.removeParticipants);
router.post('/:groupId/promote', groupController.promoteParticipants);
router.post('/:groupId/demote', groupController.demoteParticipants);
router.post('/:groupId/subject', groupController.changeGroupSubject);
router.post('/:groupId/description', groupController.changeGroupDescription);
router.post('/:groupId/leave', groupController.leaveGroup);
router.post('/:groupId/send', groupController.sendMessageToGroup);

module.exports = router;