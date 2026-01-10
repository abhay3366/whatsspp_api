const express = require('express');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode'); // New package for browser QR
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

// Simple logging
const log = {
    info: (msg) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`),
    error: (msg) => console.error(`[${new Date().toLocaleTimeString()}] ❌ ${msg}`),
    success: (msg) => console.log(`[${new Date().toLocaleTimeString()}] ✅ ${msg}`)
};

// WhatsApp client setup
let whatsappClient = null;
let isAuthenticated = false;
let currentQR = null;
let restartCount = 0;
const MAX_RESTARTS = 10;

/* ====================================
   SIMPLE & STABLE WHATSAPP CLIENT
==================================== */
function createWhatsAppClient() {
    log.info('Creating WhatsApp client...');
    
    // Clean up old client if exists
    if (whatsappClient) {
        try {
            whatsappClient.removeAllListeners();
        } catch (e) {
            // Ignore
        }
        whatsappClient = null;
    }
    
    // Simple config - NO complex settings
    const client = new Client({
        authStrategy: new LocalAuth({
            clientId: 'whatsapp-api',
            dataPath: path.join(__dirname, 'whatsapp_sessions')
        }),
        puppeteer: {
            headless: true,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox'
            ]
            // NO executablePath - let system decide
            // NO timeout settings - use defaults
        },
        // WhatsApp-web.js specific options
        webVersionCache: {
            type: 'remote',
            remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html'
        }
    });

    return client;
}

function setupClientEvents(client) {
    // QR Code
    client.on('qr', (qr) => {
        log.success('QR Code Received');
        console.log('\n' + '='.repeat(50));
        qrcode.generate(qr, { small: true });
        console.log('='.repeat(50) + '\n');
        console.log('📱 Scan this QR with WhatsApp Mobile App\n');
        currentQR = qr;
        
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
        currentQR = null;
        restartCount = 0; // Reset restart count on successful auth
        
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
        isAuthenticated = true;
        console.log('\n✨ API Endpoints are now active ✨\n');
    });

    // Disconnected - with cooldown
    client.on('disconnected', async (reason) => {
        log.error(`Disconnected: ${reason}`);
        isAuthenticated = false;
        
        // Increment restart count
        restartCount++;
        
        if (restartCount > MAX_RESTARTS) {
            log.error(`Max restart attempts (${MAX_RESTARTS}) reached. Please restart server.`);
            return;
        }
        
        // Clean up
        try {
            client.removeAllListeners();
        } catch (e) {
            // Ignore
        }
        
        // Wait before restarting (increasing delay)
        const delay = Math.min(restartCount * 5000, 30000); // Max 30 seconds
        log.info(`Reconnecting in ${delay/1000} seconds... (Attempt ${restartCount}/${MAX_RESTARTS})`);
        
        setTimeout(() => {
            initializeWhatsApp();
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

function initializeWhatsApp() {
    log.info('Initializing WhatsApp...');
    isAuthenticated = false;
    
    try {
        whatsappClient = createWhatsAppClient();
        setupClientEvents(whatsappClient);
        
        // Initialize with timeout
        const initTimeout = setTimeout(() => {
            log.error('WhatsApp initialization timeout');
            if (whatsappClient) {
                whatsappClient.destroy().catch(() => {});
            }
        }, 60000); // 60 second timeout
        
        whatsappClient.initialize()
            .then(() => {
                clearTimeout(initTimeout);
                log.info('WhatsApp initialization started');
            })
            .catch(err => {
                clearTimeout(initTimeout);
                log.error(`Initialization failed: ${err.message}`);
                
                // Retry after delay
                setTimeout(() => {
                    initializeWhatsApp();
                }, 10000);
            });
            
    } catch (error) {
        log.error(`Client creation error: ${error.message}`);
        setTimeout(() => initializeWhatsApp(), 10000);
    }
}

/* ====================================
   MESSAGE QUEUE WITH RETRY
==================================== */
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
        if (this.processing || this.queue.length === 0 || !isAuthenticated) {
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
            log.info(`Processing job ${job.jobId} for ${job.chatId.substring(0, 15)}...`);
            
            // Add delay between messages (IMPORTANT)
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // Send message
            const response = await whatsappClient.sendMessage(job.chatId, job.message);
            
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

const messageQueue = new SafeMessageQueue();

/* ====================================
   QR CODE BROWSER ENDPOINTS
==================================== */

// 1. QR Code Browser Page
app.get('/qr-page', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>WhatsApp QR Code</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }
            
            body {
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                min-height: 100vh;
                display: flex;
                justify-content: center;
                align-items: center;
                padding: 20px;
            }
            
            .container {
                background: white;
                border-radius: 20px;
                padding: 40px;
                max-width: 500px;
                width: 100%;
                box-shadow: 0 20px 60px rgba(0,0,0,0.3);
                text-align: center;
            }
            
            h1 {
                color: #333;
                margin-bottom: 20px;
                font-size: 28px;
            }
            
            .status {
                padding: 12px 20px;
                border-radius: 10px;
                margin: 20px 0;
                font-weight: bold;
                font-size: 16px;
            }
            
            .waiting { 
                background: #FFF3CD; 
                color: #856404; 
                border: 1px solid #FFEEBA;
            }
            
            .connected { 
                background: #D4EDDA; 
                color: #155724; 
                border: 1px solid #C3E6CB;
            }
            
            .qr-container {
                margin: 30px 0;
                padding: 20px;
                background: #f8f9fa;
                border-radius: 10px;
                min-height: 300px;
                display: flex;
                flex-direction: column;
                justify-content: center;
                align-items: center;
            }
            
            #qrImage {
                max-width: 250px;
                height: auto;
                border: 10px solid white;
                border-radius: 10px;
                box-shadow: 0 5px 15px rgba(0,0,0,0.1);
            }
            
            .instructions {
                background: #E3F2FD;
                padding: 20px;
                border-radius: 10px;
                margin: 20px 0;
                text-align: left;
            }
            
            .instructions ol {
                margin-left: 20px;
                margin-top: 10px;
            }
            
            .instructions li {
                margin-bottom: 10px;
            }
            
            .btn {
                display: inline-block;
                background: #25D366;
                color: white;
                padding: 12px 30px;
                text-decoration: none;
                border-radius: 50px;
                font-weight: bold;
                margin: 10px 5px;
                border: none;
                cursor: pointer;
                font-size: 16px;
            }
            
            .btn:hover {
                background: #1DA851;
                transform: translateY(-2px);
                box-shadow: 0 5px 15px rgba(37, 211, 102, 0.3);
            }
            
            .btn-refresh {
                background: #667eea;
            }
            
            .btn-home {
                background: #6c757d;
            }
            
            .loading {
                color: #666;
                font-style: italic;
            }
            
            .timer {
                margin-top: 20px;
                color: #666;
                font-size: 14px;
            }
            
            @media (max-width: 600px) {
                .container {
                    padding: 20px;
                }
                
                h1 {
                    font-size: 24px;
                }
                
                #qrImage {
                    max-width: 200px;
                }
            }
        </style>
    </head>
    <body>
        <div class="container">
            <h1>📱 WhatsApp QR Code</h1>
            
            <div class="status ${isAuthenticated ? 'connected' : 'waiting'}">
                ${isAuthenticated ? '✅ WhatsApp Connected' : '⏳ Waiting for QR Code'}
            </div>
            
            <div class="qr-container">
                ${!isAuthenticated ? `
                <div id="qrDisplay">
                    <p class="loading" id="loadingText">Loading QR Code...</p>
                    <img id="qrImage" style="display:none;" alt="QR Code">
                </div>
                ` : `
                <div style="text-align: center;">
                    <h2 style="color: green;">✅ Already Connected!</h2>
                    <p>WhatsApp is already authenticated and ready to use.</p>
                </div>
                `}
            </div>
            
            ${!isAuthenticated ? `
            <div class="instructions">
                <h3>📋 How to Scan:</h3>
                <ol>
                    <li>Open <strong>WhatsApp</strong> on your mobile phone</li>
                    <li>Tap on <strong>Settings</strong> (three dots)</li>
                    <li>Select <strong>Linked Devices</strong></li>
                    <li>Tap on <strong>Link a Device</strong></li>
                    <li>Point your phone camera at the QR code above</li>
                    <li>Wait for authentication to complete</li>
                </ol>
                <p><strong>Note:</strong> QR code auto-refreshes every 5 seconds</p>
            </div>
            
            <div class="timer">
                <span id="countdown">5</span> seconds until refresh...
            </div>
            
            <div>
                <button class="btn btn-refresh" onclick="loadQRCode()">🔄 Refresh QR</button>
                <a href="/" class="btn btn-home">🏠 Home</a>
            </div>
            ` : `
            <div style="margin: 30px 0;">
                <p>WhatsApp is successfully connected!</p>
                <div style="margin-top: 20px;">
                    <a href="/" class="btn">🏠 Go to Home</a>
                    <a href="/api/status" class="btn">📊 Check Status</a>
                </div>
            </div>
            `}
        </div>
        
        <script>
            let countdown = 5;
            let countdownInterval;
            
            // Function to load QR code
            async function loadQRCode() {
                try {
                    document.getElementById('loadingText').style.display = 'block';
                    document.getElementById('qrImage').style.display = 'none';
                    
                    const response = await fetch('/api/qr-image');
                    const data = await response.json();
                    
                    if (data.success && data.qrImage) {
                        document.getElementById('qrImage').src = data.qrImage;
                        document.getElementById('qrImage').style.display = 'block';
                        document.getElementById('loadingText').style.display = 'none';
                    } else {
                        document.getElementById('loadingText').textContent = 
                            data.message || 'QR not available yet';
                    }
                } catch (error) {
                    document.getElementById('loadingText').textContent = 
                        'Error loading QR code';
                }
            }
            
            // Function to update countdown
            function updateCountdown() {
                const countdownElement = document.getElementById('countdown');
                if (countdownElement) {
                    countdownElement.textContent = countdown;
                    countdown--;
                    
                    if (countdown < 0) {
                        countdown = 5;
                        if (!${isAuthenticated}) {
                            loadQRCode();
                        }
                    }
                }
            }
            
            // Initial load
            if (!${isAuthenticated}) {
                loadQRCode();
                countdownInterval = setInterval(updateCountdown, 1000);
            }
            
            // Auto-refresh page every 10 seconds if not connected
            if (!${isAuthenticated}) {
                setTimeout(() => {
                    location.reload();
                }, 10000);
            }
            
            // Stop countdown when connected
            if (${isAuthenticated}) {
                clearInterval(countdownInterval);
            }
        </script>
    </body>
    </html>
    `);
});

