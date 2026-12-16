/* global document, window, HTMLDialogElement, IntersectionObserver, Node */
// throng-ide.com behaviour. The page works without it: every system's install steps show, and the video links to YouTube.
(function () {
  document.documentElement.classList.add('js');

  // GitHub Pages never sees request headers, so the visitor's system is read in the browser (064, 2026-11-17).
  function detectOs() {
    var platform = ((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '').toLowerCase();
    var ua = navigator.userAgent.toLowerCase();
    if (/android|iphone|ipad|ipod/.test(ua)) return null;
    if (platform.indexOf('win') === 0 || /windows/.test(ua)) return 'windows';
    if (platform.indexOf('mac') === 0 || /mac os x/.test(ua)) return 'macos';
    if (/linux|x11|cros/.test(platform + ' ' + ua)) return 'linux';
    return null;
  }

  var names = { windows: 'Windows', linux: 'Linux', macos: 'macOS' };

  document.querySelectorAll('[data-install]').forEach(function (root) {
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    function select(tab, focus, animate) {
      tabs.forEach(function (t) {
        var on = t === tab;
        var panel = document.getElementById(t.getAttribute('aria-controls'));
        var changed = on && panel.hidden;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        panel.hidden = !on;
        if (changed && animate) {
          panel.classList.remove('entering');
          void panel.offsetWidth; // restart the animation on a quick second switch
          panel.classList.add('entering');
        }
      });
      if (focus) tab.focus();
    }
    root.addEventListener('animationend', function (e) { e.target.classList.remove('entering'); });
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(t, false, true); });
      t.addEventListener('keydown', function (e) {
        var next = null;
        if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
        if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
        if (e.key === 'Home') next = tabs[0];
        if (e.key === 'End') next = tabs[tabs.length - 1];
        if (next) { e.preventDefault(); select(next, true, true); }
      });
    });
    var os = detectOs();
    var match = os && tabs.filter(function (t) { return t.dataset.os === os; })[0];
    select(match || tabs[0], false);
    var note = root.querySelector('[data-os-note]');
    if (note) note.textContent = match ? 'Showing ' + names[os] + ', the system this browser is running on.' : 'Choose your system.';
  });

  if (navigator.clipboard) {
    document.querySelectorAll('pre[data-copy]').forEach(function (pre) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'copy';
      button.textContent = 'Copy';
      button.addEventListener('click', function () {
        navigator.clipboard.writeText(pre.querySelector('code').textContent).then(function () {
          button.textContent = 'Copied';
          setTimeout(function () { button.textContent = 'Copy'; }, 1600);
        });
      });
      pre.classList.add('has-copy');
      pre.appendChild(button);
    });
  }

  // Past the first screen, the header gains its rule and the back-to-top button appears.
  var header = document.querySelector('header.top');
  var toTop = document.querySelector('.to-top');
  function onScroll() {
    var y = window.scrollY;
    if (header) header.classList.toggle('scrolled', y > 8);
    if (toTop) toTop.classList.toggle('shown', y > window.innerHeight * 0.6);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Screenshots load lazily (the browser's loading="lazy" fetches them a little ahead of the scroll) and
  // fade in as each scrolls into view, once it has loaded.
  var shots = document.querySelectorAll('.shot img');
  function reveal(img) {
    function shown() { img.classList.add('loaded'); }
    if (img.complete) shown();
    else { img.addEventListener('load', shown); img.addEventListener('error', shown); }
  }
  if ('IntersectionObserver' in window) {
    var watcher = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        watcher.unobserve(entry.target);
        reveal(entry.target);
      });
    }, { threshold: 0.15 });
    shots.forEach(function (img) { watcher.observe(img); });
  } else {
    shots.forEach(reveal);
  }

  // 080 FR-053 — the guide's navigation scrolls on its own (FR-039), so on a page low in its list the open page's
  // entry would sit out of sight. Scroll the navigation itself (never scrollIntoView, which would also move the page
  // off the section a link asked for) so the entry is in view, near the middle.
  var guideNav = document.querySelector('.guide-nav');
  var here = guideNav && guideNav.querySelector('a[aria-current="page"]');
  if (here && guideNav.scrollHeight > guideNav.clientHeight) {
    var navBox = guideNav.getBoundingClientRect();
    var hereBox = here.getBoundingClientRect();
    if (hereBox.top < navBox.top || hereBox.bottom > navBox.bottom) {
      guideNav.scrollTop += hereBox.top - navBox.top - (guideNav.clientHeight - hereBox.height) / 2;
    }
  }

  // 080 FR-051 — in throng's Help window (the guide shipped with the app) the mouse's back and forward buttons step
  // the guide's history, as they do in a browser. A browser already does this, so the website is left alone.
  if (window.location.protocol === 'throng-help:') {
    window.addEventListener('mouseup', function (e) {
      if (e.button === 3) { e.preventDefault(); window.history.back(); }
      else if (e.button === 4) { e.preventDefault(); window.history.forward(); }
    });

    // 080 FR-062 — the Help window has no status line, so a hovered link shows its address in one popover at the
    // bottom left, with whether it stays in the guide. A browser draws its own, so the website is left alone.
    var linkStatus = document.createElement('div');
    linkStatus.className = 'link-status';
    linkStatus.setAttribute('aria-hidden', 'true');
    var linkKind = document.createElement('span');
    linkKind.className = 'link-status__kind';
    var linkAddress = document.createElement('span');
    linkAddress.className = 'link-status__address';
    linkStatus.appendChild(linkKind);
    linkStatus.appendChild(linkAddress);
    document.body.appendChild(linkStatus);
    var linkOf = function (target) { return target && target.closest ? target.closest('a[href]') : null; };
    // The Help window keeps only guide and sitemap pages (FR-050); a shipped link to any other page (the header's
    // Home, Features, Install) opens the website in the browser, so it is external and shows the website's address.
    var canonical = document.querySelector('link[rel="canonical"]');
    var website = canonical ? new URL(canonical.href).origin : '';
    var staysInGuide = function (link) {
      return link.protocol === window.location.protocol && link.host === window.location.host &&
        /^\/(guide|sitemap)\//.test(link.pathname);
    };
    document.addEventListener('pointerover', function (e) {
      var link = linkOf(e.target);
      if (!link) return;
      var inGuide = staysInGuide(link);
      linkKind.textContent = inGuide ? 'In the guide' : 'External';
      linkStatus.classList.toggle('link-status--external', !inGuide);
      linkAddress.textContent = inGuide
        ? link.pathname + link.hash
        : link.protocol === window.location.protocol ? website + link.pathname + link.search + link.hash : link.href;
      linkStatus.classList.add('shown');
    });
    document.addEventListener('pointerout', function (e) {
      var link = linkOf(e.target);
      if (link && !link.contains(e.relatedTarget)) linkStatus.classList.remove('shown');
    });

    // The Help window is two documents, its toolbar and this page. Tab past this page's last stop goes to the toolbar's
    // first, Shift+Tab before its first to the toolbar's last, and an Esc nothing here used closes the window. This page
    // has no bridge to throng, so it says so on its console, which throng reads from this scheme's pages alone.
    // The stops are the ones the browser's own Tab visits: a section's summary is one, the links of a closed section are
    // not, and neither is a control hidden with visibility (the search box's clear control while the box is empty).
    var STOPS = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), ' +
      'textarea:not([disabled]), details > summary:first-of-type, [tabindex]:not([tabindex="-1"])';
    var isSummary = function (el) { return el.matches('details > summary:first-of-type'); };
    var inClosedSection = function (el) {
      var section = el.closest('details:not([open])');
      return section !== null && !(isSummary(el) && el.parentElement === section);
    };
    var shown = function (el) {
      if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
      return el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden';
    };
    var stops = function () {
      return Array.prototype.filter.call(document.querySelectorAll(STOPS), function (el) {
        // A summary is a stop unless its tabindex says otherwise (a document without layout reports it as -1).
        var tabbable = isSummary(el) && !el.hasAttribute('tabindex') ? true : el.tabIndex >= 0;
        return tabbable && shown(el) && !inClosedSection(el) && !el.closest('[inert], dialog:not([open])');
      });
    };
    // Where the browser's Tab starts from while no stop has focus: the last place clicked in the page. Tab and Shift+Tab
    // from there move to the next or previous stop after it, so the page's edge is judged from the same place.
    var startPoint = null;
    document.addEventListener('pointerdown', function (e) { startPoint = e.target; }, true);
    document.addEventListener('focusin', function () { startPoint = null; });
    var tell = function (what) { console.info('throng-help:key:' + what); };
    // The header and the page list are sticky, and the page keeps a scroll padding under the header, so focusing a
    // stop in either scrolled the text up by that padding. Focus there moves without scrolling the page; the page
    // list scrolls itself, only as far as the entry needs.
    var sticky = function (el) { return el.closest('header.top, .guide-nav') !== null; };
    var focusStop = function (el) {
      if (!sticky(el)) { el.focus(); return; }
      el.focus({ preventScroll: true });
      // The page list and the search results scroll themselves, only as far as the stop needs.
      var list = el.closest('.guide-nav, .pagefind-ui__drawer');
      if (!list) return;
      var box = list.getBoundingClientRect();
      var at = el.getBoundingClientRect();
      if (at.top < box.top) list.scrollTop -= box.top - at.top;
      else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
    };
    window.__throngFocusEdge = function (edge) {
      var all = stops();
      var el = edge === 'last' ? all[all.length - 1] : all[0];
      if (el) focusStop(el);
    };
    // Whether Tab (or Shift+Tab, `back`) from `from` leaves the page: no stop lies after it (or before it).
    var atEdge = function (all, from, back) {
      var at = all.indexOf(from);
      if (at >= 0) return back ? at === 0 : at === all.length - 1;
      if (!from || from === document.body || from === document.documentElement) return back || all.length === 0;
      return !all.some(function (el) {
        var position = from.compareDocumentPosition(el);
        if (position & Node.DOCUMENT_POSITION_CONTAINED_BY) return !back;
        return back ? position & Node.DOCUMENT_POSITION_PRECEDING : position & Node.DOCUMENT_POSITION_FOLLOWING;
      });
    };
    document.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || document.querySelector('dialog[open]')) return;
      if (e.key === 'Tab') {
        var active = document.activeElement;
        var from = (!active || active === document.body) && startPoint && startPoint.isConnected ? startPoint : active;
        var all = stops();
        if (!atEdge(all, from, e.shiftKey)) {
          var at = all.indexOf(from);
          var to = at >= 0 ? all[at + (e.shiftKey ? -1 : 1)] : null;
          if (to && sticky(to)) {
            e.preventDefault();
            focusStop(to);
          }
          return;
        }
        e.preventDefault();
        tell(e.shiftKey ? 'toolbar-last' : 'toolbar-first');
      } else if (e.key === 'Escape' && !e.shiftKey) {
        // A search box holding text keeps Esc for clearing it.
        var t = e.target;
        if (t && t.matches && t.matches('input, textarea') && t.value) return;
        tell('close');
      }
    });

    // The site's nav is one Tab stop, as a row of buttons is in throng: Left and Right move along its links and wrap
    // at the ends, Home and End go to the first and last, and the link last moved to is the stop next time.
    var siteNav = document.querySelector('header.top nav[aria-label="Site"]');
    var navLinks = siteNav ? Array.prototype.slice.call(siteNav.querySelectorAll('a[href]')) : [];
    var makeStop = function (link) {
      navLinks.forEach(function (l) { l.tabIndex = l === link ? 0 : -1; });
    };
    if (navLinks.length > 1) {
      makeStop(navLinks[0]);
      siteNav.addEventListener('focusin', function (e) { if (navLinks.indexOf(e.target) >= 0) makeStop(e.target); });
      siteNav.addEventListener('keydown', function (e) {
        if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        var at = navLinks.indexOf(e.target);
        if (at < 0) return;
        var n = navLinks.length;
        var next = e.key === 'ArrowRight' ? navLinks[(at + 1) % n]
          : e.key === 'ArrowLeft' ? navLinks[(at - 1 + n) % n]
          : e.key === 'Home' ? navLinks[0]
          : e.key === 'End' ? navLinks[n - 1]
          : null;
        if (!next) return;
        e.preventDefault();
        makeStop(next);
        focusStop(next);
      });
    }

    // The guide's page list is one Tab stop too, as a list is in throng: Up and Down move along the entries shown (a
    // section's summary, and its pages while it is open), stopping at the ends, Home and End go to the first and last,
    // and Right opens a section and Left closes it. Tab and Shift+Tab move on from whichever entry holds the stop, which
    // is the open page's entry until another is moved to.
    var guideEntries = guideNav ? Array.prototype.slice.call(guideNav.querySelectorAll('a[href], details > summary')) : [];
    var listed = function () {
      return guideEntries.filter(function (el) { return !inClosedSection(el); });
    };
    var makeEntryStop = function (entry) {
      guideEntries.forEach(function (el) { el.tabIndex = el === entry ? 0 : -1; });
    };
    var LIST_FOCUS = 'throng-help:list-focus';
    if (guideEntries.length > 1) {
      makeEntryStop(here && !inClosedSection(here) ? here : listed()[0]);
      // The window's name outlives the page it is set on, on any scheme; storage is not given to every one.
      var refocus = window.name === LIST_FOCUS;
      if (refocus) window.name = '';
      if (refocus && here && !inClosedSection(here)) focusStop(here);
      guideNav.addEventListener('focusin', function (e) {
        if (guideEntries.indexOf(e.target) >= 0) makeEntryStop(e.target);
      });
      // A section closed over the entry holding the stop hands the stop to its summary, or the list has none.
      guideNav.addEventListener('toggle', function (e) {
        var section = e.target;
        var stop = guideEntries.filter(function (el) { return el.tabIndex === 0; })[0];
        if (!section.open && stop && stop !== section.querySelector('summary') && section.contains(stop)) {
          makeEntryStop(section.querySelector('summary'));
        }
      }, true);
      guideNav.addEventListener('keydown', function (e) {
        if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        var all = listed();
        var at = all.indexOf(e.target);
        if (at < 0) return;
        // Enter on a page loads that page, which starts with nothing focused: the new page puts the keyboard back on
        // its own entry, as a list in throng keeps focus on the row Enter opened.
        if (e.key === 'Enter' && !isSummary(e.target)) {
          window.name = LIST_FOCUS;
          return;
        }
        var section = isSummary(e.target) ? e.target.parentElement : null;
        if (section && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
          e.preventDefault();
          section.open = e.key === 'ArrowRight';
          return;
        }
        var next = e.key === 'ArrowDown' ? all[Math.min(at + 1, all.length - 1)]
          : e.key === 'ArrowUp' ? all[Math.max(at - 1, 0)]
          : e.key === 'Home' ? all[0]
          : e.key === 'End' ? all[all.length - 1]
          : null;
        if (!next) return;
        e.preventDefault();
        makeEntryStop(next);
        focusStop(next);
      });
    }

    // The Help window has no page to skip past to its text: Tab from the toolbar already lands on the page's first
    // stop, so the website's "Skip to content" link would only be one stop more.
    var skip = document.querySelector('a.skip');
    if (skip) skip.remove();

    // The search, while its results are open, is a surface of its own, as a picker is in throng: Tab and Shift+Tab go
    // round the box, its clear control, the results and Load more, wrapping; Esc closes the results with the box
    // emptied and focused, so a second Esc closes the window; and Load more, pressed from the keyboard, focuses the
    // first result it added so Tab carries on along them.
    var searchBox = document.getElementById('search');
    if (searchBox) {
      var drawerOpen = function () {
        var drawer = searchBox.querySelector('.pagefind-ui__drawer');
        return drawer !== null && !drawer.classList.contains('pagefind-ui__hidden');
      };
      var input = function () { return searchBox.querySelector('.pagefind-ui__search-input'); };
      var results = function () { return searchBox.querySelectorAll('.pagefind-ui__results > .pagefind-ui__result'); };
      var closeSearch = function (e) {
        e.preventDefault();
        var clear = searchBox.querySelector('.pagefind-ui__search-clear');
        var box = input();
        if (clear) clear.click();
        else if (box) { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); }
        if (box) focusStop(box);
      };
      // A click in the results that lands on no control leaves focus on the page itself, outside the search: Esc
      // there still closes the open results, as it does from the keyboard, before the page's Esc closes the window.
      window.addEventListener('keydown', function (e) {
        if (e.defaultPrevented || e.key !== 'Escape' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
        var t = e.target;
        if ((t === document.body || t === document.documentElement || t === document) && drawerOpen()) closeSearch(e);
      }, true);
      searchBox.addEventListener('keydown', function (e) {
        if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
        var typed = input() !== null && input().value !== '';
        if (!drawerOpen() && !(typed && e.key === 'Escape')) return;
        if (e.key === 'Escape' && !e.shiftKey) {
          closeSearch(e);
        } else if (e.key === 'Tab') {
          var ring = stops().filter(function (el) { return searchBox.contains(el); });
          var at = ring.indexOf(document.activeElement);
          if (at < 0 || ring.length === 0) return;
          e.preventDefault();
          focusStop(ring[(at + (e.shiftKey ? ring.length - 1 : 1)) % ring.length]);
        } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.pagefind-ui__button')) {
          // Pagefind draws the results it adds as empty placeholders and fills each in as its data arrives, the last
          // first, so the first new link to appear belongs to the last result. Count results, not links (a result
          // holds a link per heading too), and wait for the first added result's own link.
          var before = results().length;
          var watch = new window.MutationObserver(function () {
            var first = results()[before];
            var link = first && first.querySelector('.pagefind-ui__result-link');
            if (!link) return;
            watch.disconnect();
            focusStop(link);
          });
          watch.observe(searchBox, { childList: true, subtree: true });
          setTimeout(function () { watch.disconnect(); }, 5000);
        }
      });
    }
  }

  // A screenshot opens full size in a modal; without script its link opens the image itself.
  var zooms = document.querySelectorAll('a.zoom');
  if (zooms.length && typeof HTMLDialogElement === 'function') {
    var dialog = document.createElement('dialog');
    dialog.className = 'lightbox';
    dialog.setAttribute('aria-label', 'Enlarged screenshot');
    dialog.innerHTML = '<button type="button" class="lightbox__close" aria-label="Close">×</button><img alt="">';
    document.body.appendChild(dialog);
    var big = dialog.querySelector('img');
    // It animates shut unless the visitor asks for reduced motion; the class holds it open for the 150ms that takes.
    var still = window.matchMedia('(prefers-reduced-motion: reduce)');
    function shut() {
      if (!dialog.open || dialog.classList.contains('closing')) return;
      if (still.matches) { dialog.close(); return; }
      dialog.classList.add('closing');
      setTimeout(function () { dialog.classList.remove('closing'); dialog.close(); }, 150);
    }
    dialog.querySelector('.lightbox__close').addEventListener('click', shut);
    // Esc, the × or a click on the backdrop closes it; a click on the image does not.
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); shut(); });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) shut(); });
    // The × appears while the mouse moves over the image (not the backdrop, which is the dialog
    // element itself as an event target), and fades half a second after it stops or leaves.
    var idle = null;
    function settle() {
      clearTimeout(idle);
      idle = setTimeout(function () { dialog.classList.remove('pointer-moving'); }, 500);
    }
    dialog.addEventListener('mousemove', function (e) {
      if (e.target === dialog) return;
      dialog.classList.add('pointer-moving');
      settle();
    });
    big.addEventListener('mouseleave', settle);
    dialog.addEventListener('close', function () { big.removeAttribute('src'); dialog.classList.remove('pointer-moving'); });
    zooms.forEach(function (link) {
      link.addEventListener('click', function (e) {
        e.preventDefault();
        var thumb = link.querySelector('img');
        big.src = link.getAttribute('href');
        big.alt = thumb ? thumb.alt : '';
        dialog.showModal();
      });
    });
  }

  // The player loads only when asked for, from youtube-nocookie.com (064 FR-002).
  document.querySelectorAll('[data-yt]').forEach(function (link) {
    var id = link.dataset.yt;
    if (!id) return;
    link.addEventListener('click', function (e) {
      e.preventDefault();
      var frame = document.createElement('iframe');
      frame.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&rel=0';
      frame.title = link.getAttribute('aria-label') || 'Video';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      link.replaceWith(frame);
    });
  });

  // The guide's search (080 FR-002c): Pagefind's static index, built at deploy time. Absent locally without
  // Pagefind, in which case the field simply is not drawn.
  var search = document.getElementById('search');
  if (search && typeof window.PagefindUI === 'function') {
    new window.PagefindUI({ element: '#search', showSubResults: true, showImages: false, resetStyles: false,
      // FR-035: the clear control is drawn as an icon; its name is still read out. The result count quotes what was
      // typed ("66 results for 'the'"), so a short or common word reads as the search, not as part of the sentence.
      translations: {
        clear_search: 'Clear search',
        zero_results: "No results for '[SEARCH_TERM]'",
        one_result: "[COUNT] result for '[SEARCH_TERM]'",
        many_results: "[COUNT] results for '[SEARCH_TERM]'",
        searching: "Searching for '[SEARCH_TERM]'...",
      } });
    // The results panel hangs from the header's foot (080 FR-029), whose height changes when the header wraps.
    var top = document.querySelector('header.top');
    var measure = function () {
      document.documentElement.style.setProperty('--header-h', top.getBoundingClientRect().height + 'px');
    };
    if (top) {
      measure();
      if (typeof window.ResizeObserver === 'function') new window.ResizeObserver(measure).observe(top);
    }
  }
})();
