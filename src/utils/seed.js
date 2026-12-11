require('dotenv').config();

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { User } = require('../models/User');

async function seedUsers() {
  await connectDB();

  const demoAccounts = [
    {
      name: 'Platform Admin',
      email: 'admin@secureconnect.local',
      password: 'AdminPassword123!',
      role: 'admin',
    },
    {
      name: 'Room Moderator',
      email: 'moderator@secureconnect.local',
      password: 'ModPassword123!',
      role: 'moderator',
    },
    {
      name: 'Standard User',
      email: 'user@secureconnect.local',
      password: 'UserPassword123!',
      role: 'user',
    },
  ];

  for (const account of demoAccounts) {
    const exists = await User.findOne({ email: account.email });
    if (!exists) {
      await User.create(account);
      console.log(`[SEED] Created ${account.role}: ${account.email}`);
    } else {
      console.log(`[SEED] Already exists: ${account.email}`);
    }
  }

  await mongoose.disconnect();
  console.log('[SEED] Done.');
}

seedUsers().catch((err) => {
  console.error('[SEED ERROR]', err.message);
  process.exit(1);
});
