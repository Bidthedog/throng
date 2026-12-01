import { test, expect } from '@playwright/test';
import { runApp } from './harness.js';

/**
 * 082 FR-014n, FR-014f — the programs dialog fills the width it is given, its groups flow into up to three columns, and
 * they stack to fewer as the window narrows; its content does not scroll when it fits.
 *
 * Real layout is the E2E reason: jsdom has no layout, and a component test could only read the CSS text — which is how a
 * one-column, scrolling, narrow dialog got past it. The app is launched with the harness's seeding opted out, so the
 * dialog opens on its own, as on a first run.
 */
test('the programs dialog is wide, flows its groups into columns, stacks as the window narrows, and does not scroll when it fits', { tag: ['@extended', '@prefs', '@reserve:layout'] }, async () => {
  await runApp(
    async (app, win) => {
      /**
       * Sizes the window's content, capped to the display's work area, and answers the height it really got. A display
       * smaller than the request (a macOS runner's work area is about 677 high) keeps the window inside it, so a caller
       * asserts what needs the full height only when the window got it.
       */
      const resize = async (width: number, height: number): Promise<{ width: number; height: number }> => {
        const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
        const asked = { width: Math.min(width, area.width), height: Math.min(height, area.height) };
        await app.evaluate(({ BrowserWindow }, size) => {
          const w = BrowserWindow.getAllWindows()[0]!;
          w.setContentSize(size.width, size.height);
        }, asked);
        // The window manager may trim a pixel or two off a request as wide as the display (Linux CI gave 1919 for 1920), so
        // the size is asked for and then read back, not assumed.
        await expect.poll(() => win.evaluate(() => window.innerWidth)).toBeGreaterThanOrEqual(asked.width - 2);
        await expect.poll(() => win.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(asked.width);
        return win.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
      };
      /** Whether the window got the height asked for, within the pixel or two a window manager trims. */
      const gotHeight = (size: { height: number }, wanted: number): boolean => {
        if (size.height >= wanted - 2) return true;
        test.info().annotations.push({ type: 'small-display', description: `the window got ${size.height} of ${wanted} high: the checks that need the full height were not made` });
        return false;
      };
      /**
       * What the stylesheet promises at THIS window size, read from the layout rather than assumed from the size asked for: a
       * display narrower than the request (a macOS runner's is 1024 wide) caps the window, and with it the modal and the columns.
       * The modal is `min(1180px, 96vw)`; the list is a multi-column box of at most three columns, each at least `column-width`
       * wide, so it holds `floor((width + gap) / (column-width + gap))` of them, clamped to one to three — the browser's own rule.
       */
      const promised = (): Promise<{ modal: number; columns: number; innerWidth: number }> =>
        win.evaluate(() => {
          const list = document.querySelector<HTMLElement>('.external-programs__groups')!;
          const css = getComputedStyle(list);
          const inner = list.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
          const gap = parseFloat(css.columnGap);
          const fit = Math.floor((inner + gap) / (parseFloat(css.columnWidth) + gap));
          return {
            modal: Math.min(1180, window.innerWidth * 0.96),
            columns: Math.max(1, Math.min(Number(css.columnCount), fit)),
            innerWidth: window.innerWidth,
          };
        });
      const measure = (): Promise<{ modal: number; columns: number; scrolls: boolean; scrollHeight: number; clientHeight: number; groups: number }> =>
        win.evaluate(() => {
          const dialog = document.querySelector<HTMLElement>('.external-programs__dialog')!.closest<HTMLElement>('.throng-modal__body')!.querySelector<HTMLElement>('.external-programs__dialog')!;
          const body = dialog.closest<HTMLElement>('.throng-modal__body')!;
          const modal = dialog.closest<HTMLElement>('.throng-modal')!;
          const groups = [...dialog.querySelectorAll<HTMLElement>('.external-programs__group')];
          const xs = new Set(groups.map((g) => Math.round(g.getBoundingClientRect().left)));
          return {
            modal: modal.getBoundingClientRect().width,
            columns: xs.size,
            groups: groups.length,
            scrolls: body.scrollHeight > body.clientHeight + 1 || dialog.scrollHeight > dialog.clientHeight + 1,
            scrollHeight: body.scrollHeight,
            clientHeight: body.clientHeight,
          };
        });

      /** Where each column starts, and how far below the list's top its first group sits (column flow, not rows). */
      const flow = (): Promise<{ columns: number; firstTops: number[]; maxGap: number }> =>
        win.evaluate(() => {
          const list = document.querySelector<HTMLElement>('.external-programs__groups')!;
          const top = list.getBoundingClientRect().top;
          const byX = new Map<number, number>();
          const columns = new Map<number, DOMRect[]>();
          for (const g of list.querySelectorAll<HTMLElement>('.external-programs__group')) {
            const r = g.getBoundingClientRect();
            const x = Math.round(r.left);
            byX.set(x, Math.min(byX.get(x) ?? Infinity, r.top - top));
            columns.set(x, [...(columns.get(x) ?? []), r]);
          }
          // The widest vertical gap between neighbours in one column: column flow leaves only the gutter, rows leave a hole under a short group.
          let maxGap = 0;
          for (const rects of columns.values()) {
            rects.sort((a, b) => a.top - b.top);
            for (let i = 1; i < rects.length; i++) maxGap = Math.max(maxGap, rects[i]!.top - rects[i - 1]!.bottom);
          }
          return { columns: byX.size, firstTops: [...byX.values()].map((v) => Math.round(v)), maxGap: Math.round(maxGap) };
        });
      /**
       * Entry-level column flow (FR-014n, T332): which columns the ENTRIES use, whether any entry straddles two columns, and how
       * far each group's header sits above its first entry. A group may continue into the next column; an entry may not split.
       */
      const entries = (): Promise<{ columns: number; straddles: number; maxHeaderGap: number; scrolls: boolean; columnTops: number[] }> =>
        win.evaluate(() => {
          const list = document.querySelector<HTMLElement>('.external-programs__dialog')!;
          const boxes = [...list.querySelectorAll<HTMLElement>('.external-programs__entry')].map((e) => e.getBoundingClientRect());
          const xs = [...new Set(boxes.map((b) => Math.round(b.left)))].sort((a, b) => a - b);
          let straddles = 0;
          for (const b of boxes) {
            const next = xs.find((x) => x > Math.round(b.left));
            if (next !== undefined && b.right > next + 1) straddles++;
          }
          let maxHeaderGap = 0;
          for (const g of list.querySelectorAll<HTMLElement>('.external-programs__group')) {
            const head = g.querySelector<HTMLElement>('.external-programs__group-heading')!.getBoundingClientRect();
            const first = g.querySelector<HTMLElement>('.external-programs__entry')!.getBoundingClientRect();
            // A header with its first entry in ANOTHER column is the defect; measure the vertical distance only when they share one.
            maxHeaderGap = Math.max(maxHeaderGap, Math.abs(Math.round(first.left) - Math.round(head.left)) > 8 ? 9999 : first.top - head.bottom);
          }
          const listTop = list.getBoundingClientRect().top;
          const columnTops = xs.map((x) => Math.round(Math.min(...boxes.filter((b) => Math.round(b.left) === x).map((b) => b.top)) - listTop));
          return { columns: xs.length, columnTops, straddles, maxHeaderGap: Math.round(maxHeaderGap), scrolls: list.scrollHeight > list.clientHeight + 1 };
        });
      /** The Confirm button against the window and the modal: pinned at the bottom right wherever the list is scrolled. */
      const pinned = (): Promise<{ inWindow: boolean; nearBottomRight: boolean; rect: string }> =>
        win.evaluate(() => {
          const b = document.querySelector<HTMLElement>('[data-testid="external-programs-confirm"]')!.getBoundingClientRect();
          const m = document.querySelector<HTMLElement>('[data-testid="external-programs-dialog"]')!.getBoundingClientRect();
          return {
            inWindow: b.top >= 0 && b.left >= 0 && b.bottom <= window.innerHeight && b.right <= window.innerWidth,
            nearBottomRight: m.right - b.right <= 40 && m.bottom - b.bottom <= 40,
            rect: [b.left, b.top, b.right, b.bottom].map(Math.round).join(','),
          };
        });

      await win.getByTestId('external-programs-dialog').waitFor({ state: 'visible' });
      const full = gotHeight(await resize(1920, 1080), 1080);
      const wide = await measure();
      const wideRoom = await promised();
      console.log('programs dialog at 1920x1080', JSON.stringify(wide), 'promised', JSON.stringify(wideRoom));
      // The full 1180 on a display that has it (Linux and Windows CI); 96% of a narrower window, which is all a macOS runner gives.
      expect(wide.modal, `the modal fills the width it is given (${wideRoom.innerWidth} wide)`).toBeGreaterThanOrEqual(wideRoom.modal - 2);
      if (wideRoom.innerWidth >= 1229) expect(wide.modal, 'the modal reaches its full width').toBeGreaterThanOrEqual(1178);
      else test.info().annotations.push({ type: 'small-display', description: `the window got ${wideRoom.innerWidth} wide: the modal's full 1180 was not checked` });
      // Up to three columns, balanced by the browser: how many are USED depends on the group heights, never fewer than two
      // for a catalogue of this size at a width with room for two.
      expect(wideRoom.columns, 'room for at least two columns at the widest window this display allows').toBeGreaterThanOrEqual(2);
      expect(wide.columns, 'groups flow into columns').toBeGreaterThanOrEqual(2);
      expect(wide.columns).toBeLessThanOrEqual(wideRoom.columns);
      if (full) expect(wide.scrolls, `the content does not scroll when it fits (${wide.scrollHeight} > ${wide.clientHeight})`).toBe(false);
      // Column flow: the first group of every column starts at the top of the list, with no gap under a short group.
      const wideFlow = await flow();
      console.log('column flow at 1920x1080', JSON.stringify(wideFlow));
      expect(wideFlow.columns).toBe(wide.columns);
      // A group may continue into the next column, so it is the first ENTRY of each column that starts at the top.
      expect(wideFlow.maxGap, 'no gap under a short group: the columns fill top to bottom').toBeLessThanOrEqual(24);

      // Every column fills before the list scrolls (T332): all three are used by entries, none is split, headers stay with entries.
      const wideEntries = await entries();
      console.log('entries at 1920x1080', JSON.stringify(wideEntries));
      expect(wideEntries.columns, `entries fill every column the width holds (${wideRoom.columns})`).toBe(wideRoom.columns);
      expect(wideEntries.straddles, 'no entry straddles two columns').toBe(0);
      for (const top of wideEntries.columnTops) expect(top, 'every column starts at the top of the list').toBeLessThan(40);
      expect(wideEntries.maxHeaderGap, 'each group header sits with its first entry').toBeLessThanOrEqual(16);
      if (full && wideRoom.columns === 3) expect(wideEntries.scrolls, 'no scroll at 1080 when three columns hold the content').toBe(false);
      await resize(1920, 720);
      const mid = await entries();
      const midRoom = await promised();
      console.log('entries at 1920x720', JSON.stringify(mid), 'promised', JSON.stringify(midRoom));
      expect(mid.columns, 'every column the width holds is used, even when the list scrolls').toBe(midRoom.columns);
      expect(mid.straddles).toBe(0);
      expect(mid.maxHeaderGap).toBeLessThanOrEqual(16);

      // Each group is its own card, in a colour of the theme that no other group has and that is not an entry state colour (T333).
      const cards = await win.evaluate(() => {
        const state = ['success', 'warning', 'danger'].map((n) => {
          const probe = document.createElement('i');
          probe.style.color = `var(--throng-colour-${n})`;
          document.body.appendChild(probe);
          const c = getComputedStyle(probe).color;
          probe.remove();
          return c;
        });
        const groups = [...document.querySelectorAll<HTMLElement>('.external-programs__group')].map((g) => {
          const c = getComputedStyle(g);
          return { background: c.backgroundColor, rule: c.borderLeftColor };
        });
        return { state, groups };
      });
      console.log('group cards', JSON.stringify(cards));
      expect(new Set(cards.groups.map((g) => g.rule)).size, 'every group card has its own colour rule').toBe(cards.groups.length);
      expect(new Set(cards.groups.map((g) => g.background)).size, 'and its own tint').toBe(cards.groups.length);
      for (const g of cards.groups) expect(cards.state, 'never an entry state colour').not.toContain(g.rule);

      // A window shorter than the content: only the list scrolls, and the buttons stay at the bottom right.
      await resize(1280, 420);
      const list = win.locator('.external-programs__dialog');
      // The list is the ONLY thing that scrolls: the dialog's own body (header, intro, buttons) never does.
      const scrollers = (): Promise<{ list: number; body: number; listScrolls: boolean; bodyScrolls: boolean }> =>
        win.evaluate(() => {
          const l = document.querySelector<HTMLElement>('.external-programs__dialog')!;
          const b = l.closest<HTMLElement>('.throng-modal__body')!;
          return { list: l.scrollTop, body: b.scrollTop, listScrolls: l.scrollHeight > l.clientHeight + 1, bodyScrolls: b.scrollHeight > b.clientHeight + 1 };
        });
      const shortWindow = await scrollers();
      expect(shortWindow.listScrolls, 'the list scrolls at 1280x420').toBe(true);
      expect(shortWindow.bodyScrolls, 'the dialog around the list does not').toBe(false);
      expect(await win.getByTestId('external-programs-intro').isVisible()).toBe(true);
      const settled = await pinned();
      console.log('confirm at 1280x420, list at top', JSON.stringify(settled));
      expect(settled.inWindow && settled.nearBottomRight, 'Confirm is at the bottom right, list at the top').toBe(true);
      await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      expect((await scrollers()).list, 'the list really scrolled').toBeGreaterThan(0);
      const atBottom = await pinned();
      console.log('confirm at 1280x420, list at bottom', JSON.stringify(atBottom));
      expect(atBottom.inWindow && atBottom.nearBottomRight, 'Confirm is at the bottom right, list at the bottom').toBe(true);
      expect(atBottom.rect, 'the button did not move with the scroll').toBe(settled.rect);
      await list.evaluate((el) => { el.scrollTop = 0; });
      expect((await pinned()).rect).toBe(settled.rect);

      // Resized while open: the columns re-flow without reopening.
      await resize(1920, 1080);
      expect((await flow()).columns).toBe(wide.columns);
      await resize(640, 1080);
      const reflowed = await flow();
      console.log('column flow at 640x1080', JSON.stringify(reflowed));
      expect(reflowed.columns, 'one column once the window is narrow, re-flowed live without reopening').toBe(1);

      await resize(900, 1080);
      const narrow = await measure();
      console.log('programs dialog at 900x1080', JSON.stringify(narrow));
      expect(narrow.columns, 'the groups never use more columns in a narrower window').toBeLessThanOrEqual(wide.columns);
    },
    { seedExternalPrograms: false },
  );
});
