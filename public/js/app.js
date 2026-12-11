import { apiRequest, getToken, setToken } from './api.js';
import { showToast } from './toast.js';

const PRESET_ROOMS = ['general', 'security-ops', 'engineering', 'lab-4-help'];

const state = {
  authMode: 'login', // 'login' | 'signup'
  user: null,
  activeView: 'overview',
  notes: [],
  notesLoading: false,
  noteFilters: {
    search: '',
    tag: '',
    pinnedOnly: false,
    scopeAll: false,
  },
  chat: {
    room: 'general',
    rooms: [...PRESET_ROOMS],
    messages: [],
    members: [],
    typingUsers: new Set(),
    unread: 0,
    loading: false,
  },
  admin: {
    users: [],
    events: [],
    loadingUsers: false,
    loadingEvents: false,
  },
  socket: null,
  socketConnected: false,
  healthLatencyMs: null,
  confirmAction: null,
};

const el = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitials(name = 'U') {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';
}

function formatDateTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTime(isoString) {
  if (!isoString) return '';
  return new Date(isoString).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function roleBadgeClass(role) {
  if (role === 'admin') return 'badge badge-role-admin';
  if (role === 'moderator') return 'badge badge-role-moderator';
  return 'badge badge-role-user';
}

/* =========================================================
   CONNECTION & HEALTH INDICATOR
   ========================================================= */
function updateConnectionUI() {
  const dot = el('connectionDot');
  const text = el('connectionText');
  if (!dot || !text) return;

  if (!navigator.onLine) {
    dot.className = 'pulse-dot offline';
    text.textContent = 'Browser Offline';
    return;
  }

  if (state.socketConnected) {
    dot.className = 'pulse-dot';
    text.textContent = state.healthLatencyMs
      ? `Live (${state.healthLatencyMs}ms)`
      : 'Live Connected';
  } else {
    dot.className = 'pulse-dot connecting';
    text.textContent = 'Reconnecting...';
  }
}

async function checkServerHealth() {
  const start = performance.now();
  try {
    const data = await apiRequest('/api/health');
    state.healthLatencyMs = Math.round(performance.now() - start);
    updateConnectionUI();
    renderTelemetry(data);
  } catch (err) {
    state.healthLatencyMs = null;
    updateConnectionUI();
    renderTelemetry(null, err.message);
  }
}

/* =========================================================
   AUTHENTICATION VIEW & VALIDATION
   ========================================================= */
function setAuthMode(mode) {
  state.authMode = mode;
  const isSignup = mode === 'signup';

  el('tabLoginBtn').classList.toggle('active', !isSignup);
  el('tabSignupBtn').classList.toggle('active', isSignup);
  el('signupNameGroup').classList.toggle('hidden', !isSignup);
  el('signupRoleWrap').classList.toggle('hidden', !isSignup);
  el('strengthMeter').classList.toggle('hidden', !isSignup);

  el('authHeading').textContent = isSignup ? 'Create your account' : 'Welcome back';
  el('authSubheading').textContent = isSignup
    ? 'Provision a new SecureConnect workspace profile.'
    : 'Sign in with your workspace credentials to continue.';
  el('authSubmitText').textContent = isSignup ? 'Create Account' : 'Sign In to Workspace';
  el('authPassword').setAttribute(
    'autocomplete',
    isSignup ? 'new-password' : 'current-password'
  );

  clearAuthErrors();
  updatePasswordStrength();
}

function clearAuthErrors() {
  ['errName', 'errEmail', 'errPassword'].forEach((id) => {
    el(id).textContent = '';
  });
  ['authName', 'authEmail', 'authPassword'].forEach((id) => {
    el(id).classList.remove('is-invalid');
  });
}

function updatePasswordStrength() {
  const label = el('passwordStrengthLabel');
  const bars = el('strengthMeter').querySelectorAll('.strength-bar');

  if (state.authMode !== 'signup') {
    label.textContent = '';
    return;
  }

  const pwd = el('authPassword').value;
  let score = 0;
  if (pwd.length >= 6) score += 1;
  if (pwd.length >= 10) score += 1;
  if (/[A-Z]/.test(pwd) && /[0-9]/.test(pwd)) score += 1;
  if (/[^A-Za-z0-9]/.test(pwd)) score += 1;

  const colors = ['#ef4444', '#f59e0b', '#06b6d4', '#10b981'];
  const labels = ['Weak', 'Fair', 'Good', 'Strong'];

  bars.forEach((bar, idx) => {
    bar.style.background =
      pwd && idx < score ? colors[score - 1] : 'rgba(148, 163, 184, 0.16)';
  });

  label.textContent = pwd ? labels[Math.max(0, score - 1)] : '';
}

function validateAuthForm() {
  clearAuthErrors();
  let valid = true;

  const name = el('authName').value.trim();
  const email = el('authEmail').value.trim();
  const password = el('authPassword').value;

  if (state.authMode === 'signup' && name.length < 2) {
    el('errName').textContent = 'Name must be at least 2 characters.';
    el('authName').classList.add('is-invalid');
    valid = false;
  }

  if (!/^\S+@\S+\.\S+$/.test(email)) {
    el('errEmail').textContent = 'Please enter a valid email address.';
    el('authEmail').classList.add('is-invalid');
    valid = false;
  }

  if (password.length < 6) {
    el('errPassword').textContent = 'Password must be at least 6 characters.';
    el('authPassword').classList.add('is-invalid');
    valid = false;
  }

  return valid;
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  if (!validateAuthForm()) return;

  const submitBtn = el('authSubmitBtn');
  const spinner = el('authSpinner');
  submitBtn.disabled = true;
  spinner.classList.remove('hidden');

  try {
    const email = el('authEmail').value.trim();
    const password = el('authPassword').value;

    let data;
    if (state.authMode === 'signup') {
      const payload = {
        name: el('authName').value.trim(),
        email,
        password,
      };
      const requestedRole = el('authRole').value;
      const adminSecret = el('authAdminSecret').value.trim();
      if (requestedRole !== 'user') {
        payload.role = requestedRole;
        payload.adminSecret = adminSecret;
      }

      data = await apiRequest('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast(`Account created for ${data.user.name}!`, 'success', 'Welcome aboard');
    } else {
      data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      showToast(`Signed in as ${data.user.name}`, 'success', 'Authenticated');
    }

    setToken(data.token);
    await enterWorkspace(data.user);
  } catch (err) {
    showToast(err.message, 'error', 'Authentication Failed');
  } finally {
    submitBtn.disabled = false;
    spinner.classList.add('hidden');
  }
}

function logoutUser(showMessage = true) {
  setToken('');
  state.user = null;
  state.notes = [];
  state.chat.messages = [];
  state.chat.members = [];
  state.chat.unread = 0;
  state.admin.users = [];
  state.admin.events = [];

  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }
  state.socketConnected = false;

  el('appShell').classList.add('hidden');
  el('authScreen').classList.remove('hidden');
  el('authForm').reset();
  setAuthMode('login');

  if (showMessage) {
    showToast('You have been signed out cleanly.', 'info', 'Session Ended');
  }
}

/* =========================================================
   WORKSPACE NAVIGATION & OVERVIEW
   ========================================================= */
const VIEW_META = {
  overview: {
    title: 'Overview',
    subtitle: 'Workspace health, quick stats & recent activity',
  },
  notes: {
    title: 'Secure Notes',
    subtitle: 'Encrypted-transport personal vault with search, tags & pinning',
  },
  chat: {
    title: 'Real-Time Chat',
    subtitle: 'JWT-authenticated Socket.IO rooms with message persistence',
  },
  admin: {
    title: 'RBAC & Audit Stream',
    subtitle: 'Role management and live Node.js EventEmitter activity logs',
  },
};

function switchView(viewName) {
  state.activeView = viewName;

  document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  el('viewOverview').classList.toggle('hidden', viewName !== 'overview');
  el('viewNotes').classList.toggle('hidden', viewName !== 'notes');
  el('viewChat').classList.toggle('hidden', viewName !== 'chat');
  el('viewAdmin').classList.toggle('hidden', viewName !== 'admin');

  const meta = VIEW_META[viewName] || VIEW_META.overview;
  el('topbarTitle').textContent = meta.title;
  el('topbarSubtitle').textContent = meta.subtitle;

  if (viewName === 'chat') {
    state.chat.unread = 0;
    updateChatUnreadBadge();
    scrollChatToBottom();
  }

  if (viewName === 'admin') {
    loadAdminData();
  }

  closeMobileSidebar();
}

function updateUserChrome() {
  const user = state.user;
  if (!user) return;

  const initials = getInitials(user.name);
  el('sidebarAvatar').textContent = initials;
  el('sidebarUserName').textContent = user.name;
  el('sidebarUserEmail').textContent = user.email;

  const badgeClass = roleBadgeClass(user.role);
  el('sidebarRoleBadge').className = badgeClass;
  el('sidebarRoleBadge').textContent = user.role;

  el('topbarUserName').textContent = user.name;
  el('topbarRoleBadge').className = badgeClass;
  el('topbarRoleBadge').textContent = user.role;

  el('welcomeHeading').textContent = `Welcome back, ${user.name.split(' ')[0]}`;
  el('statRoleValue').textContent = user.role;

  const isPrivileged = user.role === 'admin' || user.role === 'moderator';
  el('navAdminBtn').classList.toggle('hidden', !isPrivileged);
  el('adminScopeBtn').classList.toggle('hidden', user.role !== 'admin');
  el('adminUsersCard').classList.toggle('hidden', user.role !== 'admin');
}

function renderOverviewStats() {
  const total = state.notes.length;
  const pinned = state.notes.filter((n) => n.isPinned).length;

  el('statTotalNotes').textContent = total;
  el('statPinnedNotes').textContent = pinned;
  el('navNotesCount').textContent = total;
  el('statRoomOnline').textContent = deduplicateMembers(state.chat.members).length;

  const previewEl = el('overviewNotesPreview');
  if (state.notesLoading) {
    previewEl.innerHTML = '<div class="loading-state"><span class="spinner spinner-lg"></span><span>Loading notes...</span></div>';
    return;
  }

  const recent = state.notes.slice(0, 4);
  if (recent.length === 0) {
    previewEl.innerHTML = `
      <div class="empty-state" style="padding: 28px 18px;">
        <h3>No notes yet</h3>
        <p>Create your first note to see it summarized here.</p>
        <button type="button" class="btn btn-primary btn-sm" id="overviewEmptyNoteBtn">+ Create Note</button>
      </div>
    `;
    el('overviewEmptyNoteBtn')?.addEventListener('click', () => openNoteModal());
    return;
  }

  previewEl.innerHTML = recent
    .map(
      (note) => `
      <div style="padding: 12px; border-radius: 10px; background: var(--bg-input); border: 1px solid var(--border-subtle); margin-bottom: 10px; display:flex; justify-content:space-between; gap:12px; align-items:center;">
        <div style="min-width:0;">
          <div style="font-weight:600; font-size:13.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ${note.isPinned ? '<span style="color:#fcd34d;">★</span> ' : ''}${escapeHtml(note.title)}
          </div>
          <div class="muted" style="font-size:12px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ${escapeHtml(note.content)}
          </div>
        </div>
        <span class="muted" style="font-size:11px; white-space:nowrap;">${formatDateTime(note.updatedAt)}</span>
      </div>
    `
    )
    .join('');
}

function renderTelemetry(healthData, errorMsg = '') {
  const box = el('telemetryBox');
  if (!box) return;

  const items = [
    {
      label: 'API Status',
      value: healthData ? 'Operational' : `Unavailable (${errorMsg || 'Error'})`,
      ok: Boolean(healthData),
    },
    {
      label: 'Socket.IO Transport',
      value: state.socketConnected ? `Connected (#${state.chat.room})` : 'Disconnected',
      ok: state.socketConnected,
    },
    {
      label: 'Authentication',
      value: `JWT Bearer (${state.user?.role || 'guest'})`,
      ok: Boolean(state.user),
    },
    {
      label: 'Network Link',
      value: navigator.onLine ? 'Online' : 'Offline',
      ok: navigator.onLine,
    },
  ];

  box.innerHTML = items
    .map(
      (item) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding: 10px 12px; border-radius: 10px; background: var(--bg-input); border: 1px solid var(--border-subtle);">
        <span class="muted" style="font-size:12.5px;">${escapeHtml(item.label)}</span>
        <span style="display:inline-flex; align-items:center; gap:7px; font-size:12.5px; font-weight:600;">
          <span class="pulse-dot ${item.ok ? '' : 'offline'}" style="animation:none;"></span>
          ${escapeHtml(item.value)}
        </span>
      </div>
    `
    )
    .join('');
}

/* =========================================================
   NOTES CRUD, SEARCH & FILTERING
   ========================================================= */
async function loadNotes() {
  state.notesLoading = true;
  renderNotesSection();
  renderOverviewStats();

  try {
    const params = new URLSearchParams();
    if (state.noteFilters.search.trim()) {
      params.set('search', state.noteFilters.search.trim());
    }
    if (state.noteFilters.tag) {
      params.set('tag', state.noteFilters.tag);
    }
    if (state.noteFilters.scopeAll && state.user?.role === 'admin') {
      params.set('scope', 'all');
    }

    const query = params.toString() ? `?${params.toString()}` : '';
    const data = await apiRequest(`/api/notes${query}`);
    state.notes = data.notes || [];
  } catch (err) {
    showToast(err.message, 'error', 'Failed to Load Notes');
  } finally {
    state.notesLoading = false;
    renderNotesSection();
    renderOverviewStats();
  }
}

function renderTagFilters() {
  const row = el('noteTagFilters');
  const tags = Array.from(
    new Set(state.notes.flatMap((n) => n.tags || []).filter(Boolean))
  ).sort();

  if (tags.length === 0 && !state.noteFilters.tag) {
    row.innerHTML = '';
    return;
  }

  const allActive = !state.noteFilters.tag ? 'active' : '';
  const chips = [
    `<button type="button" class="badge badge-tag ${allActive}" data-tag="">All Tags</button>`,
    ...tags.map((tag) => {
      const active = state.noteFilters.tag === tag ? 'active' : '';
      return `<button type="button" class="badge badge-tag ${active}" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`;
    }),
  ];

  row.innerHTML = chips.join('');
  row.querySelectorAll('[data-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.noteFilters.tag = btn.dataset.tag;
      loadNotes();
    });
  });
}

function renderNotesSection() {
  renderTagFilters();
  const container = el('notesContainer');

  if (state.notesLoading) {
    container.innerHTML = `
      <div class="loading-state">
        <span class="spinner spinner-lg"></span>
        <span>Decrypting &amp; fetching notes...</span>
      </div>
    `;
    return;
  }

  let filtered = state.notes;
  if (state.noteFilters.pinnedOnly) {
    filtered = filtered.filter((n) => n.isPinned);
  }

  if (filtered.length === 0) {
    const hasFilter =
      state.noteFilters.search || state.noteFilters.tag || state.noteFilters.pinnedOnly;
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
          </svg>
        </div>
        <h3>${hasFilter ? 'No notes match your filters' : 'Your Secure Vault is Empty'}</h3>
        <p>${hasFilter ? 'Try clearing your search query or tag filters.' : 'Create your first protected note with tags, pinning, and audit tracking.'}</p>
        ${
          hasFilter
            ? '<button type="button" id="clearNoteFiltersBtn" class="btn btn-secondary">Clear Filters</button>'
            : '<button type="button" id="emptyNewNoteBtn" class="btn btn-primary">+ Create First Note</button>'
        }
      </div>
    `;
    el('emptyNewNoteBtn')?.addEventListener('click', () => openNoteModal());
    el('clearNoteFiltersBtn')?.addEventListener('click', () => {
      state.noteFilters.search = '';
      state.noteFilters.tag = '';
      state.noteFilters.pinnedOnly = false;
      el('noteSearchInput').value = '';
      el('pinnedFilterBtn').classList.remove('btn-primary');
      el('pinnedFilterBtn').classList.add('btn-secondary');
      loadNotes();
    });
    return;
  }

  container.innerHTML = `<div class="notes-grid">${filtered.map(renderNoteCard).join('')}</div>`;

  container.querySelectorAll('[data-edit-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const note = state.notes.find((n) => n._id === btn.dataset.editNote);
      if (note) openNoteModal(note);
    });
  });

  container.querySelectorAll('[data-pin-note]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const note = state.notes.find((n) => n._id === btn.dataset.pinNote);
      if (!note) return;
      try {
        await apiRequest(`/api/notes/${note._id}`, {
          method: 'PUT',
          body: JSON.stringify({ isPinned: !note.isPinned }),
        });
        showToast(note.isPinned ? 'Note unpinned.' : 'Note pinned to top.', 'info');
        loadNotes();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelectorAll('[data-delete-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const note = state.notes.find((n) => n._id === btn.dataset.deleteNote);
      if (!note) return;
      openConfirmModal({
        title: 'Delete Secure Note',
        message: `Are you sure you want to permanently delete "${note.title}"?`,
        confirmLabel: 'Delete Note',
        onConfirm: async () => {
          await apiRequest(`/api/notes/${note._id}`, { method: 'DELETE' });
          showToast('Note deleted permanently.', 'success');
          await loadNotes();
        },
      });
    });
  });
}

