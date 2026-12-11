const express = require('express');
const { getMessages, deleteMessage } = require('../controllers/chatController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(protect);

router.get('/messages', getMessages);
router.delete('/messages/:id', authorizeRoles('admin', 'moderator'), deleteMessage);

module.exports = router;
