# CareLink AI — Inclusive Home Healthcare Platform

> *Different abilities. Equal access to healthcare.*

A mobile-first marketplace for on-demand home nursing in Greater Tunis. It has three spaces:

- **Patient app**
- **Nurse app** ("CareLink Pro")
- **Desktop admin dashboard**

It includes inDrive-style fair price negotiation, live tracking, inclusive messaging and a Tunisian Sign Language (LST) assistant.

⚠️ **Not an emergency service.** For a medical emergency call **SAMU 190** or **Civil Protection 198**. All demo data is **fictional**.

```
Frontend/            React 19 + TypeScript + Tailwind 4 + Vite (PWA)
Backend/supabase/    PostgreSQL schema, RLS, secure RPC functions, storage, realtime, seed
Backend/ai-service/  FastAPI accessibility service (sign / speech / translation / vocabulary)
```

## 1. Run the demo in 30 seconds (no setup)

```bash
cd Frontend
npm install
npm run dev          # http://localhost:5173
```

With no Supabase keys, the app runs in **demo mode**, which is labeled with a banner:
- The full data model and every business rule run in the browser, stored in localStorage.
- Realtime sync between tabs uses BroadcastChannel.

**Open the patient and the nurse in two tabs** to watch negotiation, chat and tracking sync live.

| Role | Email | Password |
|---|---|---|
| Patient (deaf, LST) | amira@demo.carelink.tn | Demo1234! |
| Nurse (verified, LST) | sami@demo.carelink.tn | Demo1234! |
| Admin | admin@demo.carelink.tn | Demo1234! |
| Patient (motor) | youssef@demo.carelink.tn | Demo1234! |
| Nurse (pending verification) | nour@demo.carelink.tn | Demo1234! |

The login page has one-click buttons for each account. Profile → *Reset demo data* restores the seed.

## 2. Production backend (Supabase)

1. Create a Supabase project.
2. Run `Backend/supabase/migrations/20261212000000_carelink_schema.sql`, then `Backend/supabase/seed.sql`, in the SQL editor. With the Supabase CLI, run `supabase db reset` instead.
3. In **Auth → Providers → Email**, disable "Confirm email" for the hackathon demo.
4. Create `Frontend/.env` from `.env.example`:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon public key>
   VITE_AI_API_URL=http://localhost:8000
   ```
   Only the **public anon key** belongs here. The service-role key and any AI-provider keys never go in the frontend.

### What the database enforces
- **RLS on every table.**
  - Patients see only their own bookings.
  - A nurse sees a patient's accessibility preferences only when the patient consented and they share a booking.
  - Patient ratings are private: only the author and admins can read them.
  - Audit logs and AI statistics are admin-only.
- **All booking state changes go through `SECURITY DEFINER` functions**, one transaction each: `create_booking`, `submit_offer`, `accept_offer`, `reject_booking`, `cancel_booking`, `update_booking_status`, `update_nurse_location`, `confirm_completion`, `pay_booking`, `submit_review`, and others.
  - Only one active offer per booking (unique partial index).
  - You cannot accept your own offer.
  - Offers must stay within the configured price bounds. There is no surge pricing and no accessibility surcharge.
  - The price is locked after confirmation, and payment always charges the agreed price.
  - Allowed transitions: `confirmed → on_the_way → arrived → in_progress → completed`, by the assigned nurse only.
  - Each booking can be paid only once.
- **Live location** is readable by the patient only with consent and only while the nurse is `on_the_way` or `arrived`. It is deleted when care starts or the booking is cancelled.
- **No privilege escalation.**
  - Public sign-up can only create patient or nurse accounts; admin is never possible.
  - Users cannot edit their own role, status, verification state or rating, enforced by column grants and triggers.
  - Unverified nurses cannot go online or receive bookings.
- **Private storage buckets** for nurse documents and for chat, booking and report attachments. Camera recordings are never uploaded.

## 3. AI service (optional)

```bash
cd Backend/ai-service
python -m venv .venv && .venv/Scripts/activate   # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000        # or: docker build -t carelink-ai . && docker run -p 8000:8000 carelink-ai
```

**No LST recognition model ships with this repo, and the app never pretends otherwise.**
- `/api/sign-language/predict` and `/api/speech/transcribe` answer **503** until a real model is registered in `load_models()`. See the `SignRecognizer` / `SpeechTranscriber` interfaces in `app/main.py`.
- The app then shows its **explicitly labeled demonstration mode**: pre-defined examples marked "SIMULATED".
- `/translate` maps text only to expressions in the vocabulary and returns the other words as `unsupported`, so a wrong sign is never shown.
- Vocabulary entries are `demo_placeholder` until deaf LST experts validate them with recorded videos. The database refuses a `validated` entry that has no video.
- Uploaded media is processed in memory and discarded.

This is a communication aid. It is not a diagnostic tool and does not replace a qualified interpreter.

## 4. Final demo script (deaf patient journey)

1. **Tab A:** sign in as **Amira**, a deaf patient using LST.
   - Home shows recommended nurses with a compatibility score and reasons, such as "communicates in sign language".
2. Search → map/list → filter **Knows sign language** → open **Sami Trabelsi** → **Book now**.
3. Choose *Dressing change*, describe the need, and keep the location-sharing consent.
   - Accessibility needs are pre-filled from preferences and never add a fee.
   - Propose a price with **−/+** → **Send request**.
4. **Tab B:** sign in as **Sami** → *Requests* → the request appears live, with the accessibility assistance card.
   - **Counteroffer** (e.g. +2 TND, "distance").
5. **Tab A:** the counteroffer arrives in real time → **Accept** → the booking is confirmed and the price is locked.
6. **Tab B:** *Missions* → **Start journey**. **Tab A** shows the nurse moving on the map with an ETA.
   - Then *Arrived* → *Start intervention* → *Complete*.
7. **Tab A:** open **Messages** → **Sign Language AI**.
   - Record or pick a sign → review the result (with confidence, labeled simulated in demo) → confirm → send.
   - Try *Speech → Sign* and the dictionary.
8. **Tab A:** **Confirm completion** → **Pay (cash, simulated)** → receipt → **Rate 5★**.
9. Sign in as **Admin** to see the booking, payments, reports, AI management and the aggregated, k-anonymous **Inclusion analytics**.

## 5. Design and accessibility
- Colors: teal `#0D9488`, navy, white and light gray.
- Light and dark mode. Languages: **FR / AR (RTL) / EN**. Currency: **TND**. Installable PWA.
- The accessibility button is always on screen. It offers:
  - text size and high contrast
  - large targets and reduced motion
  - simplified interface and read aloud
  - visual notifications (flash and vibration) for deaf users
  - step-by-step booking, pictograms, assisted sentences, speech-to-text and text-to-speech
- The app adapts to **preferences, never to a diagnosis**.
- AI-assisted messages (sign, pictograms, dictation) always go through a **review-before-send** step.

## 6. Commands
```bash
cd Frontend
npm run dev         # dev server
npm run typecheck   # tsc -b
npm run build       # production build (dist/)
```
# CARE-LinkeAI
