;(function () {
  try {
    var theme = localStorage.getItem('sql-visualizer-theme')
    var mode = theme === 'light' ? 'light' : 'dark'
    var root = document.documentElement
    root.dataset.theme = theme || 'dark'
    root.classList.toggle('dark', mode === 'dark')
    root.style.colorScheme = mode
    if (localStorage.getItem('sql-visualizer-reduced-effects') === 'true') {
      root.classList.add('reduce-effects')
    }
  } catch {
  }
})()
