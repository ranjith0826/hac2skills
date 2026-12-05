# PauseKYC

**PauseKYC** is a calm, mobile-first web tool built for the **PromptWars Bengaluru Fraud Shield** hackathon. It helps elderly parents, students, and first-time smartphone users check frightening bank or KYC SMS and WhatsApp messages before clicking links, calling unknown numbers, or sharing an OTP.

## What it does

- **Targets the scam hook stage:** Spots account-block threats, urgent deadlines, OTP/PIN/CVV requests, screen-sharing or APK demands, call-forwarding codes (`*401*`), and suspicious links.
- **Action-first results:** Leads with one concrete action to take in the next 10 seconds, followed by a plain-English risk band (`High risk`, `Use caution`, or `No clear warning signs`), the exact phrase that triggered the finding, and why.
- **Safe by design:**
  - Never converts URLs inside pasted messages into clickable links.
  - Does not store submissions, send them to analytics, or log raw message text.
  - Shows clearly whether a result came from **AI-assisted check** (Gemini), **Basic rule check** (server-side rule fallback), or **Basic offline check** (in-browser fallback when offline).
  - Prevents stale slow responses from overwriting newer checks.

## Prerequisites

- [Node.js](https://nodejs.org/) 20 or newer (includes `npm`)
- Optional: A free Gemini API key from [Google AI Studio](https://aistudio.google.com/) (the app also works without a key using the built-in rule check)

## 1. Install dependencies

```bash
npm install
```

## 2. Configure environment variables

Copy the example file to `.env.local`:

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env.local
```

**macOS / Linux:**
```bash
cp .env.example .env.local
```

Open `.env.local` and set:

```env
GEMINI_API_KEY=your_real_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

- Keep `GEMINI_API_KEY` secret. Never commit `.env.local` or put keys in client code.
- If you leave `GEMINI_API_KEY` empty or unset, PauseKYC automatically uses the **Basic rule check** fallback.

## 3. Run locally (and test from your phone)

Start the development server on your computer:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your computer browser.

### Demo from your phone on the same Wi-Fi

1. Start the server so it listens on your local network:
   ```bash
   npx next dev -H 0.0.0.0
   ```
2. Find your computer's local IPv4 address:
   - **Windows PowerShell:** run `ipconfig` and look for `IPv4 Address` (for example `192.168.1.25`).
   - **macOS:** run `ipconfig getifaddr en0`.
3. Make sure your phone is on the **same Wi-Fi network** and open `http://<your-ip>:3000` (for example `http://192.168.1.25:3000`) in your phone's browser.
   - If Windows Firewall asks for access when starting Next.js on `0.0.0.0`, allow **Private networks**.

## 4. Run tests, evaluation, typecheck, lint, and production build

```bash
npm test
npm run eval:rules
npm run eval
npm run typecheck
npm run lint
npm run build
```

To run the production build locally:

```bash
npm run start
```

## 5. Optional silent hero clip

If you want to display a silent looping video on the right side (desktop) or below the checker (mobile), place an MP4 file at:

```text
public/media/pausekyc-hero.mp4
```

If that file is missing, blocked, or the user has `prefers-reduced-motion` enabled, PauseKYC automatically renders the built-in lightweight SVG illustration instead.

## 6. Deploy for free (Vercel)

1. Push this repository to a **public GitHub repository** (`.gitignore` already excludes `.env.local`, `.env*`, and `node_modules`).
2. Import the repository in [Vercel](https://vercel.com/).
3. In **Project Settings -> Environment Variables**, add:
   - `GEMINI_API_KEY` = your Gemini API key
   - `GEMINI_MODEL` = `gemini-3.5-flash-lite` (or another Gemini model name)
4. Click **Deploy** and open the deployed URL on your phone for your live demo.
