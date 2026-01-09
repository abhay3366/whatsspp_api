const express = require('express');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

const app = express();
app.use(express.json());

// WhatsApp client setup
let whatsappClient = null;
let isAuthenticated = false;

// Initialize WhatsApp client
function initializeWhatsApp() {
    whatsappClient = new Client({
        authStrategy: new LocalAuth(),
        puppeteer: {
            headless: true,
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        }
    });

    // Generate QR code for authentication
    whatsappClient.on('qr', (qr) => {
        console.log('QR RECEIVED:');
        qrcode.generate(qr, { small: true });
        console.log('\nScan this QR code with WhatsApp to authenticate\n');
    });

    // When authenticated
    whatsappClient.on('ready', () => {
        console.log('WhatsApp Client is ready!');
        isAuthenticated = true;
    });

    // When disconnected
    whatsappClient.on('disconnected', (reason) => {
        console.log('WhatsApp Client was logged out', reason);
        isAuthenticated = false;
        
        // Reinitialize after 5 seconds
        setTimeout(() => {
            initializeWhatsApp();
            whatsappClient.initialize();
        }, 5000);
    });

    // Initialize the client
    whatsappClient.initialize();
}

// Start WhatsApp client
initializeWhatsApp();

// API endpoint to check status
app.get('/api/status', (req, res) => {
    res.json({
        success: true,
        authenticated: isAuthenticated,
        message: isAuthenticated ? 
            'WhatsApp is authenticated and ready' : 
            'WhatsApp is not authenticated. Please scan QR code from terminal'
    });
});

