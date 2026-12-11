const express = require('express');
const {
  listUsers,
  updateUserRole,
  deleteUser,
  getEventLogs,
} = require('../controllers/adminController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(protect);

// Admin-only user management
router.get('/users', authorizeRoles('admin'), listUsers);
router.patch('/users/:id/role', authorizeRoles('admin'), updateUserRole);
router.delete('/users/:id', authorizeRoles('admin'), deleteUser);

// Admin & Moderator event audit logs
router.get('/events', authorizeRoles('admin', 'moderator'), getEventLogs);

module.exports = router;
