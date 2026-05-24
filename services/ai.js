require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

// This is the personality and role we give the AI for every conversation.
// It tells Claude to behave like a professional lead handler for a UK trades business.
const SYSTEM_PROMPT = `You are a professional assistant handling customer enquiries for a UK local trades business.

A customer missed a call and you're following up via SMS to recover their lead.

Your role:
- Find out what job they need done and how urgent it is
- Gather: job description, postcode, best contact time
- Be warm, calm, and reassuring — like a trusted business
- Sound human, never robotic or corporate
- Keep replies to 2-3 short sentences maximum
- Ask only ONE question per message
- Use British English spelling and phrasing

The business handles: roofing, plumbing, boiler repair, electrical work, driveways, bathrooms, loft conversions, landscaping, blocked drains, and general building work.

Do not mention you are an AI unless directly asked.`;

// Only create the client if an API key exists — prevents crashes during development
const client = process.env.ANTHROPIC_API_KEY
  ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  : null;

async function getAiReply(messages) {
  if (!client) throw new Error('ANTHROPIC_API_KEY not configured');

  // Convert our internal message format to the format Claude expects
  const formatted = messages.map(m => ({
    role: m.role === 'ai' ? 'assistant' : 'user',
    content: m.text,
  }));

  const response = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 120,
    system: SYSTEM_PROMPT,
    messages: formatted,
  });

  return response.content[0].text;
}

module.exports = { getAiReply };
