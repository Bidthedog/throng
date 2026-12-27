---
title: Images, PDFs, SVG and HTML
order: 14
---

# Images, PDFs, SVG and HTML

Each of these opens in its own preview, whose title names its type, such as `logo.png - Image Preview`.
Nothing in a previewed file runs, so a dodgy download can't do anything while you look at it.

## View an image

**File Explorer › click an image**

The image preview shows PNG, JPEG, GIF, WebP, AVIF, BMP and ICO files in a panel, so you can check a picture
without opening another program. It opens fitted to the panel, and you can zoom in to see single pixels.

1. Click the image in the File Explorer.
2. It fits its panel; switch to 100% to see it pixel for pixel.
3. Zoom and pan as you would a diagram. A zoomed picture shows no scrollbars: drag with the middle mouse button,
   scroll the wheel, or press an arrow key to move it the way the arrow points.
4. Press **Home**, or click the toolbar's **Centre View** button, to put it back in the middle at the same zoom.
5. From the keyboard the toolbar is one stop: **Tab** moves between it and the picture, and **Left** and **Right**
   move along its buttons. An arrow key moves the picture only while the picture is focused.

Transparent areas show over a hatch, so you can tell them from white.

## Read a PDF

**File Explorer › click a PDF**

The PDF preview lets you read documentation beside your work. It draws pages as you scroll to them, so a
long manual opens fast.

1. Click the PDF in the File Explorer.
2. Choose a page layout and zoom.
3. Press **Ctrl+G** to go to a page, or **Ctrl+F** to find text.

throng reads the whole PDF's text when you open it, so Find counts every match straight away. Step to a match on a page
that is not drawn yet and throng turns to the page first, then highlights the match when the page appears.

You can select text and follow links as you would in any PDF reader. Working inside the PDF from the keyboard,
**Tab** goes from link to link through the whole document, turning to each link's page as it reaches it. Past the
last link it goes to the view's buttons, and from there back to the first link. The buttons are one stop: **Left**
and **Right** move along them, and **Tab** returns you to the button you last used. The arrow keys scroll the pages
only while the pages are focused.

## View an SVG

**File Explorer › click an `.svg` file**

An SVG preview shows the drawing as a picture. Put it beside an editor on the same file and you see each
change to the source as you type it. It zooms, pans and centres as an image does.

1. Click the SVG in the File Explorer. It shows as a static drawing.
2. To edit it, open it in an editor beside the preview: the preview follows your edits.

![An SVG preview of a logo](images/images-pdfs-svg-html/preview-an-image.png)

## Change the background behind a picture

**Image or SVG preview › Picture Background**

A dark logo can vanish against a dark hatch, and a busy hatch can drown a faint one. You can change the
hatch and what lies behind the picture from the preview itself, and see each change as you make it.

1. In the preview's view controls, choose **Picture Background**, beside Centre View.
2. Pick a **Hatch Colour** and a **Picture Background** ([Pick a colour](preferences.md#pick-a-colour)). Clear either, in its picker, to have it inherit from the editor colours.
3. Drag **Hatch Opacity** to fade the hatch, or to 0 to hide it. The previews follow as you drag.
4. Reset a setting to the value your theme ships with from the reset button at the end of its row.
5. Click anywhere else, or press **Esc**, to close it.

These are settings of your theme, so every Image and SVG preview follows them, and the panel around the
picture keeps its own colour. They are also under **Cog › Themes › Main panel / workspace**:
[Picture Transparency Marker](../../docs/theme-settings.md#colours.pictureHatch),
[Picture Background](../../docs/theme-settings.md#colours.pictureBackground) and
[Picture Transparency Marker Opacity](../../docs/theme-settings.md#sizes.pictureHatchOpacity).

## Open new previews at your last zoom

**Cog › Settings › Editor › Previews**

When you zoom a preview, throng keeps that zoom for you. The next PDF, image, SVG, HTML or CSV preview you open starts there, so you set your reading size once. A PDF also keeps the page layout you chose, such as Two Pages, and a CSV preview keeps its Wrap and Lock choices.

1. Open a PDF, image, SVG, HTML or CSV file in a preview.
2. Zoom it, or for a PDF choose a page layout. throng keeps that view for the file type.
3. Open another file of the same type in a new preview. It starts at the view you kept.
4. To stop keeping views for a type, open [PDF: Remember the last view](../../docs/preferences.md#editor.previews.providers.pdf.rememberView) in Settings and turn it off. Each type has its own.

A preview that is already open keeps the view it has, and zooming one never changes another. Pictures shown inside another preview, such as a Markdown preview, do not take part.

## Preview an HTML page

**File Explorer › click an `.html` file**

The HTML preview renders a page you are building in a sandbox, with its scripts switched off. It updates as
you edit the file, so you can watch the layout change.

1. Click the HTML file. The page renders in a sandbox.
2. Edit the file beside it: the preview updates as you go.
3. Links follow, **Ctrl+F** finds and **Copy** works. Point at a link to see its address at the
   bottom-left of the panel.

## Allow remote content in an HTML preview

**The notice an HTML preview shows › Allow this source**

An HTML preview blocks the fonts, styles and images a page loads from the web, and lists what it blocked.
You choose which of those sources to trust.

1. Read the notice: it lists every source the preview blocked.
2. Click **Allow this source** for each one you trust.

> [!WARNING]
> throng adds an allowed source to the project's safe sources in [Previews](../../docs/preferences.md#previews),
> and it stays allowed. Only allow sources you trust.
