const Note = require('../models/Note');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const appEvents = require('../events/appEvents');

/**
 * Verify that the requester owns the note or has an admin role.
 */
function ensureNoteAccess(note, user) {
  const isOwner = note.owner.toString() === user._id.toString();
  const isAdmin = user.role === 'admin';
  if (!isOwner && !isAdmin) {
    throw new AppError('Access denied. You do not own this note.', 403);
  }
}

/**
 * @desc    Create a new secure note
 * @route   POST /api/notes
 * @access  Private
 */
const createNote = asyncHandler(async (req, res) => {
  const { title, content, tags, isPinned } = req.body;

  if (!title || !content) {
    throw new AppError('Both title and content are required.', 400);
  }

  const note = await Note.create({
    title,
    content,
    tags: Array.isArray(tags) ? tags : [],
    isPinned: Boolean(isPinned),
    owner: req.user._id,
  });

  appEvents.emit('note:created', {
    noteId: note._id.toString(),
    ownerId: req.user._id.toString(),
    title: note.title,
  });

  res.status(201).json({
    success: true,
    message: 'Note created successfully.',
    note,
  });
});

/**
 * @desc    Get all notes for the logged-in user (admins can pass ?scope=all)
 * @route   GET /api/notes
 * @access  Private
 */
const getNotes = asyncHandler(async (req, res) => {
  const { search, tag, scope } = req.query;
  const filter = {};

  if (scope === 'all' && req.user.role === 'admin') {
    // Admin inspecting all notes across users
  } else {
    filter.owner = req.user._id;
  }

  if (tag) {
    filter.tags = tag;
  }

  if (search) {
    filter.$or = [
      { title: { $regex: search, $options: 'i' } },
      { content: { $regex: search, $options: 'i' } },
    ];
  }

  const notes = await Note.find(filter)
    .populate('owner', 'name email role')
    .sort({ isPinned: -1, updatedAt: -1 });

  res.status(200).json({
    success: true,
    count: notes.length,
    notes,
  });
});

/**
 * @desc    Get a single note by ID
 * @route   GET /api/notes/:id
 * @access  Private (Owner or Admin)
 */
const getNoteById = asyncHandler(async (req, res) => {
  const note = await Note.findById(req.params.id).populate('owner', 'name email role');
  if (!note) {
    throw new AppError('Note not found.', 404);
  }

  ensureNoteAccess(
    { owner: note.owner._id || note.owner },
    req.user
  );

  res.status(200).json({
    success: true,
    note,
  });
});

/**
 * @desc    Update an existing note
 * @route   PUT /api/notes/:id
 * @access  Private (Owner or Admin)
 */
const updateNote = asyncHandler(async (req, res) => {
  const note = await Note.findById(req.params.id);
  if (!note) {
    throw new AppError('Note not found.', 404);
  }

  ensureNoteAccess(note, req.user);

  const { title, content, tags, isPinned } = req.body;
  if (title !== undefined) note.title = title;
  if (content !== undefined) note.content = content;
  if (tags !== undefined) note.tags = Array.isArray(tags) ? tags : note.tags;
  if (isPinned !== undefined) note.isPinned = Boolean(isPinned);

  await note.save();

  appEvents.emit('note:updated', {
    noteId: note._id.toString(),
    updatedBy: req.user._id.toString(),
    title: note.title,
  });

  res.status(200).json({
    success: true,
    message: 'Note updated successfully.',
    note,
  });
});

/**
 * @desc    Delete a note
 * @route   DELETE /api/notes/:id
 * @access  Private (Owner or Admin)
 */
const deleteNote = asyncHandler(async (req, res) => {
  const note = await Note.findById(req.params.id);
  if (!note) {
    throw new AppError('Note not found.', 404);
  }

  ensureNoteAccess(note, req.user);

  await note.deleteOne();

  appEvents.emit('note:deleted', {
    noteId: note._id.toString(),
    deletedBy: req.user._id.toString(),
  });

  res.status(200).json({
    success: true,
    message: 'Note deleted successfully.',
  });
});

module.exports = {
  createNote,
  getNotes,
  getNoteById,
  updateNote,
  deleteNote,
};
