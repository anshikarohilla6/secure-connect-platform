const { User, VALID_ROLES } = require('../models/User');
const Note = require('../models/Note');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const appEvents = require('../events/appEvents');

/**
 * @desc    List all registered users
 * @route   GET /api/admin/users
 * @access  Private (Admin only)
 */
const listUsers = asyncHandler(async (req, res) => {
  const users = await User.find().sort({ createdAt: -1 });
  res.status(200).json({
    success: true,
    count: users.length,
    users: users.map((u) => u.toSafeJSON()),
  });
});

/**
 * @desc    Update a user's RBAC role
 * @route   PATCH /api/admin/users/:id/role
 * @access  Private (Admin only)
 */
const updateUserRole = asyncHandler(async (req, res) => {
  const { role } = req.body;

  if (!role || !VALID_ROLES.includes(role)) {
    throw new AppError(`Invalid role. Allowed roles: ${VALID_ROLES.join(', ')}`, 400);
  }

  const user = await User.findById(req.params.id);
  if (!user) {
    throw new AppError('User not found.', 404);
  }

  const previousRole = user.role;
  user.role = role;
  await user.save();

  appEvents.emit('user:role_updated', {
    targetUserId: user._id.toString(),
    previousRole,
    newRole: user.role,
    updatedBy: req.user._id.toString(),
  });

  res.status(200).json({
    success: true,
    message: `User role updated to '${user.role}'.`,
    user: user.toSafeJSON(),
  });
});

/**
 * @desc    Delete a user and their notes
 * @route   DELETE /api/admin/users/:id
 * @access  Private (Admin only)
 */
const deleteUser = asyncHandler(async (req, res) => {
  if (req.params.id === req.user._id.toString()) {
    throw new AppError('Admins cannot delete their own account.', 400);
  }

  const user = await User.findById(req.params.id);
  if (!user) {
    throw new AppError('User not found.', 404);
  }

  await Note.deleteMany({ owner: user._id });
  await user.deleteOne();

  res.status(200).json({
    success: true,
    message: 'User and associated notes deleted successfully.',
  });
});

/**
 * @desc    View recent Node.js EventEmitter audit events
 * @route   GET /api/admin/events
 * @access  Private (Admin & Moderator)
 */
const getEventLogs = asyncHandler(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 100);
  const events = appEvents.getHistory(limit);

  res.status(200).json({
    success: true,
    count: events.length,
    events,
  });
});

module.exports = {
  listUsers,
  updateUserRole,
  deleteUser,
  getEventLogs,
};
