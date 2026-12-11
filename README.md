# Lab 4: Secure Connect & Communication Platform

A complete full-stack backend (with an interactive web client) built using **Node.js**, **Express.js**, **MongoDB**, **Mongoose**, **JWT**, **bcrypt**, **dotenv**, **Node.js EventEmitter**, and **Socket.IO**.

---

## Features Implemented

1. **User Signup & Login (`bcrypt` Password Hashing)**
   - Passwords are salted and hashed (`10` rounds) in the `User` Mongoose pre-save hook before storage.
   - Passwords are excluded from queries by default (`select: false`) and never returned in JSON responses.
   - Duplicate email registration is rejected with `409 Conflict`.

2. **JWT Authentication & Protected Routes**
   - `POST /api/auth/signup` and `POST /api/auth/login` return signed JWTs (`HS256`, configurable expiry via `JWT_EXPIRES_IN`).
   - `protect` middleware validates `Authorization: Bearer <token>` and attaches the authenticated user to `req.user`.

3. **Role-Based Access Control (RBAC)**
   - Supports three roles: `user`, `moderator`, `admin`.
   - Public signup defaults to `user` to prevent privilege escalation; elevated roles require `ADMIN_REGISTRATION_SECRET` at signup or promotion by an `admin` via `PATCH /api/admin/users/:id/role`.
   - `authorizeRoles(...roles)` middleware enforces role permissions (`403 Forbidden` when unauthorized).

4. **Secure Notes API (Full CRUD + Ownership)**
   - `POST /api/notes` — Create a note
   - `GET /api/notes` — List notes owned by the authenticated user (supports `?search=...`, `?tag=...`, and `?scope=all` for admins)
   - `GET /api/notes/:id` — Read single note (owner or admin only)
   - `PUT /api/notes/:id` — Update note (owner or admin only)
   - `DELETE /api/notes/:id` — Delete note (owner or admin only)

5. **Real-Time Chat with Socket.IO**
   - Socket.IO handshake middleware verifies JWT (`auth.token`, `Authorization` header, or query param) before accepting connections.
   - Supports joining/switching rooms (`join_room`), sending/receiving real-time messages (`send_message` / `receive_message`), typing indicators (`typing` / `stop_typing`), and online room member updates (`room_users`).
   - Chat messages are persisted to MongoDB (`Message` model) and retrievable via `GET /api/chat/messages?room=general`.

6. **Event-Driven Architecture (`EventEmitter`)**
   - Centralized `AppEventEmitter` (`src/events/appEvents.js`) emits and logs domain events:
     - `user:registered`, `user:logged_in`, `user:role_updated`
     - `note:created`, `note:updated`, `note:deleted`
     - `chat:message_sent`
   - Recent events are retained in an audit buffer (`GET /api/admin/events` for `admin` and `moderator`) and pushed to connected admins/moderators over the `admins` Socket.IO room.

7. **Error Handling & Environment Configuration**
   - Centralized `notFound` (404) and `errorHandler` middleware normalizing Mongoose `CastError`, `ValidationError`, duplicate keys (`11000`), and JWT errors (`JsonWebTokenError`, `TokenExpiredError`).
   - Environment variables managed via `.env` and documented in `.env.example`.

---

## Project Structure

```text
secure-connect-platform/
├── .env
├── .env.example
├── .gitignore
├── package.json
├── README.md
├── server.js
├── public/
│   └── index.html
├── src/
│   ├── app.js
│   ├── config/
│   │   └── db.js
│   ├── controllers/
│   │   ├── adminController.js
│   │   ├── authController.js
│   │   ├── chatController.js
│   │   └── noteController.js
│   ├── events/
│   │   └── appEvents.js
│   ├── middleware/
│   │   ├── authMiddleware.js
│   │   ├── errorMiddleware.js
│   │   └── roleMiddleware.js
│   ├── models/
│   │   ├── Message.js
│   │   ├── Note.js
│   │   └── User.js
│   ├── routes/
│   │   ├── adminRoutes.js
│   │   ├── authRoutes.js
│   │   ├── chatRoutes.js
│   │   └── noteRoutes.js
│   ├── socket/
│   │   └── chatSocket.js
│   └── utils/
│       ├── AppError.js
│       ├── asyncHandler.js
│       ├── jwt.js
│       └── seed.js
└── tests/
    └── verify.js
```

---

## Setup Instructions

### 1. Prerequisites
- **Node.js** v18+ (tested on Node.js v24)
- **MongoDB** running locally (`mongodb://127.0.0.1:27017`) or a MongoDB Atlas URI

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and set secure values:
```bash
cp .env.example .env
```

`.env` fields:
```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/secure_connect_lab4
JWT_SECRET=replace_with_a_strong_random_secret_at_least_32_chars
JWT_EXPIRES_IN=1d
ADMIN_REGISTRATION_SECRET=lab4_admin_setup_key
CORS_ORIGIN=*
```

