# Security & Privacy

Musaed (مساعد التوظيف) is a local-only desktop app. There is no backend, no account, no telemetry, no analytics and no auto-updater. The maintainers cannot see any user's data, because none of it is ever sent to them.

## What data goes where

| Data | Stored | Leaves the device? |
|---|---|---|
| Profile (name, phone, titles, cities, templates), job history | `userData/musaed-data.bin`, encrypted with the OS keychain (DPAPI / macOS Keychain / libsecret) via Electron `safeStorage`, file mode 0600 | No |
| CV file | Copied to `userData/cv/` under a random name | Only as an attachment in emails you send to employers |
| Gmail address + App Password | Inside the encrypted data file. If the OS has no real keychain (e.g. Linux without a keyring), the password is **kept in memory only** and never written to disk | Only to `smtp.gmail.com:465` over TLS 1.2+ (certificate verified) |
| Jadarat session (Nafath) | Your own Chrome profile | Only to jadarat.sa / Nafath. You sign in yourself in Chrome; the app never reads or stores your Nafath credentials or cookies |
| Other job-site sessions | Separate browser partition `persist:sites` | Only to the site you sign in to |
| LinkedIn / X sessions | Separate partitions `persist:linkedin` / `persist:x` | Only to linkedin.com / x.com. You type your password in their own page; the app never sees it |
| Optional AI keys | Like the Gmail password (keychain, or memory only) | Only to the provider you chose (see below) |

Network traffic made by the app:
- Public job listing pages / APIs (Workable, jobs-arab.com, mourjan.com, jadarat.sa), loaded from your own device.
- SMTP to `smtp.gmail.com` to send your applications and follow-ups, and IMAP to `imap.gmail.com` to read company replies.
- LinkedIn / X / Google search pages and company career sites (only the features you turn on).
- The AI provider you chose, only if you added a key.
- Links you click (Google App Password page) open in your normal browser.

Nothing else. Chromium background services (component updater, spell-check dictionary download, domain reliability, etc.) are disabled.

## Threat model

Protected against:
- **Malicious or compromised job sites.** Site windows run sandboxed, with no preload, no Node.js, a separate session, https-only navigation, no popups (they load in the same window), no downloads, and every permission (camera, mic, location, notifications, USB/HID/serial/Bluetooth) denied. Site windows cannot reach the app's IPC.
- **Content injected from scraped ads.** The UI builds the DOM without `innerHTML`; a strict CSP (`default-src 'none'`, `connect-src 'none'`) blocks any network from the UI; the UI window cannot navigate or open windows. Email headers are stripped of control characters and recipient addresses are validated. The Excel tracker is written by a built-in, dependency-free writer that stores every text value as an inline string, so scraped text can never become a formula.
- **IPC abuse.** Only the app's own local page (top frame) may call the main process; every handler validates types and ranges.
- **Tampering with the installed app.** Electron fuses: `RunAsNode` off, `NODE_OPTIONS` and `--inspect` off, app only loads from an integrity-checked ASAR, cookie encryption on. DevTools are disabled in release builds.
- **CV upload tricks.** Only PDF/DOC/DOCX up to 8 MB, checked by file signature, copied under a random name.

