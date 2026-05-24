require('dotenv').config(); // only active locally — Railway injects env vars directly
const express = require('express');
const path    = require('path');
const { sendSms } = require('./services/twilio');
const { getAiReply } = require('./services/ai');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true })); // parses HTML form submissions
app.use(express.static(path.join(__dirname, 'public')));

// ─── STARTUP ENV CHECK ────────────────────────────────────────────────────────
// Runs once when the server starts. Check Railway → Variables if any show ✗.
console.log('[Startup] Checking environment variables:');
console.log('  TWILIO_ACCOUNT_SID :', process.env.TWILIO_ACCOUNT_SID  ? '✓ set' : '✗ MISSING');
console.log('  TWILIO_AUTH_TOKEN  :', process.env.TWILIO_AUTH_TOKEN   ? '✓ set' : '✗ MISSING');
console.log('  TWILIO_PHONE_NUMBER:', process.env.TWILIO_PHONE_NUMBER  || '✗ MISSING');
console.log('  ANTHROPIC_API_KEY  :', process.env.ANTHROPIC_API_KEY   ? '✓ set' : '✗ MISSING');

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

// leads — stores raw call/quote webhook events (existing behaviour, unchanged)
const leads = [];

// conversations — stores real SMS leads in the same format the dashboard expects.
// When a real customer texts the Twilio number, their conversation goes here.
const conversations = [];

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function nowTime() {
  return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

// Guess how urgent a message is based on the words it contains.
function detectUrgency(text, fallback = 'medium') {
  const t = text.toLowerCase();
  if (/emergency|urgent|flood|gas leak|burst|fire|danger|immediately|asap|right now/.test(t)) return 'emergency';
  if (/broken|not working|no heating|no hot water|leaking|repair|fix|help/.test(t)) return 'hot';
  if (/quote|estimate|looking for|interest|enquir|thinking about/.test(t)) return 'low';
  return fallback;
}

// Guess the job type from the message text.
function detectJobType(text) {
  const t = text.toLowerCase();
  if (/roof|tile|felt|ridge/.test(t))            return 'Roofing';
  if (/boiler|heating|radiator|hot water/.test(t)) return 'Boiler Repair';
  if (/plumb|pipe|drain|toilet|tap|sink/.test(t)) return 'Plumbing';
  if (/electric|socket|fuse|wire|power/.test(t)) return 'Electrical';
  if (/drive|pav|tarmac|concrete/.test(t))       return 'Driveway';
  if (/bathroom|shower|bath|wetroom/.test(t))    return 'Bathroom';
  if (/garden|landscape|lawn|patio|decking/.test(t)) return 'Landscaping';
  if (/gas/.test(t))                             return 'Gas Safety';
  return 'General Enquiry';
}

// Build a new lead object in dashboard-compatible format.
function createConversation(phone, firstMessage) {
  const urgency = detectUrgency(firstMessage);
  const type    = detectJobType(firstMessage);
  return {
    id:        Date.now(),
    phone,
    name:      phone,                          // show phone number until we learn their name
    initials:  phone.slice(-2).toUpperCase(), // last 2 digits as avatar initials
    urgency,
    type,
    preview:   firstMessage,
    time:      'Just now',
    score:     50,
    jobValue:  'TBC',
    sentiment: urgency === 'emergency' ? '🔴 Urgent' : '🟡 Unknown',
    replyCount: 0,
    isReal:    true,                           // tells dashboard this is a live lead, not demo
    messages:  [],
    action: {
      icon:  '📱',
      title: 'Real inbound SMS lead',
      sub:   'AI is handling this conversation automatically',
    },
  };
}


app.get('/', (req, res) => {
  res.json({ message: 'LeadFlow AI — live' });
});

// Health check — open this URL to instantly verify all env vars are set on Railway.
// Shows ✓/✗ but never exposes the actual secret values.
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    env: {
      TWILIO_ACCOUNT_SID:  process.env.TWILIO_ACCOUNT_SID  ? '✓ set' : '✗ MISSING',
      TWILIO_AUTH_TOKEN:   process.env.TWILIO_AUTH_TOKEN   ? '✓ set' : '✗ MISSING',
      TWILIO_PHONE_NUMBER: process.env.TWILIO_PHONE_NUMBER  || '✗ MISSING',
      ANTHROPIC_API_KEY:   process.env.ANTHROPIC_API_KEY   ? '✓ set' : '✗ MISSING',
    },
  });
});