// API endpoint to send message to personal number
app.post('/api/send/personal', async (req, res) => {
    if (!isAuthenticated || !whatsappClient) {
        return res.status(400).json({ 
            success: false, 
            message: 'WhatsApp is not authenticated yet. Please scan the QR code from terminal.' 
        });
    }

    const { number, message } = req.body;

    if (!number || !message) {
        return res.status(400).json({ 
            success: false, 
            message: 'Number and message are required' 
        });
    }

    try {
        // For personal messages
        const sanitizedNumber = number.replace(/\D/g, '');
        const chatId = sanitizedNumber.includes('@') ? 
            sanitizedNumber : `${sanitizedNumber}@c.us`;

        console.log(`Sending message to: ${chatId}`);
        console.log(`Message: ${message}`);

        // Send message
        const response = await whatsappClient.sendMessage(chatId, message);
        
        res.json({ 
            success: true, 
            message: 'Message sent successfully!',
            to: chatId,
            messageId: response.id._serialized,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Error sending message:', error);
        res.status(500).json({ 
            success: false, 
            message: `Failed to send message: ${error.message}` 
        });
    }
});

// API endpoint to send message to group
app.post('/api/send/group', async (req, res) => {
    if (!isAuthenticated || !whatsappClient) {
        return res.status(400).json({ 
            success: false, 
            message: 'WhatsApp is not authenticated yet. Please scan the QR code from terminal.' 
        });
    }

    const { groupId, message } = req.body;

    if (!groupId || !message) {
        return res.status(400).json({ 
            success: false, 
            message: 'Group ID and message are required' 
        });
    }

    try {
        // For groups
        const chatId = groupId.includes('@g.us') ? 
            groupId : `${groupId}@g.us`;

        console.log(`Sending message to group: ${chatId}`);
        console.log(`Message: ${message}`);

        // Send message
        const response = await whatsappClient.sendMessage(chatId, message);
        
        res.json({ 
            success: true, 
            message: 'Message sent to group successfully!',
            groupId: chatId,
            messageId: response.id._serialized,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Error sending message to group:', error);
        res.status(500).json({ 
            success: false, 
            message: `Failed to send message to group: ${error.message}` 
        });
    }
});

// API endpoint to get all chats
// app.get('/api/chats', async (req, res) => {
//     if (!isAuthenticated || !whatsappClient) {
//         return res.status(400).json({ 
//             success: false, 
//             message: 'WhatsApp is not authenticated yet.' 
//         });
//     }

//     try {
//         const chats = await whatsappClient.getChats();
        
//         const formattedChats = chats.map(chat => ({
//             id: chat.id._serialized,
//             name: chat.name,
//             isGroup: chat.isGroup,
//             participants: chat.isGroup ? chat.participants.length : 1,
//             lastMessage: chat.lastMessage ? chat.lastMessage.body.substring(0, 50) + '...' : null
//         }));

//         res.json({ 
//             success: true,
//             total: formattedChats.length,
//             personalChats: formattedChats.filter(chat => !chat.isGroup).length,
//             groups: formattedChats.filter(chat => chat.isGroup).length,
//             chats: formattedChats 
//         });
//     } catch (error) {
//         console.error('Error getting chats:', error);
//         res.status(500).json({ 
//             success: false, 
//             message: `Failed to get chats: ${error.message}` 
//         });
//     }
// });

app.get('/api/chats', async (req, res) => {
    if (!isAuthenticated || !whatsappClient) {
        return res.status(400).json({ 
            success: false, 
            message: 'WhatsApp is not authenticated yet.' 
        });
    }

    try {
        const chats = await whatsappClient.getChats();
        
        const formattedChats = await Promise.all(chats.map(async (chat) => {
            try {
                // Fetch some recent messages for each chat
                const recentMessages = await chat.fetchMessages({ limit: 10 });
                
                return {
                    id: chat.id._serialized,
                    name: chat.name,
                    isGroup: chat.isGroup,
                    participants: chat.isGroup ? chat.participants.length : 1,
                    unreadCount: chat.unreadCount,
                    isMuted: chat.isMuted,
                    isReadOnly: chat.isReadOnly,
                    timestamp: chat.timestamp,
                    lastMessage: chat.lastMessage ? {
                        id: chat.lastMessage.id._serialized,
                        body: chat.lastMessage.body,
                        fromMe: chat.lastMessage.fromMe,
                        timestamp: chat.lastMessage.timestamp,
                        date: new Date(chat.lastMessage.timestamp * 1000).toISOString()
                    } : null,
                    recentMessages: recentMessages.slice(0, 5).map(msg => ({
                        id: msg.id._serialized,
                        body: msg.body.substring(0, 100) + (msg.body.length > 100 ? '...' : ''),
                        fromMe: msg.fromMe,
                        timestamp: msg.timestamp
                    }))
                };
            } catch (error) {
                return {
                    id: chat.id._serialized,
                    name: chat.name,
                    isGroup: chat.isGroup,
                    error: error.message
                };
            }
        }));

        res.json({ 
            success: true,
            total: formattedChats.length,
            personalChats: formattedChats.filter(chat => !chat.isGroup).length,
            groups: formattedChats.filter(chat => chat.isGroup).length,
            chats: formattedChats 
        });
    } catch (error) {
        console.error('Error getting chats:', error);
        res.status(500).json({ 
            success: false, 
            message: `Failed to get chats: ${error.message}` 
        });
    }
});

// API endpoint to get only personal chats
app.get('/api/chats/personal', async (req, res) => {
    if (!isAuthenticated || !whatsappClient) {
        return res.status(400).json({ 
            success: false, 
            message: 'WhatsApp is not authenticated yet.' 
        });
    }

    try {
        const chats = await whatsappClient.getChats();
        
        const personalChats = chats
            .filter(chat => !chat.isGroup)
            .map(chat => ({
                id: chat.id._serialized,
                name: chat.name,
                number: chat.id._serialized.replace('@c.us', ''),
                lastMessage: chat.lastMessage ? chat.lastMessage.body.substring(0, 50) + '...' : null
            }));

        res.json({ 
            success: true,
            total: personalChats.length,
            chats: personalChats 
        });
    } catch (error) {
        console.error('Error getting personal chats:', error);
        res.status(500).json({ 
            success: false, 
            message: `Failed to get personal chats: ${error.message}` 
        });
    }
});

// API endpoint to get only groups
app.get('/api/chats/groups', async (req, res) => {
    if (!isAuthenticated || !whatsappClient) {
        return res.status(400).json({ 
            success: false, 
            message: 'WhatsApp is not authenticated yet.' 
        });
    }

    try {
        const chats = await whatsappClient.getChats();
        
        const groups = chats
            .filter(chat => chat.isGroup)
            .map(chat => ({
                id: chat.id._serialized,
                name: chat.name,
                groupId: chat.id._serialized,
                participants: chat.participants.length,
                lastMessage: chat.lastMessage ? chat.lastMessage.body.substring(0, 50) + '...' : null
            }));

        res.json({ 
            success: true,
            total: groups.length,
            groups: groups 
        });
    } catch (error) {
        console.error('Error getting groups:', error);
        res.status(500).json({ 
            success: false, 
            message: `Failed to get groups: ${error.message}` 
        });
    }
});

// API endpoint to send to any chat (personal or group)
app.post('/api/send', async (req, res) => {
    if (!isAuthenticated || !whatsappClient) {
        return res.status(400).json({ 
            success: false, 
            message: 'WhatsApp is not authenticated yet.' 
        });
    }

    const { chatId, message } = req.body;

    if (!chatId || !message) {
        return res.status(400).json({ 
            success: false, 
            message: 'Chat ID and message are required' 
        });
    }

    try {
        console.log(`Sending message to: ${chatId}`);
        console.log(`Message: ${message}`);

        // Send message
        const response = await whatsappClient.sendMessage(chatId, message);
        
        res.json({ 
            success: true, 
            message: 'Message sent successfully!',
            to: chatId,
            messageId: response.id._serialized,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        console.error('Error sending message:', error);
        res.status(500).json({ 
            success: false, 
            message: `Failed to send message: ${error.message}` 
        });
    }
});

// Simple HTML page for testing
app.get('/', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>WhatsApp API Tester</title>
        <style>
            body { font-family: Arial, sans-serif; padding: 20px; }
            .endpoint { background: #f5f5f5; padding: 15px; margin: 10px 0; border-radius: 5px; }
            code { background: #333; color: white; padding: 2px 5px; border-radius: 3px; }
        </style>
    </head>
    <body>
        <h1>WhatsApp API Tester</h1>
        <p>Status: ${isAuthenticated ? '<span style="color:green">Connected</span>' : '<span style="color:red">Disconnected</span>'}</p>
        
        <div class="endpoint">
            <h3>1. Check Status</h3>
            <p><code>GET /api/status</code></p>
        </div>
        
        <div class="endpoint">
            <h3>2. Send to Personal Number</h3>
            <p><code>POST /api/send/personal</code></p>
            <p>Body: { "number": "919876543210", "message": "Hello from API" }</p>
        </div>
        
        <div class="endpoint">
            <h3>3. Send to Group</h3>
            <p><code>POST /api/send/group</code></p>
            <p>Body: { "groupId": "123456789-123456789@g.us", "message": "Hello group" }</p>
        </div>
        
        <div class="endpoint">
            <h3>4. Get All Chats</h3>
            <p><code>GET /api/chats</code></p>
        </div>
        
        <div class="endpoint">
            <h3>5. Get Personal Chats</h3>
            <p><code>GET /api/chats/personal</code></p>
        </div>
        
        <div class="endpoint">
            <h3>6. Get Groups</h3>
            <p><code>GET /api/chats/groups</code></p>
        </div>
        
        <div class="endpoint">
            <h3>7. Send to Any Chat</h3>
            <p><code>POST /api/send</code></p>
            <p>Body: { "chatId": "919876543210@c.us", "message": "Hello" }</p>
        </div>
    </body>
    </html>
    `);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`WhatsApp API Server running on http://localhost:${PORT}`);
    console.log('Wait for QR code to appear in terminal...');
    console.log('Scan it with WhatsApp mobile app to authenticate');
});