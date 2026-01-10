const log = require('../utils/logger');
const whatsappService = require('../services/whatsappService');
const messageQueue = require('../services/messageQueue');

class StatusController {
    // Get server status
    getServerStatus(req, res) {
        res.json({
            success: true,
            whatsapp: {
                connected: whatsappService.isAuthenticated(),
                qrAvailable: whatsappService.getQR() !== null,
                restartCount: whatsappService.getRestartCount()
            },
            server: {
                time: new Date().toISOString(),
                uptime: process.uptime(),
                memory: {
                    rss: `${(process.memoryUsage().rss / 1024 / 1024).toFixed(2)} MB`,
                    heap: `${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)} MB`
                }
            },
            limits: {
                daily: 500,
                sentToday: messageQueue.getStatus().sentToday,
                remaining: messageQueue.getStatus().remaining
            },
            endpoints: {
                qrPage: '/qr-page',
                qrImage: '/api/qr-image',
                sendMessage: 'POST /api/send',
                bulkSend: 'POST /api/send/bulk',
                queueStatus: 'GET /api/queue',
                restart: 'POST /api/restart'
            }
        });
    }

    // Get queue status
    getQueueStatus(req, res) {
        res.json({
            success: true,
            ...messageQueue.getStatus()
        });
    }

    // Get QR
    getQR(req, res) {
        const qr = whatsappService.getQR();
        if (qr) {
            res.json({
                success: true,
                qr: qr.substring(0, 100) + '...',
                message: 'QR available in terminal'
            });
        } else {
            res.json({
                success: false,
                message: whatsappService.isAuthenticated() ? 'Already connected' : 'QR not generated yet'
            });
        }
    }

    // Restart WhatsApp
    restartWhatsApp(req, res) {
        log.info('Manual restart requested via API');
        
        whatsappService.restart();
        
        res.json({
            success: true,
            message: 'WhatsApp restart initiated'
        });
    }
}

module.exports = new StatusController();