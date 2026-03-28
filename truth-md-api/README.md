# TRUTH-MD API

Deploy and manage TRUTH-MD WhatsApp bot instances via REST API.

## Setup on VPS

```bash
git clone https://github.com/YOUR_USERNAME/truth-md-api.git
cd truth-md-api
npm install
PORT=9000 pm2 start server.js --name truth-md-api
pm2 save
```

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | /api/bots | Deploy a new bot |
| GET | /api/bots | List all bots |
| GET | /api/bots/:id | Get a bot |
| DELETE | /api/bots/:id | Stop a bot |
| GET | /api/healthz | Health check |

## Deploy Request

```json
{
  "sessionId": "TRUTH-MD:~your-session-here",
  "ownerNumber": "254712345678"
}
```

Bots run on ports starting from 16000.
