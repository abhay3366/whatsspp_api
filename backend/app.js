const express = require('express');
const QRCode = require('qrcode');
const log = require('./utils/logger'); // Logger import karo

const app = express();
app.use(express.json());
app.use(express.static('public'));

// Import routes
const chatRoutes = require('./routes/chatRoutes');
const groupRoutes = require('./routes/groupRoutes');
const messageRoutes = require('./routes/messageRoutes');
const statusRoutes = require('./routes/statusRoutes');

// Use routes
app.use('/api/chats', chatRoutes);
app.use('/api/chats/groups', groupRoutes); // Fixed: should require directly
app.use('/api/groups', groupRoutes);
app.use('/api/send', messageRoutes);
app.use('/api', statusRoutes);

// Import services
const whatsappService = require('./services/whatsappService');
const messageQueue = require('./services/messageQueue');

/* ====================================
   QR CODE BROWSER ENDPOINTS
==================================== */

// QR Code Browser Page
app.get('/qr-page', (req, res) => {
    // Same as your original qr-page HTML
    // You can move this to a separate view file if you want
    const isAuthenticated = whatsappService.isAuthenticated();
    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>WhatsApp QR Code</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
            /* Same styles as before */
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

// QR Code Image API
app.get('/api/qr-image', async (req, res) => {
    try {
        const currentQR = whatsappService.getQR();
        if (currentQR) {
            // Convert QR to image data URL
            const qrImage = await QRCode.toDataURL(currentQR);
            
            res.json({
                success: true,
                qrImage: qrImage,
                qrCode: currentQR.substring(0, 50) + '...',
                message: 'Scan this QR code with WhatsApp'
            });
        } else if (whatsappService.isAuthenticated()) {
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
        log.error(`Error generating QR code: ${error.message}`);
        res.json({
            success: false,
            message: 'Error generating QR code'
        });
    }
});

// Home page
// Home page
app.get('/', (req, res) => {
    const queueStatus = messageQueue.getStatus();
    const isAuthenticated = whatsappService.isAuthenticated();
    const restartCount = whatsappService.getRestartCount();
    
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
                max-width: 1200px;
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
                min-width: 60px;
                text-align: center;
            }
            .method-get { background: #2196F3; }
            .method-post { background: #4CAF50; }
            .method-put { background: #FF9800; }
            .method-delete { background: #F44336; }
            .method-patch { background: #9C27B0; }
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
            .btn-messages {
                background: #00BCD4;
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
                font-size: 20px;
            }
            .section-chats { border-color: #FF9800; }
            .section-groups { border-color: #9C27B0; }
            .section-messages { border-color: #00BCD4; }
            .section-status { border-color: #4CAF50; }
            .section-utility { border-color: #2196F3; }
            .section-qr { border-color: #E91E63; }
            .api-category {
                margin-bottom: 25px;
            }
            .api-category h4 {
                color: #555;
                margin-bottom: 15px;
                padding-left: 10px;
                border-left: 4px solid;
                font-size: 16px;
            }
            .endpoint-desc {
                margin-top: 8px;
                font-size: 13px;
                color: #666;
                line-height: 1.4;
            }
            .endpoint-body {
                background: #f9f9f9;
                padding: 10px;
                margin-top: 8px;
                border-radius: 5px;
                font-size: 12px;
                color: #555;
                border-left: 3px solid #ddd;
            }
            .endpoint-url {
                color: #2196F3;
                font-weight: bold;
                margin: 5px 0;
            }
            .tabs {
                display: flex;
                gap: 10px;
                margin-bottom: 20px;
                flex-wrap: wrap;
            }
            .tab {
                padding: 10px 20px;
                background: #e0e0e0;
                border-radius: 5px;
                cursor: pointer;
                font-weight: bold;
            }
            .tab.active {
                background: #2196F3;
                color: white;
            }
            .endpoint-group {
                display: none;
            }
            .endpoint-group.active {
                display: block;
            }
            @media (max-width: 600px) {
                .container { padding: 20px; }
                .stats { grid-template-columns: 1fr; }
                .tabs { flex-direction: column; }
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
                <a href="/api/queue" class="btn btn-messages">📦 Queue Status</a>
                <button onclick="location.reload()" class="btn">🔄 Refresh</button>
            </div>
            
            <div class="endpoints">
                <h3 style="text-align: center; margin-bottom: 30px;">📚 Complete API Documentation</h3>
                
                <div class="tabs" id="apiTabs">
                    <div class="tab active" onclick="showTab('all')">All APIs</div>
                    <div class="tab" onclick="showTab('chats')">💬 Chats</div>
                    <div class="tab" onclick="showTab('groups')">👥 Groups</div>
                    <div class="tab" onclick="showTab('messages')">📨 Messages</div>
                    <div class="tab" onclick="showTab('status')">📊 Status</div>
                    <div class="tab" onclick="showTab('utility')">⚙️ Utility</div>
                </div>
                
                <!-- All APIs Tab -->
                <div id="all" class="endpoint-group active">
                    <h4 class="section-title section-chats">💬 CHAT MANAGEMENT</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats</span>
                            <div class="endpoint-desc">Get all chats (contacts & groups) with details including unread counts, last messages, and participant counts.</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> { success: boolean, totalChats: number, chats: array }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/:chatId</span>
                            <div class="endpoint-desc">Get detailed information of specific chat including participants and last 20 messages.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> chatId (required)<br>
                                <strong>Response:</strong> { success: boolean, chat: object }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/:chatId/messages</span>
                            <div class="endpoint-desc">Get chat messages with pagination support.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> chatId (required)<br>
                                <strong>Query:</strong> ?limit=50&before=messageId<br>
                                <strong>Response:</strong> { success: boolean, messages: array }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/search?query=name</span>
                            <div class="endpoint-desc">Search chats by name or ID.</div>
                            <div class="endpoint-body">
                                <strong>Query:</strong> query (required)<br>
                                <strong>Response:</strong> { success: boolean, results: array }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/chats/:chatId/read</span>
                            <div class="endpoint-desc">Mark chat as read (clear unread count).</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> chatId (required)<br>
                                <strong>Response:</strong> { success: boolean, message: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/chats/:chatId/archive</span>
                            <div class="endpoint-desc">Archive or unarchive a chat.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> chatId (required)<br>
                                <strong>Body:</strong> {"archive": true/false}<br>
                                <strong>Response:</strong> { success: boolean, message: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/chats/:chatId/pin</span>
                            <div class="endpoint-desc">Pin or unpin a chat.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> chatId (required)<br>
                                <strong>Body:</strong> {"pin": true/false}<br>
                                <strong>Response:</strong> { success: boolean, message: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-delete">DELETE</span> <span class="endpoint-url">/api/chats/:chatId/clear</span>
                            <div class="endpoint-desc">Clear all messages in chat.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> chatId (required)<br>
                                <strong>Response:</strong> { success: boolean, message: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-delete">DELETE</span> <span class="endpoint-url">/api/chats/:chatId</span>
                            <div class="endpoint-desc">Delete chat completely.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> chatId (required)<br>
                                <strong>Response:</strong> { success: boolean, message: string }
                            </div>
                        </div>
                    </div>
                    
                    <h4 class="section-title section-groups">👥 GROUP MANAGEMENT</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/groups</span>
                            <div class="endpoint-desc">Get all WhatsApp groups list with basic info.</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> { success: boolean, groups: array }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/groups/:groupId</span>
                            <div class="endpoint-desc">Get detailed information of specific group with participants list.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Response:</strong> { success: boolean, group: object }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/create</span>
                            <div class="endpoint-desc">Create a new WhatsApp group.</div>
                            <div class="endpoint-body">
                                <strong>Body:</strong> {"name": "Group Name", "participants": ["919876543210"]}<br>
                                <strong>Response:</strong> { success: boolean, groupId: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/add</span>
                            <div class="endpoint-desc">Add members to group.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Body:</strong> {"participants": ["919876543210"]}<br>
                                <strong>Response:</strong> { success: boolean, participantsAdded: number }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/remove</span>
                            <div class="endpoint-desc">Remove members from group.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Body:</strong> {"participants": ["919876543210"]}<br>
                                <strong>Response:</strong> { success: boolean, participantsRemoved: number }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/promote</span>
                            <div class="endpoint-desc">Promote members to admin.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Body:</strong> {"participants": ["919876543210"]}<br>
                                <strong>Response:</strong> { success: boolean, participantsPromoted: number }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/demote</span>
                            <div class="endpoint-desc">Demote admins to members.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Body:</strong> {"participants": ["919876543210"]}<br>
                                <strong>Response:</strong> { success: boolean, participantsDemoted: number }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/subject</span>
                            <div class="endpoint-desc">Change group name (subject).</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Body:</strong> {"subject": "New Group Name"}<br>
                                <strong>Response:</strong> { success: boolean, newSubject: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/description</span>
                            <div class="endpoint-desc">Change group description.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Body:</strong> {"description": "New description"}<br>
                                <strong>Response:</strong> { success: boolean, newDescription: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/send</span>
                            <div class="endpoint-desc">Send message to group (goes to message queue).</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Body:</strong> {"message": "Hello Group!"}<br>
                                <strong>Response:</strong> { success: boolean, jobId: string, queuePosition: number }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/leave</span>
                            <div class="endpoint-desc">Leave the group.</div>
                            <div class="endpoint-body">
                                <strong>Params:</strong> groupId (required)<br>
                                <strong>Response:</strong> { success: boolean, message: string }
                            </div>
                        </div>
                    </div>
                    
                    <h4 class="section-title section-messages">📨 MESSAGE MANAGEMENT</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/send/individual</span>
                            <div class="endpoint-desc">Send individual message to a phone number.</div>
                            <div class="endpoint-body">
                                <strong>Body:</strong> {"number": "919876543210", "message": "Hello"}<br>
                                <strong>Response:</strong> { success: boolean, jobId: string, queuePosition: number }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/send/bulk</span>
                            <div class="endpoint-desc">Send multiple messages in one request (max 50).</div>
                            <div class="endpoint-body">
                                <strong>Body:</strong> {"messages": [{"number": "...", "message": "..."}]}<br>
                                <strong>Response:</strong> { success: boolean, total: number, queued: number, results: array }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/queue</span>
                            <div class="endpoint-desc">Get message queue status and daily limits.</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> { success: boolean, queued: number, sentToday: number, remaining: number }
                            </div>
                        </div>
                    </div>
                    
                    <h4 class="section-title section-status">📊 STATUS & MONITORING</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/status</span>
                            <div class="endpoint-desc">Get complete server and WhatsApp status.</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> { success: boolean, whatsapp: object, server: object, limits: object }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/qr</span>
                            <div class="endpoint-desc">Get QR code text (for terminal display).</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> { success: boolean, qr: string, message: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/qr-image</span>
                            <div class="endpoint-desc">Get QR code as image data URL (for web display).</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> { success: boolean, qrImage: string }
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/restart</span>
                            <div class="endpoint-desc">Manually restart WhatsApp connection.</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> { success: boolean, message: string }
                            </div>
                        </div>
                    </div>
                    
                    <h4 class="section-title section-utility">⚙️ UTILITY ENDPOINTS</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/qr-page</span>
                            <div class="endpoint-desc">Interactive QR code scanning page with auto-refresh.</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> HTML page for QR scanning
                            </div>
                        </div>
                        
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/</span>
                            <div class="endpoint-desc">This home page with API documentation.</div>
                            <div class="endpoint-body">
                                <strong>Response:</strong> HTML page
                            </div>
                        </div>
                    </div>
                </div>
                
                <!-- Chats Tab -->
                <div id="chats" class="endpoint-group">
                    <h4 class="section-title section-chats">💬 CHAT MANAGEMENT APIS</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats</span>
                            <div class="endpoint-desc">Get all chats sorted by pinned status and timestamp.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/:chatId</span>
                            <div class="endpoint-desc">Get chat details with participants and messages.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/:chatId/messages</span>
                            <div class="endpoint-desc">Get chat messages with pagination (limit, before).</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/search</span>
                            <div class="endpoint-desc">Search chats by name or ID.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/chats/:chatId/read</span>
                            <div class="endpoint-desc">Mark chat as read.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/chats/:chatId/archive</span>
                            <div class="endpoint-desc">Archive or unarchive chat.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/chats/:chatId/pin</span>
                            <div class="endpoint-desc">Pin or unpin chat.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-delete">DELETE</span> <span class="endpoint-url">/api/chats/:chatId/clear</span>
                            <div class="endpoint-desc">Clear all chat messages.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-delete">DELETE</span> <span class="endpoint-url">/api/chats/:chatId</span>
                            <div class="endpoint-desc">Delete chat completely.</div>
                        </div>
                    </div>
                </div>
                
                <!-- Groups Tab -->
                <div id="groups" class="endpoint-group">
                    <h4 class="section-title section-groups">👥 GROUP MANAGEMENT APIS</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/chats/groups</span>
                            <div class="endpoint-desc">List all groups.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/groups/:groupId</span>
                            <div class="endpoint-desc">Get group details with participants.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/create</span>
                            <div class="endpoint-desc">Create new group.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/add</span>
                            <div class="endpoint-desc">Add participants to group.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/remove</span>
                            <div class="endpoint-desc">Remove participants from group.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/promote</span>
                            <div class="endpoint-desc">Promote to admin.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/demote</span>
                            <div class="endpoint-desc">Demote from admin.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/subject</span>
                            <div class="endpoint-desc">Change group name.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/description</span>
                            <div class="endpoint-desc">Change group description.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/send</span>
                            <div class="endpoint-desc">Send message to group.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/groups/:groupId/leave</span>
                            <div class="endpoint-desc">Leave group.</div>
                        </div>
                    </div>
                </div>
                
                <!-- Messages Tab -->
                <div id="messages" class="endpoint-group">
                    <h4 class="section-title section-messages">📨 MESSAGE APIS</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/send/individual</span>
                            <div class="endpoint-desc">Send individual message.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/send/bulk</span>
                            <div class="endpoint-desc">Send bulk messages (max 50).</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/queue</span>
                            <div class="endpoint-desc">Check message queue status.</div>
                        </div>
                    </div>
                </div>
                
                <!-- Status Tab -->
                <div id="status" class="endpoint-group">
                    <h4 class="section-title section-status">📊 STATUS APIS</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/status</span>
                            <div class="endpoint-desc">Get server status.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/qr</span>
                            <div class="endpoint-desc">Get QR code text.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/api/qr-image</span>
                            <div class="endpoint-desc">Get QR code image.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-post">POST</span> <span class="endpoint-url">/api/restart</span>
                            <div class="endpoint-desc">Restart WhatsApp.</div>
                        </div>
                    </div>
                </div>
                
                <!-- Utility Tab -->
                <div id="utility" class="endpoint-group">
                    <h4 class="section-title section-utility">⚙️ UTILITY APIS</h4>
                    <div class="api-category">
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/qr-page</span>
                            <div class="endpoint-desc">QR scanning page.</div>
                        </div>
                        <div class="endpoint">
                            <span class="method method-get">GET</span> <span class="endpoint-url">/</span>
                            <div class="endpoint-desc">Home page.</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        
        <script>
            // Tab switching function
            function showTab(tabName) {
                // Hide all tabs
                document.querySelectorAll('.endpoint-group').forEach(group => {
                    group.classList.remove('active');
                });
                
                // Remove active class from all tabs
                document.querySelectorAll('.tab').forEach(tab => {
                    tab.classList.remove('active');
                });
                
                // Show selected tab
                document.getElementById(tabName).classList.add('active');
                
                // Add active class to clicked tab
                event.target.classList.add('active');
            }
            
            // Auto-refresh if not connected
            if (!${isAuthenticated}) {
                setTimeout(() => location.reload(), 10000);
            }
        </script>
    </body>
    </html>
    `);
});

// Error handling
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

module.exports = app;