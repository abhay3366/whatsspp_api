const log = require('../utils/logger');
const whatsappService = require('../services/whatsappService');
const messageQueue = require('../services/messageQueue');

class GroupController {
    // Get all groups
    async getAllGroups(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const chats = await client.getChats();
            const groups = chats.filter(c => c.isGroup).map(c => ({
                id: c.id._serialized,
                name: c.name,
                participants: c.participants?.length || 0,
                isGroup: c.isGroup,
                isReadOnly: c.isReadOnly,
                timestamp: c.timestamp
            }));

            res.json({
                success: true,
                totalGroups: groups.length,
                groups: groups
            });

        } catch (error) {
            log.error(`Error getting groups: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error getting groups: ${error.message}`
            });
        }
    }

    // Get group info by ID
    async getGroupById(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const chat = await client.getChatById(groupId);

            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Refresh group info to get latest participants
            await chat.fetchParticipants();

            const groupInfo = {
                id: chat.id._serialized,
                name: chat.name,
                description: chat.description,
                creation: chat.creation,
                participantsCount: chat.participants?.length || 0,
                participants: chat.participants?.map(p => ({
                    id: p.id._serialized,
                    number: p.id.user,
                    name: p.name || p.pushname || p.shortName || 'Unknown',
                    isAdmin: p.isAdmin || false,
                    isSuperAdmin: p.isSuperAdmin || false
                })) || [],
                groupAdmins: chat.groupMetadata?.participants?.filter(p => p.isAdmin).map(p => p.id._serialized) || [],
                isAnnounce: chat.isAnnounceGrpRestrict || false,
                isReadOnly: chat.isReadOnly || false
            };

            res.json({
                success: true,
                group: groupInfo
            });

        } catch (error) {
            log.error(`Error getting group info: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error getting group info: ${error.message}`
            });
        }
    }

    // Create group
    async createGroup(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { name, participants } = req.body;

            if (!name || !participants || !Array.isArray(participants) || participants.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Group name and participants array are required'
                });
            }

            // Format participants
            const formattedParticipants = participants.map(num => {
                const cleanNum = num.replace(/\D/g, '');
                return `${cleanNum}@c.us`;
            });

            // Create group
            const group = await client.createGroup(name, formattedParticipants);

            res.json({
                success: true,
                message: 'Group created successfully',
                groupId: group.gid._serialized,
                groupName: group.name,
                participants: formattedParticipants.length
            });

        } catch (error) {
            log.error(`Error creating group: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error creating group: ${error.message}`
            });
        }
    }

    // Add participants to group
    async addParticipants(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const { participants } = req.body;

            if (!participants || !Array.isArray(participants) || participants.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Participants array is required'
                });
            }

            // Format participants
            const formattedParticipants = participants.map(num => {
                const cleanNum = num.replace(/\D/g, '');
                return `${cleanNum}@c.us`;
            });

            // Get chat
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Add participants
            await chat.addParticipants(formattedParticipants);

            res.json({
                success: true,
                message: `Added ${formattedParticipants.length} participant(s) to group`,
                participantsAdded: formattedParticipants.length
            });

        } catch (error) {
            log.error(`Error adding participants: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error adding participants: ${error.message}`
            });
        }
    }

    // Remove participants from group
    async removeParticipants(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const { participants } = req.body;

            if (!participants || !Array.isArray(participants) || participants.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Participants array is required'
                });
            }

            // Format participants
            const formattedParticipants = participants.map(num => {
                const cleanNum = num.replace(/\D/g, '');
                return `${cleanNum}@c.us`;
            });

            // Get chat
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Remove participants
            await chat.removeParticipants(formattedParticipants);

            res.json({
                success: true,
                message: `Removed ${formattedParticipants.length} participant(s) from group`,
                participantsRemoved: formattedParticipants.length
            });

        } catch (error) {
            log.error(`Error removing participants: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error removing participants: ${error.message}`
            });
        }
    }

    // Promote to admin
    async promoteParticipants(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const { participants } = req.body;

            if (!participants || !Array.isArray(participants) || participants.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Participants array is required'
                });
            }

            // Format participants
            const formattedParticipants = participants.map(num => {
                const cleanNum = num.replace(/\D/g, '');
                return `${cleanNum}@c.us`;
            });

            // Get chat
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Promote participants
            await chat.promoteParticipants(formattedParticipants);

            res.json({
                success: true,
                message: `Promoted ${formattedParticipants.length} participant(s) to admin`,
                participantsPromoted: formattedParticipants.length
            });

        } catch (error) {
            log.error(`Error promoting participants: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error promoting participants: ${error.message}`
            });
        }
    }

    // Demote from admin
    async demoteParticipants(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const { participants } = req.body;

            if (!participants || !Array.isArray(participants) || participants.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Participants array is required'
                });
            }

            // Format participants
            const formattedParticipants = participants.map(num => {
                const cleanNum = num.replace(/\D/g, '');
                return `${cleanNum}@c.us`;
            });

            // Get chat
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Demote participants
            await chat.demoteParticipants(formattedParticipants);

            res.json({
                success: true,
                message: `Demoted ${formattedParticipants.length} participant(s) from admin`,
                participantsDemoted: formattedParticipants.length
            });

        } catch (error) {
            log.error(`Error demoting participants: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error demoting participants: ${error.message}`
            });
        }
    }

    // Change group subject (name)
    async changeGroupSubject(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const { subject } = req.body;

            if (!subject || subject.trim() === '') {
                return res.status(400).json({
                    success: false,
                    message: 'Group subject (name) is required'
                });
            }

            // Get chat
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Change group subject
            await chat.setSubject(subject);

            res.json({
                success: true,
                message: 'Group subject updated successfully',
                newSubject: subject
            });

        } catch (error) {
            log.error(`Error changing group subject: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error changing group subject: ${error.message}`
            });
        }
    }

    // Change group description
    async changeGroupDescription(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const { description } = req.body;

            if (!description || description.trim() === '') {
                return res.status(400).json({
                    success: false,
                    message: 'Group description is required'
                });
            }

            // Get chat
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Change group description
            await chat.setDescription(description);

            res.json({
                success: true,
                message: 'Group description updated successfully',
                newDescription: description
            });

        } catch (error) {
            log.error(`Error changing group description: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error changing group description: ${error.message}`
            });
        }
    }

    // Leave group
    async leaveGroup(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;

            // Get chat
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Leave group
            await chat.leave();

            res.json({
                success: true,
                message: 'Successfully left the group'
            });

        } catch (error) {
            log.error(`Error leaving group: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error leaving group: ${error.message}`
            });
        }
    }

    // Send message to group
    async sendMessageToGroup(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { groupId } = req.params;
            const { message } = req.body;

            if (!message || message.trim() === '') {
                return res.status(400).json({
                    success: false,
                    message: 'Message is required'
                });
            }

            // Get chat to verify it's a group
            const chat = await client.getChatById(groupId);
            
            if (!chat.isGroup) {
                return res.status(400).json({
                    success: false,
                    message: 'Chat is not a group'
                });
            }

            // Send message using queue
            const result = await messageQueue.add(groupId, message);

            res.json({
                success: true,
                message: 'Message added to queue for group',
                jobId: result.jobId,
                queuePosition: result.position,
                estimatedWait: `${result.position * 2} seconds`
            });

        } catch (error) {
            log.error(`Error sending message to group: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error sending message to group: ${error.message}`
            });
        }
    }
}

module.exports = new GroupController();