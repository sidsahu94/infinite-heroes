# Visual QA Workflow (8 GB RAM Safe)

Run sequentially using one headless Chromium instance:

1. Start the server (`node server/index.js`) or run the Playwright render suite:
   ```powershell
   npm run test:ui
   ```
2. Run sequential viewport & DOM defect scan on the running app:
   ```powershell
   C:\Users\DELL\.gemini\config\lib\skills-venv\Scripts\python.exe C:\Users\DELL\.gemini\config\skills\visual-qa\scripts\capture.py http://127.0.0.1:3000 --out tests/screenshots/qa
   ```
3. Inspect `tests/screenshots/02-hub.png`, `05-ingame.png`, and `tests/screenshots/qa/mobile-375.png` via `read_file`.
4. Confirm zero console errors, zero horizontal overflow, zero clipped labels, and zero overlapping HUD elements.
