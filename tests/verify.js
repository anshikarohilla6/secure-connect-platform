require('dotenv').config();

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { io: ioClient } = require('socket.io-client');

const app = require('../src/app');
const connectDB = require('../src/config/db');
const initializeChatSocket = require('../src/socket/chatSocket');
const { User } = require('../src/models/User');
const Note = require('../src/models/Note');
const Message = require('../src/models/Message');

async function request(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function runTests() {
  // Connect to an isolated test database so dev data isn't clobbered
  const baseMongo = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/secure_connect_lab4';
  process.env.MONGO_URI = `${baseMongo}_test`;

  await connectDB();
  await Promise.all([
    User.deleteMany({}),
    Note.deleteMany({}),
    Message.deleteMany({}),
  ]);

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, { cors: { origin: '*' } });
  initializeChatSocket(io);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[TEST] Running against ${baseUrl}`);

  try {
    // 1. Health Check
    const health = await request(baseUrl, '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.success, true);
    console.log('PASS: GET /api/health');

    // 2. Protected route rejects unauthenticated access (401)
    const unauthNotes = await request(baseUrl, '/api/notes');
    assert.strictEqual(unauthNotes.status, 401);
    console.log('PASS: Unauthenticated /api/notes returns 401');

    // 3. Privilege escalation prevention on signup (403)
    const badAdminSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Sneaky User',
        email: 'sneaky@example.com',
        password: 'Password123!',
        role: 'admin',
      }),
    });
    assert.strictEqual(badAdminSignup.status, 403);
    console.log('PASS: Signup blocks unverified admin role escalation (403)');

    // 4. Standard User Signup (201) + bcrypt verification
    const user1Signup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(user1Signup.status, 201);
    assert.ok(user1Signup.body.token);
    assert.strictEqual(user1Signup.body.user.role, 'user');
    assert.strictEqual(user1Signup.body.user.password, undefined);

    const dbAlice = await User.findOne({ email: 'alice@example.com' }).select('+password');
    assert.notStrictEqual(dbAlice.password, 'Password123!');
    assert.ok(dbAlice.password.startsWith('$2'));
    console.log('PASS: User signup hashes password with bcrypt & returns JWT');

    // 5. Duplicate Email Signup (409)
    const dupSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Alice Clone',
        email: 'alice@example.com',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(dupSignup.status, 409);
    console.log('PASS: Duplicate email signup returns 409');

    // 6. Login (200) & invalid password (401)
    const badLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'WrongPassword!',
      }),
    });
    assert.strictEqual(badLogin.status, 401);

    const aliceLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'Password123!',
      }),
    });
    assert.strictEqual(aliceLogin.status, 200);
    const aliceToken = aliceLogin.body.token;
    console.log('PASS: Login validates password and issues JWT');

    // 7. Second User & Admin Signup
    const bobSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Bob',
        email: 'bob@example.com',
        password: 'Password123!',
      }),
    });
    const bobToken = bobSignup.body.token;
    const bobId = bobSignup.body.user.id;

    const adminSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Admin',
        email: 'admin@example.com',
        password: 'AdminPassword123!',
        role: 'admin',
        adminSecret: process.env.ADMIN_REGISTRATION_SECRET,
      }),
    });
    assert.strictEqual(adminSignup.status, 201);
    const adminToken = adminSignup.body.token;
    console.log('PASS: Admin account created with valid adminSecret');

    // 8. Notes CRUD + Ownership Enforcement
    const createNoteRes = await request(baseUrl, '/api/notes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({
        title: 'Alice Secret Note',
        content: 'Top secret lab 4 notes',
        tags: ['lab4', 'jwt'],
        isPinned: true,
      }),
    });
    assert.strictEqual(createNoteRes.status, 201);
    const noteId = createNoteRes.body.note._id;

    const listAliceNotes = await request(baseUrl, '/api/notes?search=Secret', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(listAliceNotes.status, 200);
    assert.strictEqual(listAliceNotes.body.count, 1);

    // Bob cannot read or modify Alice's note (403)
    const bobReadAliceNote = await request(baseUrl, `/api/notes/${noteId}`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.strictEqual(bobReadAliceNote.status, 403);

    // Invalid ObjectId returns 400
    const badIdNote = await request(baseUrl, '/api/notes/invalid-id-123', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(badIdNote.status, 400);

    // Update Alice's note
    const updateNoteRes = await request(baseUrl, `/api/notes/${noteId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: JSON.stringify({ title: 'Alice Updated Note', isPinned: false }),
    });
    assert.strictEqual(updateNoteRes.status, 200);
    assert.strictEqual(updateNoteRes.body.note.title, 'Alice Updated Note');

    // Delete Alice's note
    const deleteNoteRes = await request(baseUrl, `/api/notes/${noteId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(deleteNoteRes.status, 200);
    console.log('PASS: Notes CRUD, search, ownership (403), and ObjectId validation (400)');

    // 9. RBAC Endpoints
    const userAdminAccess = await request(baseUrl, '/api/admin/users', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(userAdminAccess.status, 403);

    const adminUsersRes = await request(baseUrl, '/api/admin/users', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(adminUsersRes.status, 200);
    assert.strictEqual(adminUsersRes.body.count, 3);

    const promoteBobRes = await request(baseUrl, `/api/admin/users/${bobId}/role`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role: 'moderator' }),
    });
    assert.strictEqual(promoteBobRes.status, 200);
    assert.strictEqual(promoteBobRes.body.user.role, 'moderator');
    console.log('PASS: RBAC enforces 403 for user and allows admin role promotion');

    // 10. EventEmitter Audit Log Verification
    const eventsRes = await request(baseUrl, '/api/admin/events', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(eventsRes.status, 200);
    const eventNames = eventsRes.body.events.map((e) => e.event);
    assert.ok(eventNames.includes('user:registered'));
    assert.ok(eventNames.includes('user:logged_in'));
    assert.ok(eventNames.includes('note:created'));
    assert.ok(eventNames.includes('note:updated'));
    assert.ok(eventNames.includes('note:deleted'));
    assert.ok(eventNames.includes('user:role_updated'));
    console.log('PASS: EventEmitter recorded all lifecycle domain events');

    // 11. Socket.IO Authentication Rejection + Real-Time Chat
    await new Promise((resolve, reject) => {
      const badSocket = ioClient(baseUrl, { transports: ['websocket'] });
      badSocket.on('connect_error', (err) => {
        assert.ok(err.message.includes('Authentication error'));
        badSocket.close();
        resolve();
      });
      badSocket.on('connect', () => {
        badSocket.close();
        reject(new Error('Unauthenticated socket should not connect'));
      });
    });

    await new Promise((resolve, reject) => {
      const aliceSocket = ioClient(baseUrl, {
        auth: { token: aliceToken },
        transports: ['websocket'],
      });
      const bobSocket = ioClient(baseUrl, {
        auth: { token: bobToken },
        transports: ['websocket'],
      });

      let connected = 0;
      const onReady = () => {
        connected += 1;
        if (connected === 2) {
          aliceSocket.emit('send_message', {
            room: 'general',
            text: 'Hello Bob via Socket.IO!',
          });
        }
      };

      bobSocket.on('receive_message', (msg) => {
        try {
          assert.strictEqual(msg.senderName, 'Alice');
          assert.strictEqual(msg.text, 'Hello Bob via Socket.IO!');
          aliceSocket.close();
          bobSocket.close();
          resolve();
        } catch (err) {
          aliceSocket.close();
          bobSocket.close();
          reject(err);
        }
      });

      aliceSocket.on('connect', onReady);
      bobSocket.on('connect', onReady);
      aliceSocket.on('connect_error', reject);
      bobSocket.on('connect_error', reject);
    });

    const chatHistory = await request(baseUrl, '/api/chat/messages?room=general', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.strictEqual(chatHistory.status, 200);
    assert.strictEqual(chatHistory.body.count, 1);
    assert.strictEqual(chatHistory.body.messages[0].text, 'Hello Bob via Socket.IO!');
    console.log('PASS: Socket.IO JWT auth, real-time messaging, and MongoDB chat persistence');

    // 12. 404 Not Found handler
    const notFoundRes = await request(baseUrl, '/api/does-not-exist');
    assert.strictEqual(notFoundRes.status, 404);
    console.log('PASS: Unknown routes return 404 JSON');

    console.log('\nALL TESTS PASSED!');
  } finally {
    io.close();
    httpServer.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
