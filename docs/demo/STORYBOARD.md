# Folio: 60-second demo storyboard

Record the real running app. Every answer, score and diagram on screen must be one Folio produced during your recording. You may cut or speed up waiting time; when you do, show a small **"wait trimmed"** label.

## Before you record

**Machine**
- 1920 × 1080 display, browser zoom 100%, full screen (F11). Hide the bookmarks bar, notifications and taskbar.
- Recorder: OBS Studio at 1080p, 60 fps, with desktop audio (Folio's voice) and microphone on separate tracks.
- Headphones on, so the microphone does not pick up the spoken answer.

**Data** (none of this is filmed)
- Start the server and sign in with a demo account. Use a display name, not personal details.
- Upload a paper you have the right to show on screen. Wait until "Indexing…" disappears.
- Open it, read page 1 for about 30 seconds, and leave later sections unread.
- Read two or three paragraphs on page 3 too, so Knowledge Check has material.
- Generate one question in **Knowledge check** and leave it unanswered.
- Save one explanation to Notes.
- Rehearse the two questions below. Model wording varies between takes; record until the answer is accurate.
- Set **Explain in** to English and return to the Library.

## Shot list

Positions are for a 1920 × 1080 frame. "Zoom 140%" is applied in the editor, not in the browser.

| Time | Exact action | Cursor | Camera | Overlay text | Transition out |
|---|---|---|---|---|---|
| **0:00–0:05** | Library with the paper on the desk. Hover its cover, then click. | Enters from lower right and settles on the cover by 0:03. | Start at 100%, slow push to 110% toward the cover. | **Folio** · Read. Understand. Connect. Remember. | Cut on the click |
| **0:05–0:12** | Studio opens. Scroll page 1 slowly; margin ticks are visible. | Scroll wheel only, pointer resting in the right margin of the page. | Zoom 140% on the left margin ticks at 0:07, back to 100% at 0:11. | It remembers what you actually read | Straight cut |
| **0:12–0:23** | Drag to select a sentence in the abstract. Click **Explain**. Trim the wait. | Drag left to right in one smooth motion, pause 0.4 s, move up to **Explain**. | Zoom 150% on the selection bar, then pan right to the companion as the answer appears. | Ask about any passage | 6-frame dissolve over the wait |
| **0:23–0:30** | Scroll the answer to the red **not read yet** sources. Click one; the page jumps and flashes. | Move to the source line, hover 0.5 s, click. | Zoom 160% on "not read yet", then pull out to 100% during the jump. | Honest about what you haven't reached | Straight cut |
| **0:30–0:42** | Choose **ಕನ್ನಡ** in **Explain in**. Click the waveform button, ask aloud: *"What is a mule account?"* (use a question that fits your paper), click again. Trim the wait. Let one or two spoken sentences play with the highlight. | Go to the language menu, then down to the waveform button. Keep the pointer still while speaking. | Pan top right for the menu, then zoom 140% on the companion. | Ask aloud. Hear it in Kannada. | 8-frame dissolve |
| **0:42–0:49** | Set language back to English (off camera or in the cut). **Visualise** → **Concept map** → **Open large**. | Click the tab, the button, then **Open large**. | Start at 100% and ease to 115% on the finished map. | From page to picture | Cut on the modal opening, then on the next click |
| **0:49–0:56** | **Knowledge check**. Type or speak a short, imperfect answer, click **Check my answer**. Trim the wait. Scroll to scores and **Evidence**. | Click into the box, then the button, then scroll. | Zoom 150% on the three score bars, pan down to Evidence. | Check what stuck, with sources | 6-frame dissolve |
| **0:56–1:00** | Click **Notes** in the top bar. Hold on your saved notes. | Click, then move the pointer out of frame. | Hold 100%. From 0:58 fade to the banner `docs/assets/folio-banner.svg`. | Built with Sarvam AI · github.com/kowshikramtg/Folio | Fade to end |

## Camera and motion

- Ease every zoom and pan in and out over 0.4–0.6 s. Never zoom while the page is scrolling.
- One camera move at a time. Hold at least 1 s after each before cutting.
- Keep the pointer visible, without click-burst effects. A subtle soft circle on click is enough.

## Overlay style

Match the product: Newsreader italic for the title, Instrument Sans for captions; ink `#1d1a14` on a cream `#fdf8ea` strip with a `#d9ac56` offset shadow. Place captions bottom left, clear of the question box. Fade in over 8 frames, hold at least 2 s.

## Music and sound

- Quiet acoustic piano or muted plucked strings, about 80–90 BPM, no vocals. Use a track whose licence covers public video, for example from the YouTube Audio Library, and keep a note of it.
- Music around −24 LUFS. Duck it to near silence from 0:30 to 0:42 so your question and Folio's voice are clear.
- Export the whole mix at about −14 LUFS.
- Optional soft paper-turn sound at 0:05 and 0:56. No whooshes or typing effects.
- Add captions for your spoken question and the Kannada answer, using the text shown in the app.

## Export and publish

1. Export `folio-demo.mp4` (H.264, 1080p).
2. For an inline preview, make a silent GIF of the 0:12–0:30 section, under 10 MB:
   ```bash
   ffmpeg -ss 12 -t 18 -i folio-demo.mp4 -vf "fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" docs/demo/folio-demo.gif
   ```
3. Host the MP4 (YouTube, or attach it to a GitHub release) and update the placeholder at the top of `README.md`.
