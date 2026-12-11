const Message = require('../models/Message');
const { User } = require('../models/User');
const { verifyToken } = require('../utils/jwt');
const appEvents = require('../events/appEvents');

// Track online users per room: Map<roomName, Map<socketId, userSummary>>
const roomUsers = new Map();

function getRoomUsersList(room) {
  const members = roomUsers.get(room);
  if (!members) return [];
  return Array.from(members.values());
}

function addUserToRoom(room, socketId, user) {
  if (!roomUsers.has(room)) {
    roomUsers.set(room, new Map());
  }
  roomUsers.get(room).set(socketId, {
    id: user._id.toString(),
    name: user.name,
    role: user.role,
  });
}

function removeUserFromRoom(room, socketId) {
  const members = roomUsers.get(room);
  if (!members) return;
  members.delete(socketId);
  if (members.size === 0) {
    roomUsers.delete(room);
  }
}

/**
 * Configure Socket.IO with JWT authentication, room chat,
 * MongoDB message persistence, and EventEmitter notifications.
 */
function initializeChatSocket(io) {
  appEvents.attachSocketIO(io);

  // Authenticate every Socket.IO handshake using JWT
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.split(' ')[1]
          : null;

      const token =
        socket.handshake.auth?.token ||
        bearerToken ||
        socket.handshake.query?.token;

      if (!token) {
        return next(new Error('Authentication error: JWT token is required.'));
      }

      const decoded = verifyToken(token);
      const user = await User.findById(decoded.id);
      if (!user) {
        return next(new Error('Authentication error: User not found.'));
      }

      socket.user = user;
      return next();
    } catch (err) {
      return next(new Error('Authentication error: Invalid or expired token.'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket;
    let currentRoom = 'general';

    // Join privileged admins room if user is admin or moderator
    if (user.role === 'admin' || user.role === 'moderator') {
      socket.join('admins');
    }

    const joinRoom = (roomName) => {
      const targetRoom = (roomName || 'general').trim() || 'general';

      if (socket.rooms.has(currentRoom) && currentRoom !== targetRoom) {
        socket.leave(currentRoom);
        removeUserFromRoom(currentRoom, socket.id);
        io.to(currentRoom).emit('room_users', {
          room: currentRoom,
          users: getRoomUsersList(currentRoom),
        });
        socket.to(currentRoom).emit('user_left', {
          room: currentRoom,
          user: { id: user._id.toString(), name: user.name, role: user.role },
        });
      }

      currentRoom = targetRoom;
      socket.join(currentRoom);
      addUserToRoom(currentRoom, socket.id, user);

      io.to(currentRoom).emit('room_users', {
        room: currentRoom,
        users: getRoomUsersList(currentRoom),
      });

      socket.to(currentRoom).emit('user_joined', {
        room: currentRoom,
        user: { id: user._id.toString(), name: user.name, role: user.role },
      });
    };

    // Join default room automatically upon connection
    joinRoom('general');

    socket.on('join_room', (roomName, callback) => {
      joinRoom(roomName);
      if (typeof callback === 'function') {
        callback({ success: true, room: currentRoom });
      }
    });

    socket.on('send_message', async (payload, callback) => {
      try {
        const text = typeof payload === 'string' ? payload : payload?.text;
        const room = (payload?.room || currentRoom || 'general').trim();

        if (!text || !text.trim()) {
          if (typeof callback === 'function') {
            callback({ success: false, message: 'Message text cannot be empty.' });
          }
          return;
        }

        const savedMessage = await Message.create({
          sender: user._id,
          senderName: user.name,
          senderRole: user.role,
          room,
          text: text.trim(),
        });

        const outgoing = {
          id: savedMessage._id.toString(),
          senderId: user._id.toString(),
          senderName: savedMessage.senderName,
          senderRole: savedMessage.senderRole,
          room: savedMessage.room,
          text: savedMessage.text,
          createdAt: savedMessage.createdAt,
        };

        io.to(room).emit('receive_message', outgoing);

        appEvents.emit('chat:message_sent', {
          messageId: outgoing.id,
          senderId: outgoing.senderId,
          room: outgoing.room,
        });

        if (typeof callback === 'function') {
          callback({ success: true, message: outgoing });
        }
      } catch (err) {
        if (typeof callback === 'function') {
          callback({ success: false, message: err.message });
        }
      }
    });

    socket.on('typing', (roomName) => {
      const room = (roomName || currentRoom).trim();
      socket.to(room).emit('user_typing', {
        room,
        userName: user.name,
      });
    });

    socket.on('stop_typing', (roomName) => {
      const room = (roomName || currentRoom).trim();
      socket.to(room).emit('user_stop_typing', {
        room,
        userName: user.name,
      });
    });

    socket.on('disconnect', () => {
      removeUserFromRoom(currentRoom, socket.id);
      io.to(currentRoom).emit('room_users', {
        room: currentRoom,
        users: getRoomUsersList(currentRoom),
      });
      socket.to(currentRoom).emit('user_left', {
        room: currentRoom,
        user: { id: user._id.toString(), name: user.name, role: user.role },
      });
    });
  });
}

module.exports = initializeChatSocket;
