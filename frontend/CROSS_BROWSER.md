# Cross-browser checks

## Detect this computer (Sprint 2)

Run with the backend and frontend started (`npm start` in `backend`, `npm run dev` in `frontend`), then open http://localhost:5173.

For each browser:

1. Log in as a user with **no devices**. The Dashboard empty state should offer **Detect this computer** (Chrome, Edge) or just **Add a device** (Safari, Firefox).
2. Go to **Add device** and click **Detect this computer**, or use the Dashboard shortcut, which runs it automatically.
3. Compare the filled-in values with the real system (**Apple menu → About This Mac**, or **Settings → System → About** on Windows).
4. Save. The device page should show **Detected automatically**, and the browser should appear under Installed software with a **Detected** label.

| Browser | Computer | Button | OS and version filled in | Browser and version filled in | Labels shown | Result | Tested by / date |
|---|---|---|---|---|---|---|---|
| Chrome | Mac | Shown on empty dashboard and Add device; dashboard shortcut ran detection automatically | macOS 26.6.2 (matches the version entered from About This Mac) | Google Chrome 156.0.8078.80 | "Detected automatically" on device page; "Detected" on browser and in Dashboard inventory | **Pass** | Tezesh, Nov 4, 2026 |
| Edge | Mac | | | | | Not tested | |
| Safari | Mac | Not shown on empty dashboard (only "Add a device"); disabled on Add device with manual-entry message | n/a | n/a | n/a | **Pass** | Tezesh and Manu, Nov 4, 2026 |
| Firefox | Mac | | | | | Not tested | |
| Chrome | Windows 11 | | Should say Windows 11 | | | Not tested: no Windows device available yet | |
| Edge | Windows 11 | | Should say Windows 11 | | | Not tested: no Windows device available yet | |
| Chrome | Windows 10 | | Should say Windows 10 | | | Not tested: no Windows device available yet | |

Mark each row Pass or Fail. For a Fail, add a short note on what you saw.

Notes:
- Tested on localhost with the backend and frontend from the detect-dashboard branch.
- The Chrome browser version was read from the browser by the app; it was not separately compared with Chrome's About page.
- Edge and Firefox rows can be filled in once those browsers are installed on the test Mac.

## Software name autocomplete (Sprint 3)

Run with the backend and frontend started, log in, open a device and click **+ Add software**. Then:

1. Click the empty **Software name** box.
2. Type `chr`, press **↓** and **Enter**.
3. Delete one letter of the name.
4. Type `VS Code`.
5. Type `fire` and click **Mozilla Firefox** with the mouse.
6. Type `My Own Tool`, version `1.0`, and click **Add software**.
7. Clear the version and click **Add software** again.

| Check | Expected | Chrome 159.0.8154.33 (Mac) | Safari 26.6.2 (Mac) |
|---|---|---|---|
| List on an empty name box | Programs we can check drop down | Pass | Pass |
| Typing filters the list | `chr` shows only Google Chrome, with "Choose a program from the list…" | Pass | Pass |
| ↓ + Enter picks a suggestion | Name and vendor fill in; the form is **not** submitted | Pass | Pass |
| Vendor follows the chosen program | Vendor fills on pick and clears when the name changes | Pass | Pass |
| Other names | `VS Code` says "On our list as Visual Studio Code" | Pass | Pass |
| Mouse click picks | Mozilla Firefox and vendor Mozilla fill in | Pass | Pass |
| Programs not on the list | "Not on our list…"; saved and shown as "Can't check" | Pass | Pass |
| Version still required | "Version is required." until a version is typed | Pass | Pass |
| **Result** | | **Pass** (Manu, Dec 1, 2026) | **Pass** (Hasini, Dec 1, 2026) |

Firefox and Edge: not tested, not installed on the test Mac. Windows: not tested, no Windows device available yet.

## Recommendations and score history (Sprint 3)

Run with the backend and frontend started and log in as a user whose devices have something to fix (for example macOS 13.0 with Google Chrome 100.0.4896.60). Then:

1. Open **What to fix**. Fixes are numbered, the one that saves the most points first, and the summary says the score now and after every fix.
2. Click the first fix. The detail page shows **Why we suggest this** and numbered steps.
3. Click **Dismiss**. You are back on the list, the fix is under **Dismissed**, the others are numbered again from 1 and the summary changes.
4. Click **Restore**. The fix is back in the list in its old place.
5. Open **Score history**. Switch between 30 days, 90 days and 1 year; the chart and the table show the same scores.
6. Make the window narrow (phone width). The nav links move to their own row and nothing scrolls sideways.

| Check | Expected | Chrome (Mac) | Safari (Mac) | Edge (Windows) | Chrome (Windows) |
|---|---|---|---|---|---|
| Ranked list and summary | Numbered by points saved; summary matches the Dashboard score | | | | |
| Detail page | Why and numbered steps; "See this device" opens the device | | | | |
| Dismiss | Fix moves to Dismissed; list renumbered; summary updated | | | | |
| Restore | Fix back in the list | | | | |
| Score history ranges | 30 days, 90 days and 1 year each load; chart matches the table | | | | |
| Narrow window | Nav links wrap; no sideways scrolling | | | | |
| **Result** | | Not tested | Not tested | Not tested | Not tested |
