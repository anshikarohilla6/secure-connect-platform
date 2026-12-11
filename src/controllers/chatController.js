const Message = require('../models/Message');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const appEvents = require('../events/appEvents');

/**
 * @desc    Get recent chat messages for a room
 * @route   GET /api/chat/messages?room=general&limit=50
 * @access  Private
 */
const getMessages = asyncHandler(async (req, res) => {
  const room = (req.query.room || 'general').trim();
  const limit = Math.min(Number(req.query.limit) || 50, 100);

  const messages = await Message.find({ room })
    .sort({ createdAt: -1 })
    .limit(limit);

  res.status(200).json({
    success: true,
    room,
    count: messages.length,
    messages: messages.reverse(),
  });
});

/**
 * @desc    Delete a chat message (moderation)
 * @route   DELETE /api/chat/messages/:id
 * @access  Private (Admin or Moderator)
 */
const deleteMessage = asyncHandler(async (req, res) => {
  const message = await Message.findById(req.params.id);
  if (!message) {
    throw new AppError('Message not found.', 404);
  }

  const room = message.room;
  const messageId = message._id.toString();
  await message.deleteOne();

  if (appEvents.io) {
    appEvents.io.to(room).emit('message_deleted', { id: messageId, room });
  }

  res.status(200).json({
    success: true,
    message: 'Chat message deleted.',
  });
});

module.exports = {
  getMessages,
  deleteMessage,
};