function renderNoteCard(note) {
  const ownerName = note.owner?.name;
  const showOwner =
    state.noteFilters.scopeAll && ownerName && note.owner?._id !== state.user?.id;

  return `
    <article class="note-card ${note.isPinned ? 'pinned' : ''}">
      <div>
        <div class="note-card-top">
          <h3 class="note-title">${escapeHtml(note.title)}</h3>
          ${note.isPinned ? '<span class="badge badge-pin">★ Pinned</span>' : ''}
        </div>
        ${
          showOwner
            ? `<div class="muted" style="font-size:11.5px; margin-top:4px;">Owner: ${escapeHtml(ownerName)}</div>`
            : ''
        }
        <p class="note-content" style="margin-top: 10px;">${escapeHtml(note.content)}</p>
      </div>

      <div>
        ${
          note.tags?.length
            ? `<div class="note-tags" style="margin-bottom: 12px;">
                ${note.tags.map((t) => `<span class="badge badge-tag">#${escapeHtml(t)}</span>`).join('')}
              </div>`
            : ''
        }

        <div class="note-footer">
          <div class="note-dates">
            <div>Created: ${formatDateTime(note.createdAt)}</div>
            <div>Updated: ${formatDateTime(note.updatedAt)}</div>
          </div>
          <div class="note-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-pin-note="${escapeHtml(note._id)}" title="${note.isPinned ? 'Unpin' : 'Pin'}">
              ${note.isPinned ? 'Unpin' : 'Pin'}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" data-edit-note="${escapeHtml(note._id)}">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete-note="${escapeHtml(note._id)}">Delete</button>
          </div>
        </div>
      </div>
    </article>
  `;
}

