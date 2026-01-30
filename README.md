# Val2026 Backend - Vercel Deployment

Backend för Val2026 artikelanalysator med rate limiting och säker API-hantering.

## Features

- ✅ Säker Anthropic API-hantering
- ✅ Rate limiting: 3 analyser per användare per dag
- ✅ Daglig total-gräns: 500 analyser
- ✅ CORS-stöd för GitHub Pages
- ✅ Error handling

## Deployment Instructions

### 1. Skapa Vercel-konto
1. Gå till https://vercel.com
2. Klicka "Sign Up"
3. Använd GitHub för att logga in

### 2. Installera Vercel CLI (Valfritt för lokal testning)
```bash
npm install -g vercel
```

### 3. Deploy Backend

#### Alternativ A: Via Vercel Dashboard (Enklast)
1. Gå till https://vercel.com/new
2. Välj "Import Git Repository" ELLER "Upload Folder"
3. Om du uploadar folder:
   - Zippa denna mapp (vercel-backend)
   - Dra zip-filen till Vercel
4. Vercel detekterar automatiskt konfigurationen
5. Klicka "Deploy"

#### Alternativ B: Via CLI
```bash
cd vercel-backend
vercel
```

### 4. Lägg Till Environment Variable
1. Efter deploy, gå till ditt projekt på Vercel
2. Klicka "Settings" → "Environment Variables"
3. Lägg till:
   - **Name:** `ANTHROPIC_API_KEY`
   - **Value:** Din Anthropic API-nyckel (från console.anthropic.com)
   - **Environment:** Production
4. Klicka "Save"
5. Gå till "Deployments" → Klicka "..." på senaste → "Redeploy"

### 5. Testa Backend
Din backend URL blir något som:
```
https://val2026-backend.vercel.app
```

Testa med curl:
```bash
curl -X POST https://val2026-backend.vercel.app/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"articleInput":"Test artikel","language":"sv"}'
```

### 6. Uppdatera Frontend
I din `index.html`, byt ut API URL från:
```javascript
const response = await fetch("https://api.anthropic.com/v1/messages", {
```

Till:
```javascript
const response = await fetch("https://val2026-backend.vercel.app/api/analyze", {
```

## Rate Limiting

- **Per användare:** 3 analyser per 24 timmar
- **Totalt dagligen:** 500 analyser
- **Identifiering:** Baserat på IP-adress

När gränsen nås får användaren:
```json
{
  "error": "user_limit_exceeded",
  "message": "Du har använt alla dina 3 analyser idag...",
  "resetIn": 18
}
```

## Kostnadskontroll

- Vercel: Gratis (up to 100GB bandwidth, 100 serverless invocations per day)
- Anthropic API: ~$3 per 1000 analyser
- Med rate limiting: Max ~$50/månad vid 500 analyser/dag

## Felsökning

### "API key not configured"
→ Lägg till ANTHROPIC_API_KEY i Vercel environment variables

### "CORS error"
→ Backend har redan CORS headers, men kontrollera att du anropar rätt URL

### "Rate limit exceeded"
→ Funkar som det ska! Vänta 24 timmar eller justera gränserna i `api/analyze.js`

## Support

Om något inte fungerar, kontakta Claude eller kolla Vercel logs:
```bash
vercel logs
```
