const app = require('./app');
// const log = require('./utils/logger');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

// Create necessary directories
const dirs = ['whatsapp_sessions', 'logs'];
dirs.forEach(dir => {
    const dirPath = path.join(__dirname, dir);
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\n\n🛑 Shutting down gracefully...');
    process.exit(0);
});

// Start server
app.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════════╗
║           WhatsApp API Server v3.0               ║
║         with Controller Architecture             ║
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
    
    // WhatsApp service manually start karein 3 seconds ke baad
    setTimeout(() => {
        const whatsappService = require('./services/whatsappService');
        console.log('📱 WhatsApp initialization started...');
    }, 3000);
});