# Veritas English — Production Deployment Guide

Veritas English uses a **split architecture**:
- **Frontend (`frontend/`)**: Static React + Vite SPA deployed to **Vercel**.
- **Backend (`backend/`)**: Persistent **Python FastAPI + Uvicorn** service (with FFmpeg, Faster-Whisper, and librosa) deployed to a container/VM host (e.g., Railway, Render, Fly.io, or a Linux VPS).

> **Why the backend is not on Vercel Serverless:** Audio transcoding (`ffmpeg`), `faster-whisper` speech recognition, and `librosa` acoustic analysis require persistent process memory, binary tools (`ffmpeg`), and longer execution windows than serverless functions support.

---

## A. Vercel Frontend Deployment (Frontend Only)

1. Import the GitHub repository into **Vercel**.
2. Set **Root Directory** to `frontend` *(recommended so Vercel never scans `backend/`)*:
   - Framework Preset: `Vite`
   - Install Command: `npm install`
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - *(Note: Root `.vercelignore` and `vercel.json` also exclude `backend/` and `backend/.venv/` as a safety net if Root Directory is left at `.`.)*
3. Add Environment Variable in **Vercel → Project Settings → Environment Variables**:
   - `VITE_API_BASE_URL` = `https://YOUR-BACKEND-DOMAIN` *(no trailing slash)*
   - **Never** add `EXTERNAL_AI_API_KEY` or any secret to `VITE_*` variables.
4. Redeploy after setting `VITE_API_BASE_URL` (Vite bakes `VITE_*` variables into the bundle at build time).

---

## B. Python Backend Deployment

Deploy `backend/` using the provided [Dockerfile](file:///d:/Antigravity/Assesment_App/backend/Dockerfile) on a persistent Python/Docker host with at least **2 GB–4 GB RAM** (for `faster-whisper` `small.en` `int8` + `librosa`).

Start command (non-Docker):
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

---

## C. Required Backend Environment Variables

Set these in your backend host's environment settings (never commit real secrets):

```env
AI_PROVIDER=external
EXTERNAL_AI_BASE_URL=https://api.fireworks.ai/inference/v1
EXTERNAL_AI_API_KEY=YOUR_FIREWORKS_API_KEY
EXTERNAL_AI_MODEL=accounts/fireworks/models/deepseek-v4p1-flash-1214
EXTERNAL_AI_TIMEOUT_SECONDS=60

WHISPER_MODEL=small.en
WHISPER_DEVICE=cpu
WHISPER_COMPUTE_TYPE=int8

CORS_ORIGINS=https://YOUR-VERCEL-DOMAIN.vercel.app
CORS_ORIGIN_REGEX=
MAX_AUDIO_UPLOAD_MB=25
```

---

## D. FFmpeg Installation Instructions

- **Docker:** Already installed in `backend/Dockerfile` (`apt-get install -y ffmpeg libsndfile1`).
- **Ubuntu/Debian VPS:** `sudo apt-get update && sudo apt-get install -y ffmpeg libsndfile1`
- **Windows:** Install FFmpeg and ensure `ffmpeg` is on `PATH`.

---

## E. Faster-Whisper Setup

- `faster-whisper` (`small.en`, `int8`) is lazy-loaded on the first audio transcription request.
- First transcription downloads the model (~244 MB) into HuggingFace cache (`~/.cache/huggingface/hub`). Ensure outbound HTTPS access to `huggingface.co` or pre-warm the cache during image build.

---

## F. Fireworks Configuration

- Ensure `AI_PROVIDER=external`, `EXTERNAL_AI_BASE_URL=https://api.fireworks.ai/inference/v1`, `EXTERNAL_AI_API_KEY`, and `EXTERNAL_AI_MODEL` are set on the **backend only**.
- Only transcripts and numeric acoustic metrics are sent to Fireworks AI; raw audio is never transmitted to Fireworks.

---

## G. CORS Configuration

- Set `CORS_ORIGINS` to your exact Vercel production URL (comma-separated if multiple, e.g. custom domain + `.vercel.app` domain):
  ```env
  CORS_ORIGINS=https://your-app.vercel.app,https://your-custom-domain.com
  ```
- Optionally, to allow explicitly scoped Vercel preview URLs without wildcard `*`, set `CORS_ORIGIN_REGEX`, e.g.:
  ```env
  CORS_ORIGIN_REGEX=^https://assesment-.*-yourteam\.vercel\.app$
  ```
- `allow_credentials` is `False`, and `GET`, `POST`, `OPTIONS` are permitted.

---

## H. Health Check Verification

After deploying the backend, verify both endpoints before testing the Vercel frontend:

```bash
curl -i https://YOUR-BACKEND-DOMAIN/api/health
curl -i https://YOUR-BACKEND-DOMAIN/api/models/status
```

Verify CORS preflight from your Vercel origin:
```bash
curl -i -X OPTIONS https://YOUR-BACKEND-DOMAIN/api/health \
  -H "Origin: https://YOUR-VERCEL-DOMAIN.vercel.app" \
  -H "Access-Control-Request-Method: GET"
```

---

## I. Production Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Backend Connection Unavailable — Production backend URL is not configured (VITE_API_BASE_URL is missing)` | `VITE_API_BASE_URL` not set in Vercel before build | Set `VITE_API_BASE_URL=https://YOUR-BACKEND-DOMAIN` in Vercel and **Redeploy** |
| `Backend endpoint not found (HTTP 404 at https://your-app.vercel.app/api/health)` | Request hit Vercel static host instead of FastAPI | Set `VITE_API_BASE_URL` to the FastAPI HTTPS domain and redeploy |
| Browser console CORS error | Vercel origin missing from `CORS_ORIGINS` | Add exact `https://...` Vercel URL to `CORS_ORIGINS` on backend and restart |
| `ffmpeg_available: false` on `/api/health` | `ffmpeg` binary missing on backend host | Install `ffmpeg` or deploy using `backend/Dockerfile` |
| `llm.available: false` on `/api/models/status` | Invalid/missing `EXTERNAL_AI_API_KEY` or wrong `AI_PROVIDER` | Verify `AI_PROVIDER=external` and `EXTERNAL_AI_API_KEY` in backend env |
