// Vercel Serverless Function for Article Analysis
// Handles Anthropic API calls with rate limiting

const RATE_LIMIT_WINDOW = 24 * 60 * 60 * 1000; // 24 hours
const MAX_REQUESTS_PER_USER = 3;
const MAX_DAILY_TOTAL = 500;

// In-memory storage (will reset on cold starts - that's okay for basic rate limiting)
const userRequests = new Map();
let dailyTotal = 0;
let dailyResetTime = Date.now() + RATE_LIMIT_WINDOW;

// Helper function to get client identifier (IP address)
function getClientId(req) {
  return req.headers['x-forwarded-for']?.split(',')[0] || 
         req.headers['x-real-ip'] || 
         'unknown';
}

// Check if user has exceeded rate limit
function isRateLimited(clientId) {
  const now = Date.now();
  
  // Reset daily counter if needed
  if (now > dailyResetTime) {
    dailyTotal = 0;
    dailyResetTime = now + RATE_LIMIT_WINDOW;
    userRequests.clear();
  }
  
  // Check daily total limit
  if (dailyTotal >= MAX_DAILY_TOTAL) {
    return { limited: true, reason: 'daily_total_exceeded', resetIn: dailyResetTime - now };
  }
  
  // Check user limit
  const userRecord = userRequests.get(clientId);
  if (!userRecord) {
    return { limited: false };
  }
  
  // Clean up old requests
  const recentRequests = userRecord.requests.filter(time => now - time < RATE_LIMIT_WINDOW);
  
  if (recentRequests.length >= MAX_REQUESTS_PER_USER) {
    const oldestRequest = Math.min(...recentRequests);
    const resetIn = RATE_LIMIT_WINDOW - (now - oldestRequest);
    return { limited: true, reason: 'user_limit_exceeded', resetIn, count: recentRequests.length };
  }
  
  return { limited: false };
}

// Record a request
function recordRequest(clientId) {
  const now = Date.now();
  const userRecord = userRequests.get(clientId) || { requests: [] };
  
  // Clean old requests and add new one
  userRecord.requests = userRecord.requests
    .filter(time => now - time < RATE_LIMIT_WINDOW)
    .concat(now);
  
  userRequests.set(clientId, userRecord);
  dailyTotal++;
}

export default async function handler(req, res) {
  // CORS headers
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');
  
  // Handle preflight
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }
  
  // Only allow POST
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  
  try {
    const clientId = getClientId(req);
    
    // Check rate limit
    const rateLimitCheck = isRateLimited(clientId);
    if (rateLimitCheck.limited) {
      const hoursUntilReset = Math.ceil(rateLimitCheck.resetIn / (1000 * 60 * 60));
      
      if (rateLimitCheck.reason === 'daily_total_exceeded') {
        return res.status(429).json({
          error: 'daily_limit_exceeded',
          message: 'Dagens gräns för analyser har nåtts. Försök igen imorgon.',
          message_en: 'Daily analysis limit reached. Please try again tomorrow.',
          resetIn: hoursUntilReset
        });
      } else {
        return res.status(429).json({
          error: 'user_limit_exceeded',
          message: `Du har använt alla dina ${MAX_REQUESTS_PER_USER} analyser idag. Försök igen om ${hoursUntilReset} timmar.`,
          message_en: `You have used all your ${MAX_REQUESTS_PER_USER} analyses today. Try again in ${hoursUntilReset} hours.`,
          resetIn: hoursUntilReset,
          remaining: 0
        });
      }
    }
    
    // Get request body
    const { articleInput, model, language } = req.body;
    
    if (!articleInput) {
      return res.status(400).json({ error: 'Missing article input' });
    }
    
    // Call Anthropic API
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'API key not configured' });
    }
    
    const selectedModel = model || 'claude-sonnet-4-20250514';
    
    const prompt = language === 'sv' 
      ? `Du analyserar en svensk politisk artikel för partiskhet, antaganden och faktakontroll. Var balanserad och pedagogisk, inte dömande.

Artikel (text eller URL):
${articleInput}

Svara ENDAST med följande JSON-struktur (ingen markdown, ingen förklaringstext):
{
  "politicalLean": "vänster/center-vänster/center/center-höger/höger/oklar",
  "leanConfidence": "låg/medel/hög",
  "biases": [
    {"type": "Typ av partiskhet", "description": "Kort förklaring", "example": "Citat eller referens"}
  ],
  "assumptions": [
    {"assumption": "Vad som antas", "explanation": "Varför detta är viktigt"}
  ],
  "factualClaims": [
    {"claim": "Påståendet", "status": "verifierat/overifierat/omtvistat", "note": "Kontext"}
  ],
  "languageAnalysis": {
    "emotionalLanguage": ["exempel ord/fraser"],
    "neutralAlternatives": ["hur det kunde formuleras neutralt"]
  },
  "perspective": "Vilket perspektiv skulle kunna se detta annorlunda och varför",
  "summary": "En mening som sammanfattar artikelns approach"
}`
      : `You are analyzing a political article for bias, assumptions, and factual accuracy. Be balanced and educational, not judgmental.

Article (text or URL):
${articleInput}

Respond ONLY with the following JSON structure (no markdown, no explanatory text):
{
  "politicalLean": "left/center-left/center/center-right/right/unclear",
  "leanConfidence": "low/medium/high",
  "biases": [
    {"type": "Type of bias", "description": "Brief explanation", "example": "Quote or reference"}
  ],
  "assumptions": [
    {"assumption": "What is assumed", "explanation": "Why this matters"}
  ],
  "factualClaims": [
    {"claim": "The claim", "status": "verified/unverified/disputed", "note": "Context"}
  ],
  "languageAnalysis": {
    "emotionalLanguage": ["example words/phrases"],
    "neutralAlternatives": ["how it could be phrased neutrally"]
  },
  "perspective": "What perspective might see this differently and why",
  "summary": "One sentence summarizing the article's approach"
}`;
    
    const anthropicResponse = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: selectedModel,
        max_tokens: 4000,
        messages: [
          {
            role: "user",
            content: prompt
          }
        ]
      })
    });
    
    if (!anthropicResponse.ok) {
      const errorText = await anthropicResponse.text();
      console.error('Anthropic API error:', errorText);
      return res.status(anthropicResponse.status).json({ 
        error: 'API request failed',
        details: errorText
      });
    }
    
    const data = await anthropicResponse.json();
    
    // Record successful request
    recordRequest(clientId);
    
    // Get remaining requests
    const userRecord = userRequests.get(clientId);
    const recentRequests = userRecord.requests.filter(time => Date.now() - time < RATE_LIMIT_WINDOW);
    const remaining = MAX_REQUESTS_PER_USER - recentRequests.length;
    
    // Return the analysis with rate limit info
    return res.status(200).json({
      analysis: data,
      rateLimit: {
        remaining,
        total: MAX_REQUESTS_PER_USER,
        resetIn: RATE_LIMIT_WINDOW
      }
    });
    
  } catch (error) {
    console.error('Error:', error);
    return res.status(500).json({ 
      error: 'Internal server error',
      message: error.message 
    });
  }
}
