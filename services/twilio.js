// Twilio is a service that lets your app send real SMS messages to any phone number.
// Instead of writing the low-level HTTP calls yourself, the Twilio SDK handles it for you.

// Environment variables are settings stored outside your code — in a .env file or on the server.
// This keeps secrets like passwords and API keys out of your codebase.
require('dotenv').config();

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const fromNumber = process.env.TWILIO_PHONE_NUMBER;

// Check whether real Twilio credentials have been provided.
// If any are missing, the app runs in demo mode — SMS are logged instead of sent.
const isConfigured = accountSid && authToken && fromNumber;

// We only initialise the Twilio client when credentials exist.
// Calling twilio() without valid credentials would throw an error.
const client = isConfigured ? require('twilio')(accountSid, authToken) : null;

// Services are separated into their own folder so each file has one job.
// index.js handles routes; services/twilio.js handles SMS. Easier to maintain and swap out later.
async function sendSms(to, message) {
  if (!isConfigured) {
    console.log('[SMS - DEMO MODE] To:', to, '| Message:', message);
    return;
  }

  try {
    const result = await client.messages.create({
      body: message,
      from: fromNumber,
      to,
    });
    console.log('[SMS - SENT] To:', to, '| SID:', result.sid);
  } catch (err) {
    console.error('[SMS - ERROR] Failed to send to', to, '|', err.message);
  }
}

module.exports = { sendSms };
