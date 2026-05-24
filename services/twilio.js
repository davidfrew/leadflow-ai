require('dotenv').config();

const twilioLib = require('twilio');

// Log env var status when the module first loads — visible in Railway logs at startup.
// We show ✓ or ✗ but never print the actual secret values.
console.log('[Twilio Init] TWILIO_ACCOUNT_SID :', process.env.TWILIO_ACCOUNT_SID  ? '✓ set' : '✗ MISSING');
console.log('[Twilio Init] TWILIO_AUTH_TOKEN  :', process.env.TWILIO_AUTH_TOKEN   ? '✓ set' : '✗ MISSING');
console.log('[Twilio Init] TWILIO_PHONE_NUMBER:', process.env.TWILIO_PHONE_NUMBER  || '✗ MISSING');

// Credentials are read INSIDE the function, not at module load time.
// This guarantees Railway env vars are always picked up, even if the module
// was cached before the vars were fully available.
async function sendSms(to, message) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken  = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;

  console.log('[SMS Out Attempt] To:', to, '| From:', fromNumber, '| Preview:', message.slice(0, 80));

  // If any credential is missing, log exactly which one and bail out
  if (!accountSid || !authToken || !fromNumber) {
    console.warn('[SMS Out Skipped] Missing credentials —',
      'SID:', !!accountSid,
      '| Token:', !!authToken,
      '| From number:', !!fromNumber
    );
    console.warn('[SMS Out Skipped] Add missing env vars in Railway → Variables tab, then redeploy.');
    return;
  }

  try {
    // Client is created fresh each call so it always uses the latest env vars
    const client = twilioLib(accountSid, authToken);
    const result = await client.messages.create({ body: message, from: fromNumber, to });
    console.log('[SMS Out Success] SID:', result.sid, '| To:', to, '| Status:', result.status);
  } catch (err) {
    console.error('[SMS Out Failure] Could not send to', to);
    console.error('[SMS Out Failure] Twilio error code :', err.code);
    console.error('[SMS Out Failure] Twilio error msg  :', err.message);
    if (err.moreInfo) console.error('[SMS Out Failure] More info:', err.moreInfo);
    throw err; // re-throw so the webhook can log it and store a fallback message
  }
}

module.exports = { sendSms };