Not protected against (out of scope):
- Malware or another person already running as your OS user (they can read your keychain-protected data like any app's).
- Linux systems without a keyring: profile data is stored unencrypted (file mode 0600); the Gmail password is not stored at all.
- Job sites changing their pages or terms of service.

## LinkedIn, X, AI and Gmail inbox (newer features)

| Feature | What it touches | Leaves the device? |
|---|---|---|
| LinkedIn (opt-in, risk accepted in the app) | Your own LinkedIn sign-in in a separate partition `persist:linkedin`. The app searches jobs, applies (Easy Apply and the company's own site), reads hiring posts, sends connection invites to recruiters, reads and (only if you turn on auto-reply) answers LinkedIn messages | Only to linkedin.com, and to a company career site when a job's "Apply" button leads there |
| X (opt-in) | Your own X sign-in in `persist:x`. Read-only search; nothing is posted, liked or followed | Only to x.com |
| Company career sites | Your name, email, phone, city, years of experience, nationality, LinkedIn URL and CV are typed/uploaded into the application form of the job you apply to | Only to that company's site |
| Optional AI key (Gemini / Groq / OpenRouter) | Stored like the Gmail password: encrypted with the OS keychain, or kept **in memory only** when there is no keychain. Never shown back to the UI | The key is sent **only** to its own provider host (no redirects followed). **Privacy:** when you add a key, the job ad text, form questions, incoming recruiter messages, your CV content and your professional profile (name, phone, target roles, cities, years of experience, "about") are sent to the provider you chose so it can write answers, cover notes and reply drafts. Without a key nothing goes to any AI service and the app uses built-in rules |
| Gmail inbox (IMAP) | Reads recent INBOX messages over `imap.gmail.com:993` (TLS 1.2+, certificate verified) with the same App Password, to find replies from companies. Reply drafts are saved to your Gmail Drafts, never sent automatically | Only to Gmail |

Hardening for this surface:
- LinkedIn/X windows get the same site-window sandbox as other sites (no preload/Node, https-only, no popups, downloads and all device permissions denied), applied to each partition.
- The only file ever handed to a page is your own CV from the app's CV folder (checked by path and name before upload); a page or the UI can never choose the file.
- Page scripts are run with arguments passed as JSON, never by string-building code. Messages are only sent to LinkedIn messaging-thread URLs.
- The CV builder renders to PDF in its own in-memory session with JavaScript off and all network blocked.
- Known limits: LinkedIn's terms forbid automation, so your account may be restricted. A malicious job page sees what you'd type into it yourself, and can try to steer the AI's answers (prompt injection) — keep LinkedIn auto-reply off if that worries you.

"Delete everything" also clears the LinkedIn and X sessions.

## Deleting your data

Settings → "Delete everything" removes the data file, the CV folder, all site sessions, cookies, caches and the auto-start entry. Uninstalling the app after that leaves nothing behind.

## Reporting a vulnerability

Please do **not** open a public issue. Use GitHub's private "Report a vulnerability" (Security → Advisories) on this repository. Include steps to reproduce and the app version. We aim to reply within 7 days and to ship a fix as soon as possible. Never include your real personal data, CV or passwords in a report.

---

## ملخص بالعربي

- البرنامج يشتغل على جهازك فقط: ما فيه سيرفر ولا حساب ولا تتبّع، وصاحب البرنامج ما يقدر يشوف أي شي من بياناتك.
- بياناتك وسيرتك محفوظة في جهازك ومشفّرة بتشفير نظام التشغيل. إذا جهازك ما يدعم التشفير، كلمة مرور الإيميل ما تنحفظ أبداً (تبقى في الذاكرة لين تقفل البرنامج).
- إذا أضفت مفتاح ذكاء (اختياري): نص الإعلان وأسئلة النموذج والرسائل ومعلوماتك المهنية وسيرتك تنرسل لمزوّد الذكاء اللي اخترته فقط. بدون مفتاح ما يطلع شي لأي ذكاء.
- جلسات LinkedIn و X معزولة، وكلمة مرورك تكتبها أنت في صفحتهم والبرنامج ما يشوفها.
- الشي الوحيد اللي يطلع من جهازك (غير اللي فوق): فتح صفحات مواقع التوظيف، وإرسال إيميلات التقديم من حسابك عن طريق Gmail بشكل مشفّر.
- تسجيل دخولك في جدارات (نفاذ) يصير في كروم حقك، والبرنامج ما يشوف ولا يحفظ بيانات دخولك.
- زر «احذف كل شي» يمسح كل بياناتك والجلسات من الجهاز.
- لقيت ثغرة؟ بلّغنا بشكل خاص من GitHub (Security → Report a vulnerability) وليس في الـ Issues العامة.


## Chrome extension bridge (v0.3)

- The app listens on `127.0.0.1` only (ports 47123–47126). Connections are refused unless the `Origin` is a browser-extension origin, and the extension must send the pairing code shown in the app (constant-time compare). One client at a time.
- The extension can only run a **fixed list** of page steps that are generated at build time from the app's own source (`tools/build-extension.js` → `extension/pagefns.js`). No code is ever sent over the socket.
- Real input (clicks/typing) uses `chrome.debugger` limited to `Input.dispatchMouseEvent`, `Input.insertText` and `Input.dispatchKeyEvent`, only on an https tab the extension opened itself.
- The only file ever sent to Chrome is the user's own CV (checked with `isAppCv`), as bytes, into a file input on the page being applied to.
- LinkedIn safety: human pacing (1–3 min between applications, real mouse paths, per-character typing), daily caps, no runs between 23:00–07:00, and an automatic 24-hour pause when LinkedIn shows a security check or warning.

> بالعربي: الإضافة تتكلم مع البرنامج من داخل جهازك بس، وبرمز ربط. ما تنفّذ إلا خطوات ثابتة موجودة فيها، وما ترسل أي بيانات لأي مكان.

## "Set up my LinkedIn" and test apply (v0.5)

- Nothing on your profile changes unless you approve it in the app. Headline, about and skills are typed by the extension in your own Chrome, on `www.linkedin.com` only.
- Photo and cover: the app re-draws them on a canvas and saves a JPEG (checked by signature, max 8 MB) to `userData/photos/` under a random name, mode 0600. The previous file is removed, and "Delete everything" removes the folder.
- To upload them, the extension answers LinkedIn's own file dialog (`Page.setInterceptFileChooserDialog` + `DOM.setFileInputFiles`). It does this **once**, within 60 seconds, only on a `www.linkedin.com` tab it opened, and only for a path that has the name pattern of the app's own photo/CV files. The app checks the same files with `isAppImage` / `isAppCv` first. A page or the UI can never choose the file.
- After an app update, the extension reloads itself at most once per version and at most once every 10 minutes, so it cannot get stuck in a reload loop.
- "Test apply" opens only a `linkedin.com/jobs/view/<id>` link, fills the form, never presses Submit and cancels. It shares the lock with real runs, so a scheduled run can't start at the same time. LinkedIn profile work uses the same lock.

> بالعربي: ما نغيّر شي في حسابك إلا اللي توافق عليه. صورتك تنحفظ في جهازك بس، وتنرفع لـ LinkedIn بس، ويمسحها زر «احذف كل شي».