// req.body is the data sent by whoever made the POST request.
// When a call comes in, the calling service (e.g. Twilio) sends a payload —
// req.body lets us read the fields inside that payload as plain JavaScript values.
app.post('/webhook/call', (req, res) => {
  const { From, CallStatus } = req.body;

  console.log('Incoming call webhook:');
  console.log('  From:', From);
  console.log('  CallStatus:', CallStatus);

  leads.push({
    phone: From,
    status: CallStatus,
    time: new Date().toISOString(),
  });

  sendSms(From, "Sorry we missed your call. What can we help with today?");

  res.json({ success: true });
});

app.get('/quote', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Get a Free Quote</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #f4f6f9;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }

    .card {
      background: #fff;
      border-radius: 12px;
      box-shadow: 0 4px 24px rgba(0,0,0,0.08);
      padding: 40px 36px;
      width: 100%;
      max-width: 480px;
    }

    h1 {
      font-size: 1.6rem;
      color: #111;
      margin-bottom: 6px;
    }

    p.subtitle {
      color: #666;
      font-size: 0.95rem;
      margin-bottom: 28px;
    }

    label {
      display: block;
      font-size: 0.85rem;
      font-weight: 600;
      color: #333;
      margin-bottom: 6px;
    }

    input, textarea {
      width: 100%;
      padding: 12px 14px;
      border: 1.5px solid #ddd;
      border-radius: 8px;
      font-size: 1rem;
      color: #111;
      background: #fafafa;
      transition: border-color 0.2s;
      margin-bottom: 20px;
    }

    input:focus, textarea:focus {
      outline: none;
      border-color: #4f46e5;
      background: #fff;
    }

    textarea {
      height: 110px;
      resize: vertical;
    }

    button {
      width: 100%;
      padding: 14px;
      background: #4f46e5;
      color: #fff;
      border: none;
      border-radius: 8px;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.2s;
    }

    button:hover { background: #4338ca; }

    @media (max-width: 480px) {
      .card { padding: 28px 20px; }
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>Get a Free Quote</h1>
    <p class="subtitle">Fill in your details and we'll get back to you shortly.</p>

    <form action="/webhook/quote" method="POST">
      <label for="name">Full Name</label>
      <input type="text" id="name" name="name" placeholder="Jane Smith" required />

      <label for="phone">Phone Number</label>
      <input type="tel" id="phone" name="phone" placeholder="+44 7700 900000" required />

      <label for="postcode">Postcode</label>
      <input type="text" id="postcode" name="postcode" placeholder="SW1A 1AA" required />

      <label for="message">Job Description</label>
      <textarea id="message" name="message" placeholder="Briefly describe what you need..." required></textarea>

      <button type="submit">Send Quote Request</button>
    </form>
  </div>
</body>
</html>`);
});

app.post('/webhook/quote', (req, res) => {
  const { name, phone, postcode, message } = req.body;

  console.log('Incoming quote request:');
  console.log('  Name:', name);
  console.log('  Phone:', phone);
  console.log('  Postcode:', postcode);
  console.log('  Message:', message);

  leads.push({
    type: 'quote',
    name,
    phone,
    postcode,
    message,
    time: new Date().toISOString(),
  });

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Quote Received</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #f4f6f9;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }

    .card {
      background: #fff;
      border-radius: 12px;
      box-shadow: 0 4px 24px rgba(0,0,0,0.08);
      padding: 40px 36px;
      width: 100%;
      max-width: 480px;
      text-align: center;
    }

    .icon { font-size: 3rem; margin-bottom: 16px; }

    h1 { font-size: 1.5rem; color: #111; margin-bottom: 10px; }

    p { color: #666; font-size: 0.95rem; margin-bottom: 28px; }

    a {
      display: inline-block;
      padding: 12px 28px;
      background: #4f46e5;
      color: #fff;
      border-radius: 8px;
      text-decoration: none;
      font-weight: 600;
      font-size: 0.95rem;
    }

    a:hover { background: #4338ca; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">&#10003;</div>
    <h1>Quote request received successfully</h1>
    <p>Thanks ${name}, we'll be in touch at ${phone} shortly.</p>
    <a href="/quote">Submit another request</a>
  </div>
</body>
</html>`);
});

