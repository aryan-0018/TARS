# TARS • Local release

Use **Explore demo** for a tour or **Create workspace** to set up a profile. Demo and regular profiles share this installation. Use a separate copy for sensitive work.

## Start the app

In an existing Windows checkout with `.venv` installed, open PowerShell in the project directory and run:

```powershell
.\.venv\Scripts\python.exe run.py
```

On Linux, use the following setup for a fresh copy.

Extract the ZIP into a writable directory. Open a terminal inside TARS. Python 3.12 is the tested version. The built React app is included, so Node is only needed for frontend development.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt -c constraints-linux-py312.txt
python run.py
```

Open **http://127.0.0.1:7777**. The health endpoint is at /api/health and API docs are at /docs. Stop with Ctrl+C. To run a dedicated workspace, choose a fresh data directory and an available port. For example, run the following from TARS and browse to http://127.0.0.1:7780.

```sh
python run.py --data ../team-data --port 7780
```

Reuse the same directory and port after restarting. The directory holds the workspace databases, uploads, graph and generated decision records. The browser keeps drafts, active profile, preferences and checklist progress by origin. Use distinct ports or browser profiles when switching data directories. Run one gateway per directory. Keep the original directory when updating the app.

## New in this edition

- Under the TARS logo, choose a workspace example. Left and right arrow keys move through the examples. Escape returns to the overview.
- Open the profile menu and choose **Role guide** to preview the first four days for any role. Previewing another role does not change your profile. Use **Onboarding** to track your own checklist. This edition starts a separate checklist because the previous tasks were different. Earlier progress stays in local browser storage.
- **Read aloud** appears when the browser has a local English voice. Check system speech settings if the control is absent.
- Choose a striped band in **Architecture** to inspect the corresponding rule. Select **Violations** to filter the list.
- **What-If Simulation** in Decisions uses profile data or example defaults. Change a slider and run the simulation again to compare a different scenario.

## Try the workflows

- On phones, tap a workspace or drag across the floating bottom bar and release over a destination. Use **More** for additional workspaces.

- In Knowledge, select **Documents** to search filenames and indexed text. Filter by department or sort by name and upload order. Open a file to read the text or preview an available PDF.
- Use **Ctrl + F** or **Command + F** in the text reader. Enter and Shift + Enter move between matching lines. The contents list appears for documents with multiple Markdown headings. On a phone use the Contents menu.
- Select **Ask TARS** in the reader to prepare a question in chat. You can edit it before sending. An existing draft is preserved.
- Open workspace search with **Ctrl + K** or **Command + K**. Choose a category, type a few words and use the arrow keys and Enter to open a result.
- In Tasks, try **Kanban**. Use the menu on a card to change its status. Filters and sorting apply to the list and board. The striped bar shows completed, in-progress and open work in the search results.

- Use the sidebar button or Ctrl + Backslash (Command + Backslash on macOS) to switch between labels and icons. In compact mode or on a phone, use the history icon beside New chat.
- Open the three-dot menu beside a conversation to pin or rename it. Pins stay in this browser for that profile. TARS remembers the selected chat and unsent text for this tab.
- Open the microphone to record a voice memo. Escape dismisses the recorder. Finishing a recording sends it to the local gateway for transcription. Closing the dialog cannot recall an upload that has already started.
 
- In a conversation, select the magnifier beside Export to find a message. Enter moves forward, Shift + Enter moves back and Escape closes search.
- In Calls, drag across the striped bar to locate a line. The stripes show the amount of text in each turn. Select a timestamp to play available audio.
- In Decisions, combine a status or category with search words to narrow the list.

- Press **Ctrl+K** or **Cmd+K** to find a document, call, task or decision available to the current role. Use arrow keys and Enter to open a result.
- In **Knowledge**, upload a text file, ask a question about it and open the source. Use **Export conversation** to download Markdown.
- In **Calls**, upload a transcript. Review commitments and linked tasks. Deleting a call keeps tasks unless you select them for removal.
- Open the preferences icon and select **Workers** to inspect the queue. Pausing affects queued work. Resume before submitting new recordings.
- **Architecture** previews example changes. Review any suggestions before editing your own code.

On Windows use `py -3.12 -m venv .venv` and `.venv\Scripts\Activate.ps1` from PowerShell. On other platforms omit the Linux constraints and install with `python -m pip install -r requirements.txt`. Dependency installation requires network access or a local wheel cache. Only Linux was tested.

## Local models

- For generated answers, run Ollama locally at `http://localhost:11434` and provision a supported model before going offline. `qwen3.5:0.8b` is the small model used in the release checks. The chat status reports whether the local Ollama service responds with a model inventory. Send a question to verify generation on your machine.
- For recordings, set WHISPER_MODEL_PATH to an existing local faster-whisper model directory before launch. Text transcripts in TXT, VTT and SRT format work without it. The upload worker uses CPU inference and requires local model files.
- Without those models, search and extraction can use rules or retrieve matching passages. Review responses, citations and suggested commitments before acting. Model weights are excluded from the archive.

## Data and access

For employee sign-in on an office network or VPN, use the [private-network deployment guide](docs/PRIVATE_NETWORK.md).

Keep this on a trusted device. Local profiles and role switching are convenience features. Anyone with gateway access can select profiles and reach shared data. Some records, including actions, uploads and calls, are shared between companies. Keep the default loopback binding and use separate installations for independent organizations. Do not expose this installation to a public network.

The default database, graph, uploaded files and task store live in tars_local.db, .tars/ and drop/. Back up the stopped installation before upgrading or resetting data. The task schema adds missing columns on startup. Completed calls persist in .tars/calls.sqlite3. Pending jobs live in memory. Wait for processing to finish before shutdown and retain original recordings. The inherited sample files in drop/ are included. Review them before starting the optional folder watcher.

## Rebuild and verify

From TARS, with Git installed and the virtual environment active, run the following in a disposable copy. Browser tests write an example profile, chat, document and call.

```sh
python -m pytest -q
cd apps/web
npm ci
npm run build
cd ../..
python run.py
```

In a second terminal with the same virtual environment active, run the Chromium checks.

```sh
python -m pip install playwright==1.62.0
python -m playwright install chromium
python scripts/browser_smoke.py
```

For the optional accessibility and simulated microphone checks, use a clean test profile. Install the test library outside the project if you prefer and set AXE_PATH to the local axe.min.js file. These commands use the default location.

```sh
npm install --no-save --package-lock=false axe-core@4.10.3
python scripts/browser_checks.py
python scripts/browser_setup.py
python scripts/browser_dock.py
```

To target a different test port, set TARS_TEST_URL to its full loopback URL. The script prefers a system chromium executable when present. For live editing, run npm run dev inside apps/web while the API is running. Open http://127.0.0.1:3000. Vite forwards /api to port 7777. Restart the gateway after building if it was started before apps/web/dist existed.

See VERIFICATION.md for coverage and limitations. The longer README and earlier design documents contain historical targets, including network isolation and performance claims. They are not measurements of this release.
