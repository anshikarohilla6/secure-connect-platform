require('dotenv').config();

const http = require('http');
const { Server } = require('socket.io');

const app = require('./src/app');
const connectDB = require('./src/config/db');
const { getJwtSecret } = require('./src/utils/jwt');
const initializeChatSocket = require('./src/socket/chatSocket');

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  // Validate critical environment configuration before accepting traffic
  getJwtSecret();
  await connectDB();

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN || '*',
      methods: ['GET', 'POST'],
    },
  });

  initializeChatSocket(io);

  httpServer.listen(PORT, () => {
    console.log(`[SERVER] Running in ${process.env.NODE_ENV || 'development'} mode on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[STARTUP ERROR]', err.message);
  process.exit(1);
});