// 2. QR Code Image API
app.get('/api/qr-image', async (req, res) => {
    try {
        if (currentQR) {
            // Convert QR to image data URL
            const qrImage = await QRCode.toDataURL(currentQR);
            
            res.json({
                success: true,
                qrImage: qrImage,
                qrCode: currentQR.substring(0, 50) + '...',
                message: 'Scan this QR code with WhatsApp'
            });
        } else if (isAuthenticated) {
            res.json({
                success: false,
                message: 'WhatsApp already connected'
            });
        } else {
            res.json({
                success: false,
                message: 'QR code not generated yet. Please wait...'
            });
        }
    } catch (error) {
        res.json({
            success: false,
            message: 'Error generating QR code'
        });
    }
});

/* ====================================
   SIMPLE API ENDPOINTS
==================================== */

// 1. Status Page
// 1. Status Page
// 1. Status Page (updated with Chat APIs)
app.get('/', (req, res) => {
    const queueStatus = messageQueue.getStatus();
    
    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>WhatsApp API Server</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body { 
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                min-height: 100vh;
                padding: 20px;
                color: #333;
            }
            .container {
                max-width: 1000px;
                margin: 0 auto;
                background: white;
                border-radius: 20px;
                padding: 40px;
                box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            }
            h1 { 
                text-align: center; 
                margin-bottom: 30px;
                color: #2d3748;
            }
            .status-card {
                background: ${isAuthenticated ? '#d4f8d4' : '#ffeaea'};
                padding: 20px;
                border-radius: 10px;
                margin-bottom: 30px;
                text-align: center;
                border: 2px solid ${isAuthenticated ? '#4CAF50' : '#f44336'};
            }
            .status-card h2 {
                color: ${isAuthenticated ? '#2e7d32' : '#c62828'};
                margin-bottom: 10px;
            }
            .qr-section {
                background: #e3f2fd;
                padding: 20px;
                border-radius: 10px;
                margin: 20px 0;
                text-align: center;
            }
            .qr-section h3 {
                color: #1565c0;
                margin-bottom: 15px;
            }
            .stats {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
                gap: 15px;
                margin: 25px 0;
            }
            .stat-card {
                background: #f8f9fa;
                padding: 15px;
                border-radius: 8px;
                text-align: center;
                border-left: 4px solid #667eea;
            }
            .stat-card .number {
                font-size: 24px;
                font-weight: bold;
                color: #667eea;
                margin-bottom: 5px;
            }
            .stat-card .label {
                font-size: 14px;
                color: #666;
            }
            .endpoints {
                background: #f5f5f5;
                padding: 25px;
                border-radius: 10px;
                margin-top: 30px;
            }
            .endpoint {
                background: white;
                padding: 15px;
                margin: 10px 0;
                border-radius: 8px;
                border-left: 4px solid #4CAF50;
                font-family: 'Courier New', monospace;
                font-size: 14px;
            }
            .method {
                display: inline-block;
                padding: 4px 8px;
                border-radius: 4px;
                font-size: 12px;
                margin-right: 10px;
                font-weight: bold;
                color: white;
            }
            .method-get { background: #2196F3; }
            .method-post { background: #4CAF50; }
            .method-put { background: #FF9800; }
            .method-delete { background: #F44336; }
            .btn {
                display: inline-block;
                background: #4CAF50;
                color: white;
                padding: 12px 25px;
                text-decoration: none;
                border-radius: 50px;
                margin: 10px 5px;
                font-weight: bold;
                border: none;
                cursor: pointer;
                font-size: 16px;
            }
            .btn-chats {
                background: #FF9800;
            }
            .btn-groups {
                background: #9C27B0;
            }
            .btn-qr {
                background: #2196F3;
            }
            .btn:hover {
                transform: translateY(-2px);
                box-shadow: 0 5px 15px rgba(0,0,0,0.2);
            }
            .section-title {
                color: #333;
                border-bottom: 2px solid;
                padding-bottom: 10px;
                margin: 30px 0 20px 0;
            }
            .section-chats { border-color: #FF9800; }
            .section-groups { border-color: #9C27B0; }
            .section-basic { border-color: #4CAF50; }
            .section-server { border-color: #2196F3; }
            .api-category {
                margin-bottom: 25px;
            }
            .api-category h4 {
                color: #555;
                margin-bottom: 15px;
                padding-left: 10px;
                border-left: 4px solid;
            }
            @media (max-width: 600px) {
                .container { padding: 20px; }
                .stats { grid-template-columns: 1fr; }
            }
        </style>
    </head>
    <body>
        <div class="container">
            <h1>WhatsApp API Server</h1>
            
            <div class="status-card">
                <h2>${isAuthenticated ? '✅ CONNECTED' : '❌ DISCONNECTED'}</h2>
                <p>${isAuthenticated ? 'WhatsApp is connected and ready' : 'WhatsApp needs authentication'}</p>
                ${!isAuthenticated ? '<p>Check terminal for QR code</p>' : ''}
            </div>
            
            ${!isAuthenticated ? `
            <div class="qr-section">
                <h3>📱 Authentication Required</h3>
                <p>To connect WhatsApp:</p>
                <ol style="text-align: left; margin: 15px 0 15px 20px;">
                    <li>Look at the server terminal/console</li>
                    <li>You will see a QR code</li>
                    <li>Scan it with WhatsApp mobile app</li>
                    <li>Wait for connection confirmation</li>
                </ol>
                <p><small>If no QR visible, restart server</small></p>
                <p><a href="/qr-page" class="btn btn-qr">📱 Open QR Page</a></p>
            </div>
            ` : ''}
            
            <div class="stats">
                <div class="stat-card">
                    <div class="number">${queueStatus.queued}</div>
                    <div class="label">Messages in Queue</div>
                </div>
                <div class="stat-card">
                    <div class="number">${queueStatus.sentToday}</div>
                    <div class="label">Sent Today</div>
                </div>
                <div class="stat-card">
                    <div class="number">${queueStatus.remaining}</div>
                    <div class="label">Remaining Today</div>
                </div>
                <div class="stat-card">
                    <div class="number">${restartCount}</div>
                    <div class="label">Restart Attempts</div>
                </div>
            </div>
            
            <div style="text-align: center; margin: 20px 0;">
                <a href="/api/status" class="btn">📊 API Status</a>
                <a href="/api/chats" class="btn btn-chats">💬 My Chats</a>
                <a href="/api/chats/groups" class="btn btn-groups">👥 My Groups</a>
                <a href="/qr-page" class="btn btn-qr">📱 QR Page</a>
                <button onclick="location.reload()" class="btn">🔄 Refresh</button>
            </div>
            
            <div class="endpoints">
                <h3>API Endpoints</h3>
                
                <h4 class="section-title section-chats">💬 Chat Management APIs</h4>
                <div class="api-category">
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/chats
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get all chats (contacts & groups) with details
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/chats/:chatId
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get detailed information of specific chat with messages
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/chats/:chatId/messages
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get chat messages (optional: ?limit=50&before=messageId)
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/chats/search?query=name
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Search chats by name or ID
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/chats/:chatId/read
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Mark chat as read
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/chats/:chatId/archive
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"archive": true/false} - Archive/Unarchive chat
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/chats/:chatId/pin
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"pin": true/false} - Pin/Unpin chat
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-delete">DELETE</span> /api/chats/:chatId/clear
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Clear all messages in chat
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-delete">DELETE</span> /api/chats/:chatId
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Delete chat completely
                        </div>
                    </div>
                </div>
                
                <h4 class="section-title section-groups">👥 Group Management APIs</h4>
                <div class="api-category">
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/chats/groups
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get all WhatsApp groups list
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/groups/:groupId
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get detailed information of specific group
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/create
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"name": "Group Name", "participants": ["919876543210"]}
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/:groupId/add
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"participants": ["919876543210"]} - Add members to group
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/:groupId/remove
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"participants": ["919876543210"]} - Remove members from group
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/:groupId/send
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"message": "Hello Group!"} - Send message to group
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/:groupId/promote
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"participants": ["919876543210"]} - Promote members to admin
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/:groupId/demote
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"participants": ["919876543210"]} - Demote admins to members
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/:groupId/subject
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"subject": "New Group Name"} - Change group name
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/groups/:groupId/leave
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Leave the group
                        </div>
                    </div>
                </div>
                
                <h4 class="section-title section-basic">📱 Basic WhatsApp APIs</h4>
                <div class="api-category">
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/status
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get server and WhatsApp status
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/send/individual
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"number": "919876543210", "message": "Hello"}
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/send/bulk
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Body: {"messages": [{"number": "...", "message": "..."}]}
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/queue
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get message queue status
                        </div>
                    </div>
                </div>
                
                <h4 class="section-title section-server">⚙️ Server Management APIs</h4>
                <div class="api-category">
                    <div class="endpoint">
                        <span class="method method-post">POST</span> /api/restart
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Restart WhatsApp connection
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /qr-page
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            QR Code browser page for authentication
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/qr-image
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get QR code as image data URL
                        </div>
                    </div>
                    
                    <div class="endpoint">
                        <span class="method method-get">GET</span> /api/qr
                        <div style="margin-top: 5px; font-size: 12px; color: #666;">
                            Get QR code text
                        </div>
                    </div>
                </div>
            </div>
        </div>
        
        <script>
            // Auto-refresh if not connected
            if (!${isAuthenticated}) {
                setTimeout(() => location.reload(), 10000);
            }
        </script>
    </body>
    </html>
    `);
});

// 2. API Status
app.get('/api/status', (req, res) => {
    res.json({
        success: true,
        whatsapp: {
            connected: isAuthenticated,
            qrAvailable: !!currentQR,
            restartCount: restartCount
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
});

/* ====================================
   CHAT API ENDPOINTS
==================================== */

// 1. Get All Chats
app.get("/api/chats", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const chats = await whatsappClient.getChats();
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
});

// 2. Get Chat by ID
app.get("/api/chats/:chatId", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { chatId } = req.params;
        const chat = await whatsappClient.getChatById(chatId);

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
            })).reverse() // Show latest first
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
});

// 3. Get Chat Messages
app.get("/api/chats/:chatId/messages", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { chatId } = req.params;
        const { limit = 50, before = null } = req.query;
        
        const chat = await whatsappClient.getChatById(chatId);
        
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
        })).reverse(); // Show latest first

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
});

// 4. Search Chats
app.get("/api/chats/search", async (req, res) => {
    try {
        if (!isAuthenticated) {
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

        const chats = await whatsappClient.getChats();
        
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
});

// 5. Mark Chat as Read
app.post("/api/chats/:chatId/read", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { chatId } = req.params;
        const chat = await whatsappClient.getChatById(chatId);
        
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
});

// 6. Archive/Unarchive Chat
app.post("/api/chats/:chatId/archive", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { chatId } = req.params;
        const { archive = true } = req.body;
        
        const chat = await whatsappClient.getChatById(chatId);
        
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
});

// 7. Pin/Unpin Chat
app.post("/api/chats/:chatId/pin", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { chatId } = req.params;
        const { pin = true } = req.body;
        
        const chat = await whatsappClient.getChatById(chatId);
        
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
});

// 8. Clear Chat Messages
app.delete("/api/chats/:chatId/clear", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { chatId } = req.params;
        const chat = await whatsappClient.getChatById(chatId);
        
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
});

// 9. Delete Chat
app.delete("/api/chats/:chatId", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { chatId } = req.params;
        const chat = await whatsappClient.getChatById(chatId);
        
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
});

// 3. Send Message
app.post('/api/send/individual', async (req, res) => {
    if (!isAuthenticated) {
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
});

// 4. Bulk Send
app.post('/api/send/bulk', async (req, res) => {
    if (!isAuthenticated) {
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
});

// 5. Queue Status
app.get('/api/queue', (req, res) => {
    res.json({
        success: true,
        ...messageQueue.getStatus()
    });
});

// 6. Manual Restart
app.post('/api/restart', (req, res) => {
    log.info('Manual restart requested via API');
    
    if (whatsappClient) {
        try {
            whatsappClient.destroy().catch(() => {});
        } catch (e) {
            // Ignore
        }
        whatsappClient = null;
    }
    
    isAuthenticated = false;
    restartCount = 0;
    
    setTimeout(() => {
        initializeWhatsApp();
    }, 2000);
    
    res.json({
        success: true,
        message: 'WhatsApp restart initiated'
    });
});

// 7. Get QR Text
app.get('/api/qr', (req, res) => {
    if (currentQR) {
        res.json({
            success: true,
            qr: currentQR.substring(0, 100) + '...',
            message: 'QR available in terminal'
        });
    } else {
        res.json({
            success: false,
            message: isAuthenticated ? 'Already connected' : 'QR not generated yet'
        });
    }
});

/* ====================================
   GROUP API ENDPOINTS
==================================== */

// 1. Get All Groups
app.get("/api/chats/groups", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const chats = await whatsappClient.getChats();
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
});

// 2. Get Group Info by ID
app.get("/api/groups/:groupId", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { groupId } = req.params;
        const chat = await whatsappClient.getChatById(groupId);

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
});

// 3. Create Group
app.post("/api/groups/create", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const group = await whatsappClient.createGroup(name, formattedParticipants);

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
});

// 4. Add Participants to Group
app.post("/api/groups/:groupId/add", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

// 5. Remove Participants from Group
app.post("/api/groups/:groupId/remove", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

// 6. Promote to Admin
app.post("/api/groups/:groupId/promote", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

// 7. Demote from Admin
app.post("/api/groups/:groupId/demote", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

// 8. Change Group Subject (Name)
app.post("/api/groups/:groupId/subject", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

// 9. Change Group Description
app.post("/api/groups/:groupId/description", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

// 10. Leave Group
app.post("/api/groups/:groupId/leave", async (req, res) => {
    try {
        if (!isAuthenticated) {
            return res.status(400).json({ 
                success: false, 
                message: 'WhatsApp not connected' 
            });
        }

        const { groupId } = req.params;

        // Get chat
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

// 11. Send Message to Group
app.post("/api/groups/:groupId/send", async (req, res) => {
    try {
        if (!isAuthenticated) {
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
        const chat = await whatsappClient.getChatById(groupId);
        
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
});

/* ====================================
   ERROR HANDLING
==================================== */
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Endpoint not found'
    });
});

app.use((err, req, res, next) => {
    log.error(`Server error: ${err.message}`);
    res.status(500).json({
        success: false,
        message: 'Internal server error'
    });
});

/* ====================================
   GRACEFUL SHUTDOWN
==================================== */
process.on('SIGINT', () => {
    console.log('\n\n🛑 Shutting down gracefully...');
    
    if (whatsappClient) {
        whatsappClient.destroy().then(() => {
            console.log('✅ WhatsApp client closed');
            process.exit(0);
        }).catch(() => {
            process.exit(0);
        });
    } else {
        process.exit(0);
    }
});

/* ====================================
   SERVER STARTUP
==================================== */
const PORT = process.env.PORT || 3000;

// Create necessary directories
const dirs = ['whatsapp_sessions', 'logs'];
dirs.forEach(dir => {
    const dirPath = path.join(__dirname, dir);
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════════╗
║           WhatsApp API Server v3.0               ║
║         with Browser QR Support                  ║
╚══════════════════════════════════════════════════╝

🌐 Server URL: http://localhost:${PORT}
📱 QR Page: http://localhost:${PORT}/qr-page
📊 API Status: http://localhost:${PORT}/api/status
📦 Queue Info: http://localhost:${PORT}/api/queue

📌 Group APIs Available:
   GET  /api/chats/groups      - Get all groups
   GET  /api/groups/:id        - Get group info
   POST /api/groups/create     - Create group
   POST /api/groups/:id/add    - Add participants
   POST /api/groups/:id/remove - Remove participants
   POST /api/groups/:id/send   - Send message to group
   POST /api/groups/:id/leave  - Leave group

🚀 Starting WhatsApp in 3 seconds...
    `);
    
    // Start WhatsApp after delay
    setTimeout(() => {
        initializeWhatsApp();
    }, 3000);
});