# SceneCue Local Setup Guide (Windows + Chrome)

## 1. Run the Python Local Backend
1. Open **Command Prompt** or **PowerShell** inside this extracted folder.
2. Create and activate a virtual environment (recommended):
   ```bat
   python -m venv venv
   venv\Scripts\activate
   ```
3. Install dependencies:
   ```bat
   pip install -r requirements.txt
   ```
4. Start the local server:
   ```bat
   python app.py
   ```
5. Open Chrome and visit `http://127.0.0.1:5000`.

## 2. Load the Chrome Side Panel Extension (Manifest V3)
1. Open Google Chrome and go to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked**.
4. Select the `extension` folder inside this directory (`local_bundle/extension`).
5. Click the puzzle piece icon in Chrome's toolbar and **Pin** **SceneCue**.

## 3. Fast AI Video Creation Workflow
1. Paste your timestamped script into the web dashboard at `http://127.0.0.1:5000` and click **Parse & Load Queue**.
2. Click any **Open [AI Tool]** button (e.g., `Open Kling AI`) to launch that generator in a new tab.
3. Click the pinned **SceneCue** extension icon in Chrome's toolbar to open the right-side panel.
4. Click **Copy Prompt** on the highlighted active scene, paste into the AI tool, and click **Mark Done** to automatically highlight the next scene.