// ─── INBOUND SMS WEBHOOK ──────────────────────────────────────────────────────
// Twilio calls this every time a customer replies to your Twilio number.
// We respond with empty XML immediately so Twilio doesn't time out,
// then process and reply asynchronously.
app.post('/webhook/sms', async (req, res) => {
  const { From, To, Body, MessageStatus, SmsStatus } = req.body;

  console.log('[SMS Webhook] From:', From, '| To:', To, '| Body:', Body, '| Status:', MessageStatus || SmsStatus || 'none');

  // Always respond to Twilio immediately
  res.set('Content-Type', 'text/xml');
  res.send('<Response/>');

  // Twilio fires delivery status callbacks to this same URL (sent/delivered/failed).
  // Those have no Body — ignore them or we'd process our own outgoing messages as new leads.
  if (!Body || !Body.trim()) {
    console.log('[SMS Webhook] Ignoring — no message body (delivery status callback)');
    return;
  }

  // Safety guard: never reply to our own Twilio number
  if (From === process.env.TWILIO_PHONE_NUMBER) {
    console.log('[SMS Webhook] Ignoring — message is from our own Twilio number');
    return;
  }

  const customerPhone = From;
  console.log('[SMS In] Customer:', customerPhone, '| Message:', Body);

  // Find an existing conversation for this customer, or create a new one
  let convo = conversations.find(c => c.phone === customerPhone);
  if (!convo) {
    convo = createConversation(customerPhone, Body);
    conversations.unshift(convo);
    console.log('[New Lead] Created for', customerPhone, '| Type:', convo.type);
  }

  // Append the customer's message
  convo.messages.push({ role: 'customer', text: Body, time: nowTime() });
  convo.preview = Body;
  convo.time    = 'Just now';
  convo.urgency = detectUrgency(Body, convo.urgency);
  convo.score   = Math.min(95, convo.score + 5);

  // Stage 1: Generate AI reply
  let aiText;
  try {
    console.log('[AI Request] Sending', convo.messages.length, 'messages to Claude for', customerPhone);
    aiText = await getAiReply(convo.messages);
    console.log('[AI Response] Received for', customerPhone, '| Preview:', aiText.slice(0, 80));
  } catch (aiErr) {
    console.error('[AI Request Failed]', aiErr.message);
    aiText = "Thanks for getting in touch — our team will call you back shortly.";
    console.log('[AI Request] Using fallback message instead');
  }

  // Stage 2: Store AI reply in conversation
  convo.messages.push({ role: 'ai', text: aiText, time: nowTime() });

  // Stage 3: Send SMS to customer
  try {
    await sendSms(customerPhone, aiText);
  } catch (smsErr) {
    // sendSms already logs the full Twilio error — just note it here
    console.error('[SMS Out Failure] Failed to deliver reply to', customerPhone, '—', smsErr.message);
  }
});

// Returns real SMS conversations to the dashboard for live polling.
app.get('/api/leads', (req, res) => {
  res.json(conversations);
});

// The dashboard calls this when a user clicks "Simulate AI Reply".
// It receives the conversation history and returns a real Claude-generated response.
app.post('/api/ai-reply', async (req, res) => {
  const { messages } = req.body;
  console.log('[AI Reply] Generating response for', messages.length, 'messages');
  try {
    const reply = await getAiReply(messages);
    console.log('[AI Reply] Done');
    res.json({ reply });
  } catch (err) {
    console.error('[AI Reply Error]', err.message);
    // Return a safe fallback so the dashboard never breaks
    res.status(500).json({
      error: 'AI unavailable',
      fallback: "Thank you for that — our team will be in touch with you very shortly.",
    });
  }
});

app.get('/leads', (req, res) => {
  res.json(leads);
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
