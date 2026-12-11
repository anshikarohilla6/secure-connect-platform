const EventEmitter = require('events');

const MAX_EVENT_HISTORY = 100;

/**
 * Central application EventEmitter for event-driven architecture.
 * Decouples HTTP/Socket actions from logging, auditing, and notifications.
 */
class AppEventEmitter extends EventEmitter {
  constructor() {
    super();
    this.eventHistory = [];
    this.io = null;
  }

  /**
   * Attach the Socket.IO server instance so events can also push
   * real-time system notifications to connected clients.
   */
  attachSocketIO(io) {
    this.io = io;
  }

  /**
   * Record an event entry in memory (capped at MAX_EVENT_HISTORY)
   * and optionally notify connected admins/clients.
   */
  recordEvent(eventName, payload) {
    const entry = {
      event: eventName,
      payload,
      timestamp: new Date().toISOString(),
    };

    this.eventHistory.unshift(entry);
    if (this.eventHistory.length > MAX_EVENT_HISTORY) {
      this.eventHistory.pop();
    }

    console.log(`[EVENT] ${entry.timestamp} | ${eventName} |`, JSON.stringify(payload));

    if (this.io) {
      this.io.to('admins').emit('system_event', entry);
    }
  }

  getHistory(limit = 50) {
    return this.eventHistory.slice(0, limit);
  }
}

const appEvents = new AppEventEmitter();

// Register domain event listeners
appEvents.on('user:registered', (payload) => {
  appEvents.recordEvent('user:registered', payload);
});

appEvents.on('user:logged_in', (payload) => {
  appEvents.recordEvent('user:logged_in', payload);
});

appEvents.on('user:role_updated', (payload) => {
  appEvents.recordEvent('user:role_updated', payload);
});

appEvents.on('note:created', (payload) => {
  appEvents.recordEvent('note:created', payload);
});

appEvents.on('note:updated', (payload) => {
  appEvents.recordEvent('note:updated', payload);
});

appEvents.on('note:deleted', (payload) => {
  appEvents.recordEvent('note:deleted', payload);
});

appEvents.on('chat:message_sent', (payload) => {
  appEvents.recordEvent('chat:message_sent', payload);
});

module.exports = appEvents;
