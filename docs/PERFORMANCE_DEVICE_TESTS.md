# Performance tracks: physical device test protocol

Status as of Phase 2: **none of these were run** (no Android phone, iPhone, USB audio interface or sound desk was available to the session that wrote this). Chromium emulation of phone viewports passed (no horizontal scrolling, every live-console control at least 40 px, tap-to-play works) but proves nothing about Android Chrome or iOS Safari audio behaviour.

Test with a build deployed over HTTPS (service workers and wake lock need a secure context), a band-director account, one performance with at least three tracks (one stereo MP3, one stereo WAV of 4+ minutes, one WAV near the size limit). Record device, OS and browser version for each row. Mark Pass / Fail / Not tried. **Do not promise background playback unless row B1 passes on that platform.**

| # | Platform | Step | Expected | Result |
| --- | --- | --- | --- | --- |
| A1 | Android Chrome | Sign in, upload the MP3 and the WAV from the phone's storage | Both become ready; mono file refused with the plain message | |
| A2 | Android Chrome | Open Go Live, **Download all for offline**, watch progress | 3/3 "saved on this device"; storage figure shown | |
| A3 | Android Chrome | Aeroplane mode, close the tab, reopen the live URL from history | Page loads; Play works with no network; no spinner stuck | |
| A4 | Android Chrome | Playing, press the power button (screen locks) | Record: keeps playing / pauses / stops. UI must say "paused by the device" if it paused | |
| A5 | Android Chrome | Playing, switch to another app for 60 s, then back | Record behaviour; UI state must match what is audible | |
| A6 | Android Chrome | Playing, receive a phone call or notification sound | Pauses; banner explains; Play resumes | |
| A7 | Android Chrome | Fill storage (or use a low-storage phone), try Download all | Clear "not enough free space" or failure message, nothing half-saved | |
| A8 | Android Chrome | Plug in then pull out headphones/USB-C audio during playback | Record: continues on speaker / pauses; no crash | |
| I1 | iOS Safari | Upload MP3 and WAV (Files app) | As A1 | |
| I2 | iOS Safari | Download for offline | As A2 | |
| I3 | iOS Safari | Aeroplane mode, reload the live page | Record whether the page loads (service worker) and whether audio plays | |
| I4 | iOS Safari | Tap Play (user gesture) then lock the screen | Record: Safari normally pauses web audio on lock unless the page is an installed web app; document what happens | |
| I5 | iOS Safari | Switch app / background the tab for 60 s, return | Record; state label must be truthful | |
| I6 | iOS Safari | Leave the site unused for 7+ days, reopen | Safari may evict site storage: offline copies show as "Not downloaded" and can be re-downloaded | |
| I7 | iOS Safari | Reload the page while paused/playing | Starts clean at track 1 cued, nothing auto-plays | |
| D1 | Desktop Chrome | Full flow including offline | As A1 to A3 | |
| D2 | Desktop Chrome + USB audio interface | Select the interface as the OS default output, play | Sound only from the interface; record latency feel; no dropouts for a full 5 min WAV | |
| D3 | Laptop to sound desk | Interface/line out to a desk channel, play a track with a known peak level | Stereo L/R correct (use a left-only test file); level is clean; volume slider does not clip | |
| D4 | Laptop to external speakers | Unplug/replug the output during playback | Record whether the browser follows the OS output; no overlap | |
| D5 | Laptop | Lid close / sleep / screen lock | Record: audio stops or continues; UI truthful on wake | |
| D6 | Any | 30-minute soak with auto-next across 5 tracks | No overlap, no stall, memory stable | |
| B1 | Each platform | Background playback summary | Write one sentence per platform: "keeps playing in background: yes/no" | |

V1 limits to repeat in the pilot briefing: standard stereo output through the device's normal audio output only; no routing to separate outputs; one playback device; keep the screen awake (the page requests a wake lock where the browser allows it); download tracks on Wi-Fi before the event.
