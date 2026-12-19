import { getTheme, initThemeToggle, onThemeChange, setTheme } from 'aiur-style'
import { displayDirectory, displayTheme, initializeHome } from './home/home.js'

function initializeTheme() {
  const toggle = document.querySelector<HTMLButtonElement>('#themeToggle')!
  setTheme(getTheme())
  initThemeToggle(toggle)
  onThemeChange(displayTheme)
  displayTheme(getTheme())
}

function directoryUnavailable() {
  const status = document.getElementById('directoryStatus')!
  status.textContent = 'The component directory is unavailable. Reload to try again or open Docs for the current quick start.'
  status.hidden = false
  const hidden = '#map,#directoryBody,#openSearch,#lifecycle,a[href="#lifecycle"],#spectrum,.abstraction,#discover .prompt,a[href="#spectrum"],#watch'
  document.querySelectorAll<HTMLElement>(hidden).forEach(element => { element.hidden = true })
  document.documentElement.classList.add('ready')
}

async function loadDirectory() {
  const response = await fetch('/directory.json')
  if (!response.ok) throw new Error('Directory unavailable')
  const data = await response.json()
  if (!data.preview || !Array.isArray(data.components) || !data.components.length) {
    throw new Error('Expected a V1 proposal')
  }
  return data
}

initializeTheme()
initializeHome()
void loadDirectory().then(displayDirectory, directoryUnavailable)
