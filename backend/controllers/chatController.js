const log = require('../utils/logger');
const whatsappService = require('../services/whatsappService');

class ChatController {
    // Get all chats
    async getAllChats(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const chats = await client.getChats();
            const formattedChats = chats.map(chat => ({
                id: chat.id._serialized,
                name: chat.name,
                isGroup: chat.isGroup,
                isReadOnly: chat.isReadOnly,
                unreadCount: chat.unreadCount,
                timestamp: chat.timestamp,
                lastMessage: chat.lastMessage?.body || 'No messages',
                participants: chat.isGroup ? (chat.participants?.length || 0) : 1,
                archived: chat.archived,
                pinned: chat.pinned
            }));

            // Sort chats: pinned first, then by timestamp
            formattedChats.sort((a, b) => {
                if (a.pinned && !b.pinned) return -1;
                if (!a.pinned && b.pinned) return 1;
                return b.timestamp - a.timestamp;
            });

            res.json({
                success: true,
                totalChats: formattedChats.length,
                totalGroups: formattedChats.filter(c => c.isGroup).length,
                totalContacts: formattedChats.filter(c => !c.isGroup).length,
                unreadMessages: formattedChats.reduce((sum, chat) => sum + chat.unreadCount, 0),
                chats: formattedChats
            });

        } catch (error) {
            log.error(`Error getting chats: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error getting chats: ${error.message}`
            });
        }
    }

    // Get chat by ID
    async getChatById(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { chatId } = req.params;
            const chat = await client.getChatById(chatId);

            // Get chat messages
            const messages = await chat.fetchMessages({ limit: 50 });
            
            const formattedChat = {
                id: chat.id._serialized,
                name: chat.name,
                isGroup: chat.isGroup,
                isReadOnly: chat.isReadOnly,
                unreadCount: chat.unreadCount,
                timestamp: chat.timestamp,
                archived: chat.archived,
                pinned: chat.pinned,
                muteExpiration: chat.muteExpiration,
                lastMessage: chat.lastMessage?.body || 'No messages',
                lastMessageTimestamp: chat.lastMessage?.timestamp || null,
                participantCount: chat.isGroup ? (chat.participants?.length || 0) : 1,
                participants: chat.isGroup ? (chat.participants?.map(p => ({
                    id: p.id._serialized,
                    number: p.id.user,
                    name: p.name || p.pushname || p.shortName || 'Unknown',
                    isAdmin: p.isAdmin || false,
                    isSuperAdmin: p.isSuperAdmin || false
                })) || []) : null,
                messages: messages.slice(0, 20).map(msg => ({
                    id: msg.id._serialized,
                    from: msg.fromMe ? 'me' : (msg.from || 'unknown'),
                    to: msg.to || 'unknown',
                    body: msg.body,
                    type: msg.type,
                    timestamp: msg.timestamp,
                    hasMedia: msg.hasMedia,
                    isForwarded: msg.isForwarded,
                    isStatus: msg.isStatus,
                    isStarred: msg.isStarred,
                    location: msg.location,
                    links: msg.links
                })).reverse()
            };

            res.json({
                success: true,
                chat: formattedChat
            });

        } catch (error) {
            log.error(`Error getting chat: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error getting chat: ${error.message}`
            });
        }
    }

    // Get chat messages
    async getChatMessages(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { chatId } = req.params;
            const { limit = 50, before = null } = req.query;
            
            const chat = await client.getChatById(chatId);
            
            let fetchOptions = { limit: parseInt(limit) };
            if (before) {
                fetchOptions.before = before;
            }
            
            const messages = await chat.fetchMessages(fetchOptions);
            
            const formattedMessages = messages.map(msg => ({
                id: msg.id._serialized,
                from: msg.fromMe ? 'me' : (msg.from || 'unknown'),
                to: msg.to || 'unknown',
                body: msg.body,
                type: msg.type,
                timestamp: msg.timestamp,
                hasMedia: msg.hasMedia,
                mediaUrl: msg.hasMedia ? (msg._data?.mediaKey ? 'Has media (use separate endpoint to download)' : null) : null,
                isForwarded: msg.isForwarded,
                isStatus: msg.isStatus,
                isStarred: msg.isStarred,
                location: msg.location,
                links: msg.links,
                quotedMsg: msg.hasQuotedMsg ? {
                    id: msg._data?.quotedMsg?.id?._serialized,
                    body: msg._data?.quotedMsg?.body
                } : null
            })).reverse();

            res.json({
                success: true,
                totalMessages: messages.length,
                chatId: chatId,
                chatName: chat.name,
                messages: formattedMessages,
                hasMore: messages.length === parseInt(limit)
            });

        } catch (error) {
            log.error(`Error getting messages: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error getting messages: ${error.message}`
            });
        }
    }

    // Search chats
    async searchChats(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { query } = req.query;
            
            if (!query || query.trim() === '') {
                return res.status(400).json({
                    success: false,
                    message: 'Search query is required'
                });
            }

            const chats = await client.getChats();
            
            // Filter chats based on search query
            const filteredChats = chats.filter(chat => {
                const searchStr = query.toLowerCase();
                return (
                    chat.name.toLowerCase().includes(searchStr) ||
                    (chat.id._serialized && chat.id._serialized.toLowerCase().includes(searchStr))
                );
            }).map(chat => ({
                id: chat.id._serialized,
                name: chat.name,
                isGroup: chat.isGroup,
                unreadCount: chat.unreadCount,
                timestamp: chat.timestamp,
                lastMessage: chat.lastMessage?.body || 'No messages',
                participants: chat.isGroup ? (chat.participants?.length || 0) : 1
            }));

            res.json({
                success: true,
                query: query,
                totalResults: filteredChats.length,
                results: filteredChats
            });

        } catch (error) {
            log.error(`Error searching chats: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error searching chats: ${error.message}`
            });
        }
    }

    // Mark chat as read
    async markAsRead(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { chatId } = req.params;
            const chat = await client.getChatById(chatId);
            
            await chat.sendSeen();
            
            res.json({
                success: true,
                message: 'Chat marked as read'
            });

        } catch (error) {
            log.error(`Error marking chat as read: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error marking chat as read: ${error.message}`
            });
        }
    }

    // Archive/Unarchive chat
    async archiveChat(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { chatId } = req.params;
            const { archive = true } = req.body;
            
            const chat = await client.getChatById(chatId);
            
            if (archive) {
                await chat.archive();
            } else {
                await chat.unarchive();
            }
            
            res.json({
                success: true,
                message: `Chat ${archive ? 'archived' : 'unarchived'} successfully`
            });

        } catch (error) {
            log.error(`Error archiving chat: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error archiving chat: ${error.message}`
            });
        }
    }

    // Pin/Unpin chat
    async pinChat(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { chatId } = req.params;
            const { pin = true } = req.body;
            
            const chat = await client.getChatById(chatId);
            
            if (pin) {
                await chat.pin();
            } else {
                await chat.unpin();
            }
            
            res.json({
                success: true,
                message: `Chat ${pin ? 'pinned' : 'unpinned'} successfully`
            });

        } catch (error) {
            log.error(`Error pinning chat: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error pinning chat: ${error.message}`
            });
        }
    }

    // Clear chat messages
    async clearChat(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { chatId } = req.params;
            const chat = await client.getChatById(chatId);
            
            await chat.clearMessages();
            
            res.json({
                success: true,
                message: 'Chat messages cleared'
            });

        } catch (error) {
            log.error(`Error clearing chat: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error clearing chat: ${error.message}`
            });
        }
    }

    // Delete chat
    async deleteChat(req, res) {
        try {
            const client = whatsappService.getClient();
            if (!client || !whatsappService.isAuthenticated()) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'WhatsApp not connected' 
                });
            }

            const { chatId } = req.params;
            const chat = await client.getChatById(chatId);
            
            await chat.delete();
            
            res.json({
                success: true,
                message: 'Chat deleted successfully'
            });

        } catch (error) {
            log.error(`Error deleting chat: ${error.message}`);
            res.status(500).json({
                success: false,
                message: `Error deleting chat: ${error.message}`
            });
        }
    }
}

module.exports = new ChatController();