function openNoteModal(note = null) {
  el('errNoteTitle').textContent = '';
  el('errNoteContent').textContent = '';
  el('noteTitleInput').classList.remove('is-invalid');
  el('noteContentInput').classList.remove('is-invalid');

  if (note) {
    el('noteModalTitle').textContent = 'Edit Secure Note';
    el('saveNoteText').textContent = 'Update Note';
    el('noteEditId').value = note._id;
    el('noteTitleInput').value = note.title;
    el('noteContentInput').value = note.content;
    el('noteTagsInput').value = (note.tags || []).join(', ');
    el('notePinnedInput').checked = Boolean(note.isPinned);
  } else {
    el('noteModalTitle').textContent = 'New Secure Note';
    el('saveNoteText').textContent = 'Create Note';
    el('noteEditId').value = '';
    el('noteForm').reset();
  }

  el('noteModal').classList.remove('hidden');
  el('noteTitleInput').focus();
}

function closeNoteModal() {
  el('noteModal').classList.add('hidden');
}

async function handleSaveNote(e) {
  e.preventDefault();
  const title = el('noteTitleInput').value.trim();
  const content = el('noteContentInput').value.trim();
  const tags = el('noteTagsInput')
    .value.split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const isPinned = el('notePinnedInput').checked;

  el('errNoteTitle').textContent = '';
  el('errNoteContent').textContent = '';

  let valid = true;
  if (!title) {
    el('errNoteTitle').textContent = 'Title is required.';
    el('noteTitleInput').classList.add('is-invalid');
    valid = false;
  }
  if (!content) {
    el('errNoteContent').textContent = 'Content is required.';
    el('noteContentInput').classList.add('is-invalid');
    valid = false;
  }
  if (!valid) return;

  const saveBtn = el('saveNoteBtn');
  const spinner = el('saveNoteSpinner');
  saveBtn.disabled = true;
  spinner.classList.remove('hidden');

  try {
    const editId = el('noteEditId').value;
    if (editId) {
      await apiRequest(`/api/notes/${editId}`, {
        method: 'PUT',
        body: JSON.stringify({ title, content, tags, isPinned }),
      });
      showToast('Note updated successfully.', 'success');
    } else {
      await apiRequest('/api/notes', {
        method: 'POST',
        body: JSON.stringify({ title, content, tags, isPinned }),
      });
      showToast('New note created.', 'success');
    }
    closeNoteModal();
    await loadNotes();
  } catch (err) {
    showToast(err.message, 'error', 'Save Failed');
  } finally {
    saveBtn.disabled = false;
    spinner.classList.add('hidden');
  }
}

