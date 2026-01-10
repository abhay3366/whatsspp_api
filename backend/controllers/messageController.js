const log = require('../utils/logger');
const whatsappService = require('../services/whatsappService');
const messageQueue = require('../services/messageQueue');

class MessageController {
    // Send individual message
    async sendIndividualMessage(req, res) {
        if (!whatsappService.isAuthenticated()) {
            return res.status(400).json({
                success: false,
                message: 'WhatsApp not connected. Check terminal for QR code.'
            });
        }
        
        const { number, message } = req.body;
        
        if (!number || !message) {
            return res.status(400).json({
                success: false,
                message: 'Number and message are required'
            });
        }
        
        // Format number
        const cleanNumber = number.replace(/\D/g, '');
        const chatId = `${cleanNumber}@c.us`;
        
        try {
            const result = await messageQueue.add(chatId, message);
            
            res.json({
                success: true,
                message: 'Added to processing queue',
                jobId: result.jobId,
                queuePosition: result.position,
                estimatedWait: `${result.position * 2} seconds`
            });
            
        } catch (error) {
            res.status(500).json({
                success: false,
                message: `Queue error: ${error.message}`
            });
        }
    }

    // Send bulk messages
    async sendBulkMessages(req, res) {
        if (!whatsappService.isAuthenticated()) {
            return res.status(400).json({ success: false, message: 'WhatsApp not connected' });
        }
        
        const { messages } = req.body;
        
        if (!Array.isArray(messages) || messages.length === 0) {
            return res.status(400).json({ success: false, message: 'Messages array required' });
        }
        
        if (messages.length > 50) {
            return res.status(400).json({ success: false, message: 'Max 50 messages per bulk request' });
        }
        
        const results = [];
        const queueStatus = messageQueue.getStatus();
        
        // Check if we have capacity
        if (queueStatus.sentToday + messages.length > 500) {
            return res.status(400).json({
                success: false,
                message: `Daily limit would be exceeded. ${queueStatus.remaining} messages remaining today.`
            });
        }
        
        for (const msg of messages) {
            if (msg.number && msg.message) {
                const cleanNumber = msg.number.replace(/\D/g, '');
                const chatId = `${cleanNumber}@c.us`;
                
                try {
                    const result = await messageQueue.add(chatId, msg.message);
                    results.push({
                        number: msg.number,
                        success: true,
                        jobId: result.jobId,
                        queuePosition: result.position
                    });
                } catch (error) {
                    results.push({
                        number: msg.number,
                        success: false,
                        error: error.message
                    });
                }
            }
        }
        
        res.json({
            success: true,
            total: messages.length,
            queued: results.filter(r => r.success).length,
            failed: results.filter(r => !r.success).length,
            results: results
        });
    }
}

module.exports = new MessageController();