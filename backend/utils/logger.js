const log = {
    info: (msg) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`),
    error: (msg) => console.error(`[${new Date().toLocaleTimeString()}] ❌ ${msg}`),
    success: (msg) => console.log(`[${new Date().toLocaleTimeString()}] ✅ ${msg}`)
};

module.exports = log;