/* =========================================================
   CONFIRMATION MODAL
   ========================================================= */
function openConfirmModal({ title, message, confirmLabel, onConfirm }) {
  el('confirmTitle').textContent = title;
  el('confirmMessage').textContent = message;
  el('confirmBtnText').textContent = confirmLabel || 'Delete';
  state.confirmAction = onConfirm;
  el('confirmModal').classList.remove('hidden');
}

function closeConfirmModal() {
  state.confirmAction = null;
  el('confirmModal').classList.add('hidden');
}

async function handleAcceptConfirm() {
  if (!state.confirmAction) return;
  const btn = el('acceptConfirmBtn');
  const spinner = el('confirmSpinner');
  btn.disabled = true;
  spinner.classList.remove('hidden');

  try {
    await state.confirmAction();
    closeConfirmModal();
  } catch (err) {
    showToast(err.message, 'error', 'Action Failed');
  } finally {
    btn.disabled = false;
    spinner.classList.add('hidden');
  }
}

/* =========================================================
   REAL-TIME CHAT (SOCKET.IO)
   ========================================================= */
function deduplicateMembers(members) {
  const map = new Map();
  members.forEach((m) => map.set(m.id, m));
  return Array.from(map.values());
}

function renderRoomsList() {
  const list = el('roomsList');
  list.innerHTML = state.chat.rooms
    .map(
      (room) => `
      <button type="button" class="room-btn ${state.chat.room === room ? 'active' : ''}" data-room="${escapeHtml(room)}">
        <span># ${escapeHtml(room)}</span>
        ${state.chat.room === room ? '<span class="pulse-dot" style="width:6px;height:6px;"></span>' : ''}
      </button>
    `
    )
    .join('');

  list.querySelectorAll('[data-room]').forEach((btn) => {
    btn.addEventListener('click', () => switchChatRoom(btn.dataset.room));
  });
}