### 4. Start MongoDB (if running locally)
Make sure `mongod` is running on port `27017`. On Windows, if not installed as a service, you can run:
```powershell
mkdir data\db -Force
mongod --dbpath .\data\db --bind_ip 127.0.0.1 --port 27017
```

### 5. (Optional) Seed Demo Users
Creates one `admin`, one `moderator`, and one `user` account:
```bash
npm run seed
```

### 6. Run the Server
```bash
npm start
# or for development auto-reload:
npm run dev
```

Open **http://localhost:5000** in your browser to use the interactive Auth, Notes, and Real-Time Chat test UI.

### 7. Run Automated End-to-End Verification
```bash
npm run test:api
```

---

## Postman API Examples

Set a Postman environment variable:
- `baseUrl` = `http://localhost:5000`
- `token` = JWT returned from Signup or Login

### 1. Health Check
- **GET** `{{baseUrl}}/api/health`

### 2. User Signup
- **POST** `{{baseUrl}}/api/auth/signup`
- **Headers:** `Content-Type: application/json`
- **Body (raw JSON):**
```json
{
  "name": "Alice Johnson",
  "email": "alice@example.com",
  "password": "Password123!"
}
```
> To register an admin/moderator during lab testing, include `"role": "admin"` and `"adminSecret": "lab4_admin_setup_key"` (matching `ADMIN_REGISTRATION_SECRET` in `.env`).

### 3. User Login
- **POST** `{{baseUrl}}/api/auth/login`
- **Headers:** `Content-Type: application/json`
- **Body (raw JSON):**
```json
{
  "email": "alice@example.com",
  "password": "Password123!"
}
```
Copy `token` from the response into Postman's `token` variable.

### 4. Get Current Profile (Protected)
- **GET** `{{baseUrl}}/api/auth/me`
- **Headers:** `Authorization: Bearer {{token}}`

### 5. Create a Secure Note
- **POST** `{{baseUrl}}/api/notes`
- **Headers:**
  - `Authorization: Bearer {{token}}`
  - `Content-Type: application/json`
- **Body (raw JSON):**
```json
{
  "title": "Lab 4 Security Checklist",
  "content": "Verify bcrypt hashing, JWT middleware, and RBAC guards.",
  "tags": ["lab4", "security"],
  "isPinned": true
}
```

### 6. Get All Notes (with optional search/tag filters)
- **GET** `{{baseUrl}}/api/notes`
- **GET** `{{baseUrl}}/api/notes?search=Security&tag=lab4`
- **Headers:** `Authorization: Bearer {{token}}`

### 7. Get Single Note by ID
- **GET** `{{baseUrl}}/api/notes/<NOTE_ID>`
- **Headers:** `Authorization: Bearer {{token}}`

### 8. Update Note
- **PUT** `{{baseUrl}}/api/notes/<NOTE_ID>`
- **Headers:**
  - `Authorization: Bearer {{token}}`
  - `Content-Type: application/json`
- **Body (raw JSON):**
```json
{
  "title": "Lab 4 Security Checklist (Updated)",
  "content": "All tests verified.",
  "isPinned": false
}
```

### 9. Delete Note
- **DELETE** `{{baseUrl}}/api/notes/<NOTE_ID>`
- **Headers:** `Authorization: Bearer {{token}}`

### 10. RBAC Admin Endpoints
- **List all users (`admin` only):**
  - **GET** `{{baseUrl}}/api/admin/users`
  - **Headers:** `Authorization: Bearer <ADMIN_TOKEN>`
- **Update user role (`admin` only):**
  - **PATCH** `{{baseUrl}}/api/admin/users/<USER_ID>/role`
  - **Headers:** `Authorization: Bearer <ADMIN_TOKEN>`, `Content-Type: application/json`
  - **Body:**
    ```json
    { "role": "moderator" }
    ```
- **View EventEmitter audit logs (`admin` or `moderator`):**
  - **GET** `{{baseUrl}}/api/admin/events`
  - **Headers:** `Authorization: Bearer <ADMIN_OR_MOD_TOKEN>`

### 11. Chat History & Moderation
- **Get room messages (any authenticated user):**
  - **GET** `{{baseUrl}}/api/chat/messages?room=general&limit=50`
  - **Headers:** `Authorization: Bearer {{token}}`
- **Delete message (`admin` or `moderator`):**
  - **DELETE** `{{baseUrl}}/api/chat/messages/<MESSAGE_ID>`
  - **Headers:** `Authorization: Bearer <ADMIN_OR_MOD_TOKEN>`

### 12. Testing Socket.IO in Postman
1. Create a new **Socket.IO** request in Postman pointing to `http://localhost:5000`.
2. In **Headers**, add `Authorization: Bearer <YOUR_JWT_TOKEN>` (or pass token in Socket.IO handshake auth `{ "token": "<YOUR_JWT_TOKEN>" }`).
3. Click **Connect**.
4. Listen to events: `receive_message`, `room_users`, `user_joined`, `user_left`, `system_event` (admins/moderators).
5. Emit event `send_message` with payload:
```json
{
  "room": "general",
  "text": "Hello from Postman Socket.IO!"
}
```
