// Runs before the page paints. A saved Day/Night choice wins; otherwise follow the system, so a dark desktop gets the dark page.
try {
    const saved = localStorage.getItem('soul.theme');
    document.documentElement.dataset.theme = saved === 'night' || saved === 'day' ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
} catch { /* private window: leave the default */ }