function renderRoomMembers() {
  const unique = deduplicateMembers(state.chat.members);
  el('roomMembersBadge').textContent = unique.length;
  el('statRoomOnline').textContent = unique.length;

  const container = el('roomMembersList');
  if (unique.length === 0) {
    container.innerHTML = '<div class="muted" style="font-size:12.5px; padding:8px;">No active peers in this room.</div>';
    return;
  }

  container.innerHTML = unique
    .map(
      (m) => `
      <div class="online-user-item">
        <div class="avatar avatar-sm">${escapeHtml(getInitials(m.name))}</div>
        <div style="min-width:0; flex:1;">
          <div style="font-size:12.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ${escapeHtml(m.name)}
          </div>
          <span class="${roleBadgeClass(m.role)}" style="font-size:10px; padding:1px 6px;">${escapeHtml(m.role)}</span>
        </div>
        <span class="pulse-dot" style="width:7px; height:7px;"></span>
      </div>
    `
    )
    .join('');
}

function scrollChatToBottom() {
  const box = el('chatMessagesList');
  if (box) {
    box.scrollTop = box.scrollHeight;
  }
}

function renderChatMessages() {
  const box = el('chatMessagesList');
  el('roomMessagesCount').textContent = state.chat.messages.filter((m) => !m.system).length;

  if (state.chat.loading) {
    box.innerHTML = `
      <div class="loading-state">
        <span class="spinner spinner-lg"></span>
        <span>Syncing #${escapeHtml(state.chat.room)} history...</span>
      </div>
    `;
    return;
  }

  if (state.chat.messages.length === 0) {
    box.innerHTML = `
      <div class="empty-state" style="margin:auto; max-width:340px;">
        <h3>No messages in #${escapeHtml(state.chat.room)}</h3>
        <p>Start the conversation below — messages are persisted to MongoDB in real time.</p>
      </div>
    `;
    return;
  }

  const canModerate =
    state.user?.role === 'admin' || state.user?.role === 'moderator';

  box.innerHTML = state.chat.messages
    .map((msg) => {
      if (msg.system) {
        return `<div class="chat-system-pill">${escapeHtml(msg.text)}</div>`;
      }

      const senderId = msg.senderId || msg.sender;
      const isMine = senderId === state.user?.id;
      const msgId = msg.id || msg._id;

      return `
        <div class="msg-row ${isMine ? 'mine' : ''}" data-msg-id="${escapeHtml(msgId)}">
          <div class="avatar avatar-sm">${escapeHtml(getInitials(msg.senderName))}</div>
          <div class="msg-bubble-wrap">
            <div class="msg-meta">
              <span class="msg-sender">${escapeHtml(msg.senderName)}</span>
              <span class="${roleBadgeClass(msg.senderRole)}" style="font-size:10px; padding:1px 6px;">${escapeHtml(msg.senderRole)}</span>
              <span>${formatTime(msg.createdAt)}</span>
              ${
                canModerate && msgId
                  ? `<button type="button" class="msg-delete-btn" data-del-msg="${escapeHtml(msgId)}" title="Delete message">✕</button>`
                  : ''
              }
            </div>
            <div class="msg-bubble">${escapeHtml(msg.text)}</div>
          </div>
        </div>
      `;
    })
    .join('');

  box.querySelectorAll('[data-del-msg]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiRequest(`/api/chat/messages/${btn.dataset.delMsg}`, {
          method: 'DELETE',
        });
        state.chat.messages = state.chat.messages.filter(
          (m) => (m.id || m._id) !== btn.dataset.delMsg
        );
        renderChatMessages();
        showToast('Message removed by moderator.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  scrollChatToBottom();
}

