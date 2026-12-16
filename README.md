# Moon Stage

Published by Moon Realms · [jupitermoonrealms-ops](https://github.com/jupitermoonrealms-ops)

Moon Stage asks how well a score serves a scene. Filmmakers will upload scenes and composers will submit scores. Listeners will compare two scores against the same scene in blind A/B duels and rate them from 1 to 5 stars. Composer names and Human 'Raw' or AI-Assisted badges appear only after voting.

## Step 1 of 15

This version contains the static landing page and policy. Uploads, playback, storage, duels and ratings are future work.

## Preview and publish

Open `index.html` directly in a browser. Follow the footer link to the policy and use the return link to come back. Both pages work offline.

Publish the repository root as a static site on GitHub Pages or Cloudflare Pages. No build command, packages, server application or credentials are needed. Relative links also work under a project subdirectory.

## Layout

- `index.html` is the landing page.
- `css/style.css` holds shared colors, typography and responsive layout.
- `js/` is reserved for future JavaScript modules.
- `assets/` is reserved for site artwork and other static resources.
- `legal/CONTENT_POLICY.md` is the policy source. Keep its browser copy, `legal/content-policy.html`, in sync when editing.
- `LICENSE` contains the MIT license for the application code.

Empty folders contain a small `.gitkeep` file so Git preserves them.

## Code and media rights

Moon Realms licenses the web application code under the [MIT License](LICENSE). This grants no rights to uploaded scenes, scores or third-party media.

Creators keep ownership and grant Moon Stage only non-exclusive streaming and display permission. Open-license works keep their original terms and require credit on Moon Stage. Read the [Content & Attribution Policy](legal/CONTENT_POLICY.md) for media permissions and AI disclosure rules.
