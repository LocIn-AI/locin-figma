# LocIn for Figma

A Figma plugin that localizes your designs with [LocIn](https://locin.dev) and checks that every translation fits its text box.

Select one or more frames and pick the languages. The plugin then does five things:

1. It reads every text layer in the frames, with its font, box size, resize mode and line count.
2. It saves the texts as strings in a LocIn project, in a file named `figma/<document name>`. The keys come from the layer names, for example `checkout.summary.pay_button`. The strings then go into translation memory, like any other LocIn string.
3. It starts a LocIn translation job and waits for the job to finish. Credits are charged as usual.
4. It makes one copy of each frame per language (`Checkout — de`) next to the original, and puts the translations into the copy.
5. It checks each text layer. If a translation does not fit, the plugin makes the font smaller, by at most 10%. If the text still does not fit, the plugin marks the layer red and lists it.

Two more things help with the result:

- **Font fallback.** If a translation is in a script that the layer's font does not cover (Thai, Hindi, Hebrew, Arabic, Chinese, Japanese, Korean), the plugin moves the layer to the matching Noto Sans family, at the closest weight.
- **Improve.** Select layers in a localized copy, type an optional instruction such as "shorter" or "more formal", and click **Improve**. LocIn rewrites the stored translations and the plugin puts the new text into the layers.

![Results: per language, how many layers fit, shrunk or do not fit](docs/results.png)

*The results panel, rendered with sample data.*

## Before you start

- You need a LocIn account and a project you can edit.
- You need an API key. In LocIn, go to **Settings → Developer** and create a key with these scopes: `projects:read`, `projects:write`, `translate`, `jobs:read`.
- The plugin connects only to `https://api.locin.dev`. The production API accepts API-key requests from Figma's sandbox (`Origin: null`), without cookies.

## Install in development

1. Unzip the **LocIn-Figma-Desktop.zip** asset from the [GitHub releases](https://github.com/LocIn-AI/locin-figma/releases), or build it from source:
   ```sh
   npm ci
   npm run build        # writes dist/code.js and dist/ui.html
   ```
2. Open the **Figma desktop app**. Development plugins cannot be imported in the browser.
3. Open a design file. In the main menu, select **Plugins → Development → Import plugin from manifest…**.
4. Select `manifest.json` in the extracted folder or source checkout. Keep `dist/` beside it.
5. Start the plugin from **Plugins → Development → LocIn**.

`npm run watch` rebuilds when you change a file. To see the changes, close the plugin and open it again.

## Use it

1. Paste the API key and click **Save**. The key is stored on your computer with `figma.clientStorage`. It is never written into the Figma file.
2. Select a project, a source language and one or more target languages. The plugin supports these 30 languages: `en tr es fr de it pt ja ko zh zh-Hant ar ru nl pl sv da nb fi cs uk el ro hu he hi id th vi ms`.
3. Select frames on the canvas and click **Localize selection**.
4. Read the results. For each language, the list shows how many layers fit, how many were shrunk and how many do not fit. Click a row to select that layer on the canvas.

5. To rewrite translations, select a localized copy or text layers in it, type an optional instruction (at most 500 characters) and click **Improve**. Only layers that have a translation stored in the selected LocIn project are changed. The free plan includes 20 improvements a day; when the limit is reached, the plugin stops, keeps what it already improved and shows LocIn's message. On a prepaid plan each improved translation costs one credit.

You can run the plugin again on the same frames. It replaces the copies it made before. It only asks LocIn for translations that are new, changed or missing, so a second run of an unchanged frame costs no credits.

## How it works

### Endpoints

All calls go to `https://api.locin.dev/api/v1` from the plugin window, with the header `X-API-Key: lk_…`.

| Step | Call | Scope |
| --- | --- | --- |
| List projects | `GET /projects` | `projects:read` |
| Read the file's strings (before and after) | `GET /projects/:id/strings?fileName=figma/…&page=&limit=500` | `projects:read` |
| Save the texts | `POST /projects/:id/strings/bulk` `{ sourceLanguage, strings: [{ key, text, context, fileName }] }`, in chunks of 500 | `projects:write` |
| Translate | `POST /projects/:id/translate/batch` `{ stringIds, languages, skipTranslated? }` | `translate` |
| Wait for the job | `GET /jobs/:jobId`, every 1.5 s until `completed` or `failed` | `jobs:read` |
| Improve one translation | `POST /translate/improve` `{ projectId, stringId, language, instruction? }`, one call per layer | `translate` |

The plugin compares the strings before and after it saves them, and starts at most two jobs:

- **New or edited strings:** all target languages. LocIn keeps old translations when a source text changes, so these strings are translated again.
- **Unchanged strings with a missing language:** `skipTranslated: true`, so LocIn only makes and charges the missing translations.

If the API refuses a request because of credits, a plan limit, a scope or the key, the plugin shows the API's own message. Examples: "Insufficient tokens. You need 40 tokens but have 3." and "Translation limit reached (500)."

The `context` of each string records where the layer is and how big its box is, for example `Figma layer "Checkout / Summary / Pay", 120×40px text box`. Translators see this in LocIn.

### Keys

A key is made from the layer path: the selected frame, then the layers in between, then the text layer. Each name becomes lowercase words joined by `_`. Letters from all scripts are kept. Wrapper layers with a default name such as `Frame 12` or `Group 3` are left out. If two layers get the same key, the second key gets `_2`, the third gets `_3`, and so on. LocIn stores dotted keys as nested groups, so a key cannot also be the group of another key. If that happens, the shorter key gets `_text`.

### Fit-to-box

The plugin never measures the real layers. It measures throwaway clones, so the measurements do not change your file.

| Text layer resize mode | Fits when |
| --- | --- |
| Fixed size (`NONE`, `TRUNCATE`) | The text needs no more height than the box has, **and** it has no more lines than the original. |
| Auto height (`HEIGHT`) | It has no more lines than the original, so the box does not grow. |
| Auto width (`WIDTH_AND_HEIGHT`) | It is no wider than the original width plus 5% (at least 2 px). |

The plugin measures the line count as the text's height divided by its line height. For a line height of `AUTO`, it measures one line of the same font.

If a translation does not fit, the plugin tries these steps in order:

1. **A shorter translation.** This step is not automatic. The LocIn API has no per-string length limit yet. To get shorter text, select the layers in the copy, type "shorter" and click **Improve**.
2. **A smaller font.** The plugin reduces the font size in steps of 0.5 px, to at most 10% below the original size. It keeps the largest size that fits.
3. **Doesn't fit.** The plugin keeps the original size, gives the layer a red outline and a "does not fit" annotation, and lists the layer in the results.

Other rules:

- **Arabic and Hebrew:** the plugin changes left-aligned text to right-aligned. Centered and justified text keeps its alignment.
- **Mixed fonts:** if a layer has more than one font or size, the copy uses the style of the first character for all of its text, and the plugin shows a warning.
- **Missing fonts:** the plugin skips layers that use a font which is not installed, and shows a warning.

### Font fallback

Figma has no API that tells whether a font has a glyph. The plugin therefore decides by script. It looks at the characters of the translation, and if they belong to one of the scripts below and the layer's font family does not name that script, it moves the whole layer to the Noto family.

| Characters in the translation | Font |
| --- | --- |
| Thai | Noto Sans Thai |
| Devanagari (Hindi) | Noto Sans Devanagari |
| Hebrew | Noto Sans Hebrew |
| Arabic | Noto Sans Arabic |
| Chinese, target `zh` | Noto Sans SC |
| Chinese, target `zh-Hant` | Noto Sans TC |
| Japanese | Noto Sans JP |
| Korean | Noto Sans KR |

- **Weight:** the plugin reads the families from `figma.listAvailableFontsAsync()` and takes the style closest in weight to the original, for example Semi Bold stays SemiBold, and Extra Bold becomes Bold if the family has no ExtraBold. Italic is dropped, because these families have no italic styles.
- **Fonts that are kept:** a family whose name names the script, for example `IBM Plex Sans Arabic` or `Noto Serif JP`. A font that covers a script without saying so in its name (for example Rubik for Hebrew) is replaced.
- **Family not available:** the layer keeps its font, and the results list the layer under its language with "Font kept: Noto Sans Thai is not available here."
- The results show per language how many layers got a new font.

### Improve

**Improve** works on the copies the plugin made. When it localizes a frame, it stores the string key and the language on every translated text layer (plugin data). Improve reads these, finds the string in the LocIn file `figma/<document name>` and calls `POST /translate/improve` once per layer.

- Layers with no stored translation are skipped and counted. Copies made by an older version of the plugin have no stored key: localize them again first.
- If LocIn does not save a new text (for example because a placeholder is missing), the plugin shows LocIn's reason and goes on with the next layer.
- On `403` (the free plan's daily limit), on missing credits or on a bad key, the plugin stops. Layers improved before that keep their new text.
- Improve sets the new text and, if needed, the fallback font. It does not fit the box again; run **Localize selection** on the source frame to fit again.

## Develop

```sh
npm run typecheck   # tsc, with @figma/plugin-typings
npm test            # vitest
npm run build       # esbuild -> dist/code.js, dist/ui.html (script and CSS inlined)
```

| Path | What it is |
| --- | --- |
| `src/code.ts` | Main thread: selection, fonts and font fallback, measuring, copies, fitting, applying improved text |
| `src/ui/` | Plugin window: `ui.ts`, `ui.html`, `ui.css`, `api.ts` (LocIn client), `pipeline.ts` (save, translate, poll), `improve.ts` (improve stored translations) |
| `src/shared/` | Pure logic with unit tests: `collect.ts`, `keys.ts`, `fit.ts`, `fonts.ts`, `plan.ts`, `languages.ts` |
| `test/` | Vitest tests for `src/shared` and the UI's API client and pipeline |

The tests use mocked node trees and a mocked API. They do not cover what happens inside Figma: text measuring, font loading, cloning and annotations. Test these by hand in the desktop app.

## Publishing

1. Enable two-factor authentication on the publisher account. Build, import and test the plugin in Figma Desktop as described above.
2. Choose **Plugins → Manage plugins → LocIn → ⋯ → Publish**. Use the [listing copy and images](docs/community/listing.md). Figma recommends a 128 × 128 icon and a 1920 × 1080 thumbnail.
3. Pick **Community** and the publishing profile. Confirm the restricted network access matches the privacy details below. Click **Publish** and confirm the **In review** badge. Only **Published** means the plugin is listed.
4. Save the [ID assigned by Figma](https://developers.figma.com/docs/plugins/manifest/#id-string) in `manifest.json` in place of the first-import placeholder `locin-figma-dev`. Figma can issue an ID at publication or via **Create new plugin**. Reuse the same ID for every update.
5. After approval, add the Community link here and on locin.dev. Track the [first release](https://github.com/LocIn-AI/locin-figma/issues/4) and follow [Figma's publishing guide](https://help.figma.com/hc/en-us/articles/360042293394-Publish-a-plugin-to-the-Figma-Community).

## Privacy

When you click **Localize selection**, the plugin sends the following to LocIn (`api.locin.dev`):

- the text of every text layer in the selected frames,
- the layer names, which become the string keys,
- each layer's path and box size, which become the string's context,
- the name of the Figma document, which becomes the file name `figma/<name>`.

LocIn stores these as strings in the project you selected and translates them with its translation model (Google Gemini at the time of writing). The [LocIn privacy policy](https://locin.dev/privacy) applies.

When you click **Improve**, the plugin sends the ID of each selected layer's string, its language and the instruction you typed. LocIn rewrites the stored translation with the same model.

When you save a key, reopen the plugin with a saved key, or click **Reload**, LocIn loads your project list. The key is stored on this computer with `figma.clientStorage` and sent only to the LocIn API. Requests omit cookies and reject redirects. Clear the key field and click **Save** to remove the local key. Revoke it in LocIn under **Settings → Developer** to disable it everywhere. The plugin has no analytics.

## License

MIT. See [LICENSE](LICENSE).