function renderTypingBar() {
  const bar = el('typingIndicator');
  const names = Array.from(state.chat.typingUsers);
  if (names.length === 0) {
    bar.textContent = '';
    return;
  }
  bar.textContent =
    names.length === 1
      ? `${names[0]} is typing...`
      : `${names.join(', ')} are typing...`;
}

function updateChatUnreadBadge() {
  const badge = el('navChatUnread');
  if (state.chat.unread > 0) {
    badge.textContent = state.chat.unread;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

async function loadChatHistory(room) {
  state.chat.loading = true;
  renderChatMessages();

  try {
    const data = await apiRequest(
      `/api/chat/messages?room=${encodeURIComponent(room)}&limit=60`
    );
    state.chat.messages = data.messages || [];
  } catch (err) {
    showToast(err.message, 'error', 'Chat History Error');
  } finally {
    state.chat.loading = false;
    renderChatMessages();
  }
}

function switchChatRoom(roomName) {
  const clean = roomName.trim().toLowerCase().replace(/^#/, '');
  if (!clean) return;

  if (!state.chat.rooms.includes(clean)) {
    state.chat.rooms.push(clean);
  }

  state.chat.room = clean;
  state.chat.typingUsers.clear();
  el('activeRoomTitle').textContent = clean;
  el('chatMessageInput').placeholder = `Message #${clean} — press Enter to send...`;
  renderRoomsList();
  renderTypingBar();

  if (state.socket && state.socketConnected) {
    state.socket.emit('join_room', clean, () => {
      loadChatHistory(clean);
    });
  } else {
    loadChatHistory(clean);
  }
}

function connectSocket() {
  const token = getToken();
  if (!token) return;

  if (state.socket) {
    state.socket.disconnect();
  }

  const socket = io({ auth: { token } });
  state.socket = socket;

  socket.on('connect', () => {
    state.socketConnected = true;
    updateConnectionUI();
    renderTelemetry({ status: 'ok' });

    if (state.chat.room !== 'general') {
      socket.emit('join_room', state.chat.room);
    }
    loadChatHistory(state.chat.room);
  });

  socket.on('disconnect', () => {
    state.socketConnected = false;
    updateConnectionUI();
    renderTelemetry(null, 'Socket disconnected');
  });

  socket.on('connect_error', (err) => {
    state.socketConnected = false;
    updateConnectionUI();
    showToast(err.message, 'error', 'Socket Auth Error');
  });

  socket.on('room_users', (data) => {
    if (data.room === state.chat.room) {
      state.chat.members = data.users || [];
      renderRoomMembers();
    }
  });

  socket.on('user_joined', (data) => {
    if (data.room === state.chat.room && data.user?.id !== state.user?.id) {
      state.chat.messages.push({
        system: true,
        text: `${data.user.name} joined #${data.room}`,
      });
      renderChatMessages();
    }
  });

  socket.on('user_left', (data) => {
    if (data.room === state.chat.room && data.user?.id !== state.user?.id) {
      state.chat.messages.push({
        system: true,
        text: `${data.user.name} left #${data.room}`,
      });
      renderChatMessages();
    }
  });

  socket.on('receive_message', (msg) => {
    if (msg.room !== state.chat.room) return;
    state.chat.messages.push(msg);
    state.chat.typingUsers.delete(msg.senderName);
    renderTypingBar();
    renderChatMessages();

    if (state.activeView !== 'chat') {
      state.chat.unread += 1;
      updateChatUnreadBadge();
    }
  });

  socket.on('message_deleted', ({ id, room }) => {
    if (room === state.chat.room) {
      state.chat.messages = state.chat.messages.filter((m) => (m.id || m._id) !== id);
      renderChatMessages();
    }
  });

  socket.on('user_typing', ({ room, userName }) => {
    if (room === state.chat.room && userName) {
      state.chat.typingUsers.add(userName);
      renderTypingBar();
    }
  });

  socket.on('user_stop_typing', ({ room, userName }) => {
    if (room === state.chat.room && userName) {
      state.chat.typingUsers.delete(userName);
      renderTypingBar();
    }
  });

  socket.on('system_event', (entry) => {
    state.admin.events.unshift(entry);
    if (state.admin.events.length > 50) state.admin.events.pop();
    el('navEventsCount').textContent = state.admin.events.length;
    if (state.activeView === 'admin') {
      renderAdminEvents();
    }
  });
}

let typingTimeout = null;
function handleChatTyping() {
  if (!state.socket || !state.socketConnected) return;
  state.socket.emit('typing', state.chat.room);
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    state.socket?.emit('stop_typing', state.chat.room);
  }, 1200);
}

function handleSendMessage(e) {
  e.preventDefault();
  const input = el('chatMessageInput');
  const text = input.value.trim();
  if (!text) return;

  if (!state.socket || !state.socketConnected) {
    showToast('Socket is disconnected. Waiting to reconnect...', 'warning');
    return;
  }

  state.socket.emit('stop_typing', state.chat.room);
  state.socket.emit('send_message', { room: state.chat.room, text }, (ack) => {
    if (ack && !ack.success) {
      showToast(ack.message || 'Failed to send message', 'error');
    }
  });

  input.value = '';
  input.focus();
}

/* =========================================================
   ADMIN RBAC & EVENT STREAM
   ========================================================= */
async function loadAdminData() {
  if (!state.user) return;
  const tasks = [];

  if (state.user.role === 'admin') {
    state.admin.loadingUsers = true;
    renderAdminUsers();
    tasks.push(
      apiRequest('/api/admin/users')
        .then((data) => {
          state.admin.users = data.users || [];
        })
        .catch((err) => showToast(err.message, 'error', 'Users Load Error'))
        .finally(() => {
          state.admin.loadingUsers = false;
          renderAdminUsers();
        })
    );
  }

  if (state.user.role === 'admin' || state.user.role === 'moderator') {
    state.admin.loadingEvents = true;
    renderAdminEvents();
    tasks.push(
      apiRequest('/api/admin/events?limit=40')
        .then((data) => {
          state.admin.events = data.events || [];
          el('navEventsCount').textContent = state.admin.events.length;
        })
        .catch((err) => showToast(err.message, 'error', 'Event Log Error'))
        .finally(() => {
          state.admin.loadingEvents = false;
          renderAdminEvents();
        })
    );
  }

  await Promise.all(tasks);
}

function renderAdminUsers() {
  const container = el('adminUsersContainer');
  if (state.admin.loadingUsers) {
    container.innerHTML = '<div class="loading-state"><span class="spinner spinner-lg"></span><span>Loading users...</span></div>';
    return;
  }

  if (state.admin.users.length === 0) {
    container.innerHTML = '<div class="empty-state"><h3>No users found</h3></div>';
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>User</th>
            <th>Role</th>
            <th>Joined</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${state.admin.users
            .map((u) => {
              const isSelf = u.id === state.user?.id;
              return `
              <tr>
                <td>
                  <div style="font-weight:600;">${escapeHtml(u.name)} ${isSelf ? '<span class="muted">(You)</span>' : ''}</div>
                  <div class="muted" style="font-size:12px;">${escapeHtml(u.email)}</div>
                </td>
                <td>
                  <select class="select" style="padding:5px 8px; font-size:12px; min-width:110px;" data-role-select="${escapeHtml(u.id)}" ${isSelf ? 'disabled' : ''}>
                    <option value="user" ${u.role === 'user' ? 'selected' : ''}>user</option>
                    <option value="moderator" ${u.role === 'moderator' ? 'selected' : ''}>moderator</option>
                    <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option>
                  </select>
                </td>
                <td class="muted" style="font-size:12px;">${formatDateTime(u.createdAt)}</td>
                <td>
                  <button type="button" class="btn btn-danger btn-sm" data-del-user="${escapeHtml(u.id)}" ${isSelf ? 'disabled' : ''}>Delete</button>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('[data-role-select]').forEach((select) => {
    select.addEventListener('change', async () => {
      const userId = select.dataset.roleSelect;
      const newRole = select.value;
      try {
        await apiRequest(`/api/admin/users/${userId}/role`, {
          method: 'PATCH',
          body: JSON.stringify({ role: newRole }),
        });
        showToast(`Updated role to ${newRole}`, 'success');
        loadAdminData();
      } catch (err) {
        showToast(err.message, 'error');
        loadAdminData();
      }
    });
  });

  container.querySelectorAll('[data-del-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.admin.users.find((u) => u.id === btn.dataset.delUser);
      if (!target) return;
      openConfirmModal({
        title: 'Delete User Account',
        message: `Remove ${target.name} (${target.email}) and all of their notes?`,
        confirmLabel: 'Delete User',
        onConfirm: async () => {
          await apiRequest(`/api/admin/users/${target.id}`, { method: 'DELETE' });
          showToast('User deleted.', 'success');
          await loadAdminData();
        },
      });
    });
  });
}

function renderAdminEvents() {
  const container = el('adminEventsContainer');
  if (state.admin.loadingEvents) {
    container.innerHTML = '<div class="loading-state"><span class="spinner spinner-lg"></span><span>Loading events...</span></div>';
    return;
  }

  if (state.admin.events.length === 0) {
    container.innerHTML = '<div class="empty-state"><h3>No events recorded yet</h3><p>Actions across Auth, Notes, and Chat will stream here.</p></div>';
    return;
  }

  container.innerHTML = state.admin.events
    .map(
      (ev) => `
      <div class="event-item">
        <div class="event-item-head">
          <span class="badge badge-role-moderator mono">${escapeHtml(ev.event)}</span>
          <span class="muted" style="font-size:11px;">${formatTime(ev.timestamp)}</span>
        </div>
        <div class="mono muted" style="font-size:11.5px; word-break:break-all;">
          ${escapeHtml(JSON.stringify(ev.payload))}
        </div>
      </div>
    `
    )
    .join('');
}

/* =========================================================
   MOBILE SIDEBAR & BOOTSTRAP
   ========================================================= */
function openMobileSidebar() {
  el('sidebar').classList.add('open');
  el('sidebarOverlay').classList.add('open');
}

function closeMobileSidebar() {
  el('sidebar').classList.remove('open');
  el('sidebarOverlay').classList.remove('open');
}

async function enterWorkspace(user) {
  state.user = user;
  el('authScreen').classList.add('hidden');
  el('appShell').classList.remove('hidden');

  updateUserChrome();
  renderRoomsList();
  switchView('overview');
  connectSocket();

  await Promise.all([loadNotes(), checkServerHealth()]);
  if (user.role === 'admin' || user.role === 'moderator') {
    loadAdminData();
  }
}

function bindEvents() {
  // Auth tabs & password visibility
  el('tabLoginBtn').addEventListener('click', () => setAuthMode('login'));
  el('tabSignupBtn').addEventListener('click', () => setAuthMode('signup'));
  el('authForm').addEventListener('submit', handleAuthSubmit);
  el('authPassword').addEventListener('input', updatePasswordStrength);

  el('togglePasswordBtn').addEventListener('click', () => {
    const input = el('authPassword');
    const hidden = input.type === 'password';
    input.type = hidden ? 'text' : 'password';
    el('eyeIconOpen').classList.toggle('hidden', hidden);
    el('eyeIconClosed').classList.toggle('hidden', !hidden);
  });

  el('toggleRoleOptionsBtn').addEventListener('click', () => {
    el('roleOptionsBox').classList.toggle('hidden');
  });

  document.querySelectorAll('[data-demo-email]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAuthMode('login');
      el('authEmail').value = btn.dataset.demoEmail;
      el('authPassword').value = btn.dataset.demoPass;
      showToast(`Filled ${btn.textContent} credentials. Click Sign In.`, 'info');
    });
  });

  // Navigation & mobile drawer
  document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.goto));
  });

  el('openSidebarBtn').addEventListener('click', openMobileSidebar);
  el('closeSidebarBtn').addEventListener('click', closeMobileSidebar);
  el('sidebarOverlay').addEventListener('click', closeMobileSidebar);
  el('logoutBtn').addEventListener('click', () => logoutUser(true));

  // Overview quick actions
  el('quickNewNoteBtn').addEventListener('click', () => {
    switchView('notes');
    openNoteModal();
  });
  el('quickOpenChatBtn').addEventListener('click', () => switchView('chat'));
  el('refreshHealthBtn').addEventListener('click', checkServerHealth);

  // Notes actions
  let searchTimer = null;
  el('noteSearchInput').addEventListener('input', (e) => {
    state.noteFilters.search = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadNotes, 260);
  });

  el('pinnedFilterBtn').addEventListener('click', () => {
    state.noteFilters.pinnedOnly = !state.noteFilters.pinnedOnly;
    el('pinnedFilterBtn').classList.toggle('btn-primary', state.noteFilters.pinnedOnly);
    el('pinnedFilterBtn').classList.toggle('btn-secondary', !state.noteFilters.pinnedOnly);
    renderNotesSection();
  });

  el('adminScopeBtn').addEventListener('click', () => {
    state.noteFilters.scopeAll = !state.noteFilters.scopeAll;
    el('adminScopeBtn').textContent = state.noteFilters.scopeAll
      ? 'Scope: All Users'
      : 'Scope: My Notes';
    el('adminScopeBtn').classList.toggle('btn-primary', state.noteFilters.scopeAll);
    el('adminScopeBtn').classList.toggle('btn-secondary', !state.noteFilters.scopeAll);
    loadNotes();
  });

  el('refreshNotesBtn').addEventListener('click', loadNotes);
  el('newNoteBtn').addEventListener('click', () => openNoteModal());

  // Note Modal
  el('noteForm').addEventListener('submit', handleSaveNote);
  el('closeNoteModalBtn').addEventListener('click', closeNoteModal);
  el('cancelNoteModalBtn').addEventListener('click', closeNoteModal);

  // Confirm Modal
  el('acceptConfirmBtn').addEventListener('click', handleAcceptConfirm);
  el('closeConfirmBtn').addEventListener('click', closeConfirmModal);
  el('cancelConfirmBtn').addEventListener('click', closeConfirmModal);

  // Chat actions
  el('chatForm').addEventListener('submit', handleSendMessage);
  el('chatMessageInput').addEventListener('input', handleChatTyping);
  el('reloadChatBtn').addEventListener('click', () => loadChatHistory(state.chat.room));
  el('customRoomForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const room = el('customRoomInput').value.trim();
    if (room) {
      el('customRoomInput').value = '';
      switchChatRoom(room);
    }
  });

  // Admin actions
  el('refreshUsersBtn').addEventListener('click', loadAdminData);
  el('refreshEventsBtn').addEventListener('click', loadAdminData);

  // Online / offline network events
  window.addEventListener('online', () => {
    updateConnectionUI();
    showToast('Network connection restored.', 'success', 'Back Online');
    checkServerHealth();
  });
  window.addEventListener('offline', () => {
    updateConnectionUI();
    showToast('You appear to be offline.', 'warning', 'Connection Lost');
  });

  // Close modals with Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeNoteModal();
      closeConfirmModal();
    }
  });
}

async function init() {
  bindEvents();
  const existingToken = getToken();
  if (!existingToken) {
    setAuthMode('login');
    return;
  }

  try {
    const data = await apiRequest('/api/auth/me');
    await enterWorkspace(data.user);
  } catch {
    logoutUser(false);
  }
}

init();
