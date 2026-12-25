# Prasamsa — Bilingual iPhone Siri Alternative & Desktop Voice Assistant

A voice-first assistant built from scratch in Node.js, modern Web APIs, and Apple Shortcuts. Speak in **English, Telugu (తెలుగు), or Tenglish** on localhost or on your iPhone (PWA + Shortcut engine).

## Features
- **Siri-style voice orb UI (`web/`)**: Voice activity & barge-in interruption (`web/detector.js`), bilingual TTS (`web/mouth.js`), Web Speech input (`web/ears.js`), and offline PWA caching (`web/sw.js`).
- **Deterministic Bilingual NLU (`web/nlu.js`)**: Instant, hallucination-safe parsing for wake word (`"Prasamsa"` / `"ప్రశంస"`), Telugu/English/Tenglish times, calls, WhatsApp/SMS messages, alarms, timers, reminders, notes, 50+ app launchers, and device controls.
- **Localhost Server & AI Bridge (`server.mjs`)**: Serves the PWA with COOP/COEP headers, persists desktop alarms/notes/reminders/timers/controls in `data/state.json`, and bridges open-ended questions to local **Ollama** or **OmniRoute**.
- **iPhone Shortcut Engine (`shortcut/`)**: Generates `web/prasamsa.txt` rules and `shortcut/Prasamsa.plist` so iPhone system actions (torch, Wi-Fi, Bluetooth, volume, brightness, battery, contacts, alarms, reminders, notes) work via the `"input"` shortcut and Vocal Shortcuts.

## Commands
```powershell
npm run build   # Generates web/prasamsa.txt and shortcut/Prasamsa.plist
npm test        # Runs Node.js unit + server integration tests and Python shortcut tests
npm start       # Starts localhost server at http://localhost:4310
```
