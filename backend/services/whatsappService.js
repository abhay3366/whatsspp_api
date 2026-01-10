const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');
const log = require('../utils/logger');

class WhatsAppService {
    constructor(autoStart = true) {
        this.client = null;
        this._isAuthenticated = false; // Private property
        this.currentQR = null;
        this.restartCount = 0;
        this.MAX_RESTARTS = 10;
        
        if (autoStart) {
            this.initializeWhatsApp();
        }
    }

    createWhatsAppClient() {
        log.info('Creating WhatsApp client...');
        
        // Clean up old client if exists
        if (this.client) {
            try {
                this.client.removeAllListeners();
            } catch (e) {
                // Ignore
            }
            this.client = null;
        }
        
        // Simple config - NO complex settings
        const client = new Client({
            authStrategy: new LocalAuth({
                clientId: 'whatsapp-api',
                dataPath: path.join(__dirname, '..', 'whatsapp_sessions')
            }),
            puppeteer: {
                headless: true,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox'
                ]
            },
            webVersionCache: {
                type: 'remote',
                remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html'
            }
        });

        return client;
    }

    setupClientEvents(client) {
        // QR Code
        client.on('qr', (qr) => {
            log.success('QR Code Received');
            console.log('\n' + '='.repeat(50));
            qrcode.generate(qr, { small: true });
            console.log('='.repeat(50) + '\n');
            console.log('📱 Scan this QR with WhatsApp Mobile App\n');
            this.currentQR = qr;
            
            // Save QR to file
            try {
                fs.writeFileSync('whatsapp_qr.txt', qr);
                log.info('QR saved to whatsapp_qr.txt');
            } catch (e) {
                // Ignore
            }
        });

        // Authenticated
        client.on('authenticated', () => {
            log.success('WhatsApp Authenticated');
            this.currentQR = null;
            this.restartCount = 0; // Reset restart count on successful auth
            
            try {
                if (fs.existsSync('whatsapp_qr.txt')) {
                    fs.unlinkSync('whatsapp_qr.txt');
                }
            } catch (e) {
                // Ignore
            }
        });

        // Ready
        client.on('ready', () => {
            log.success('WhatsApp READY!');
            this._isAuthenticated = true;
            console.log('\n✨ API Endpoints are now active ✨\n');
        });

        // Disconnected - with cooldown
        client.on('disconnected', async (reason) => {
            log.error(`Disconnected: ${reason}`);
            this._isAuthenticated = false;
            
            // Increment restart count
            this.restartCount++;
            
            if (this.restartCount > this.MAX_RESTARTS) {
                log.error(`Max restart attempts (${this.MAX_RESTARTS}) reached. Please restart server.`);
                return;
            }
            
            // Clean up
            try {
                client.removeAllListeners();
            } catch (e) {
                // Ignore
            }
            
            // Wait before restarting (increasing delay)
            const delay = Math.min(this.restartCount * 5000, 30000); // Max 30 seconds
            log.info(`Reconnecting in ${delay/1000} seconds... (Attempt ${this.restartCount}/${this.MAX_RESTARTS})`);
            
            setTimeout(() => {
                this.initializeWhatsApp();
            }, delay);
        });

        // Error events
        client.on('auth_failure', (msg) => {
            log.error(`Auth failed: ${msg}`);
        });

        client.on('change_state', (state) => {
            log.info(`State changed: ${state}`);
        });
    }

    initializeWhatsApp() {
        log.info('Initializing WhatsApp...');
        this._isAuthenticated = false;
        
        try {
            this.client = this.createWhatsAppClient();
            this.setupClientEvents(this.client);
            
            // Initialize with timeout
            const initTimeout = setTimeout(() => {
                log.error('WhatsApp initialization timeout');
                if (this.client) {
                    this.client.destroy().catch(() => {});
                }
            }, 60000); // 60 second timeout
            
            this.client.initialize()
                .then(() => {
                    clearTimeout(initTimeout);
                    log.info('WhatsApp initialization started');
                })
                .catch(err => {
                    clearTimeout(initTimeout);
                    log.error(`Initialization failed: ${err.message}`);
                    
                    // Retry after delay
                    setTimeout(() => {
                        this.initializeWhatsApp();
                    }, 10000);
                });
                
        } catch (error) {
            log.error(`Client creation error: ${error.message}`);
            setTimeout(() => this.initializeWhatsApp(), 10000);
        }
    }

    // ============ PUBLIC METHODS ============
    
    // Get client instance
    getClient() {
        return this.client;
    }

    // Check if authenticated (as method)
    isAuthenticated() {
        return this._isAuthenticated;
    }

    // Get QR code
    getQR() {
        return this.currentQR;
    }

    // Get restart count
    getRestartCount() {
        return this.restartCount;
    }

    // Restart function
    restart() {
        if (this.client) {
            try {
                this.client.destroy().catch(() => {});
            } catch (e) {
                // Ignore
            }
            this.client = null;
        }
        
        this._isAuthenticated = false;
        this.restartCount = 0;
        
        setTimeout(() => {
            this.initializeWhatsApp();
        }, 2000);
    }
}

// Export as singleton instance
module.exports = new WhatsAppService(true);