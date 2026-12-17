# LocIn

**Tagline:** Translate frames and find the text that no longer fits.

**Category:** Design tools

**Tags:** localization, translation, i18n, typography, copywriting

**Support:** hello@locin.dev

**Privacy:** https://locin.dev/privacy

**Pricing:** Free to install. A LocIn account and API key are required. LocIn plan limits and translation charges apply.

## Description

“Pay now” fits. Will “Jetzt bezahlen” fit too?

Select a frame, choose your languages and run LocIn. You get a copy beside the original for each language. Open the results to see which labels fit, which needed a smaller font and which still overflow. Click a warning to jump to the layer.

LocIn tries a font reduction of up to 10%. If a label still needs more room, select it in the translated copy and try Improve with an instruction like “Use two words.” Run Localize on the original again to check the fit. This replaces the copies for those languages.

For Arabic and Hebrew, left-aligned text moves to the right. LocIn can switch to a matching Noto font when available. It does not mirror the whole layout.

To get started, open a project you can edit in LocIn. Under Settings → Developer, create an API key with projects:read, projects:write, translate and jobs:read. Save it in the plugin and choose your project.

LocIn stores the selected text, layer paths, text box dimensions and file name in your project. Hosted translations and rewrites use Google Gemini. Your API key is stored locally, outside the design file. See https://locin.dev/privacy.

## Media

- [Icon](icon-128.png) and [thumbnail](thumbnail-1920x1080.png)
- [German and Arabic copies](01-frames.png) and [fit warning](02-fit.png)
- [2:1 cover](cover-1920x960.png) if the upload field requests that ratio

The examples use sample text and translations. The plugin controls and result panel are captures of the built UI with local fixtures. The frames illustrate the sample design, not a live translation session.

## Reviewer notes

Use a test project and a dedicated key. Make a frame called Checkout with a heading, a description and a fixed-width, single-line Pay now button. Select the frame, choose English as source and German and Arabic as targets, and click Localize. Check that the source stays intact, there are two named copies, and clicking a warning selects its layer. With a very narrow text box, even a shorter font may not suffice. To verify a repeat run, reselect the source frame and rerun with the same languages. Clear the key and select Save when finished.
