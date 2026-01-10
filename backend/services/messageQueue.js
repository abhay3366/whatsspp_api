const log = require('../utils/logger');
const whatsappService = require('./whatsappService');

class SafeMessageQueue {
    constructor() {
        this.queue = [];
        this.processing = false;
        this.messageCount = 0;
        this.lastReset = new Date().toDateString();
    }

    async add(chatId, message) {
        const jobId = Date.now();
        this.queue.push({ jobId, chatId, message, attempts: 0 });
        
        if (!this.processing) {
            this.process();
        }
        
        return { jobId, position: this.queue.length };
    }

    async process() {
        if (this.processing || this.queue.length === 0 || !whatsappService.isAuthenticated()) {
            return;
        }
        
        this.processing = true;
        
        // Reset daily counter
        const today = new Date().toDateString();
        if (today !== this.lastReset) {
            this.messageCount = 0;
            this.lastReset = today;
        }
        
        // Check daily limit (safety)
        if (this.messageCount >= 500) {
            log.error('Daily message limit reached (500)');
            this.processing = false;
            return;
        }
        
        const job = this.queue.shift();
        
        try {
            const client = whatsappService.getClient();
            log.info(`Processing job ${job.jobId} for ${job.chatId.substring(0, 15)}...`);
            
            // Add delay between messages (IMPORTANT)
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // Send message
            const response = await client.sendMessage(job.chatId, job.message);
            
            this.messageCount++;
            log.success(`Sent (${this.messageCount}/500 today)`);
            
            return { success: true, messageId: response.id._serialized };
            
        } catch (error) {
            log.error(`Send failed: ${error.message}`);
            
            // Retry logic
            job.attempts++;
            if (job.attempts < 3) {
                log.info(`Retrying job ${job.jobId} (attempt ${job.attempts})`);
                // Add back to front of queue
                this.queue.unshift(job);
                // Wait longer before retry
                await new Promise(resolve => setTimeout(resolve, 5000 * job.attempts));
            }
            
            return { success: false, error: error.message };
            
        } finally {
            this.processing = false;
            
            // Process next if any
            if (this.queue.length > 0) {
                setTimeout(() => this.process(), 1000);
            }
        }
    }

    getStatus() {
        return {
            queued: this.queue.length,
            processing: this.processing,
            sentToday: this.messageCount,
            dailyLimit: 500,
            remaining: 500 - this.messageCount
        };
    }
}

module.exports = new SafeMessageQueue();