// Toggles the #loading overlay (defined in index.html) that covers the brief
// black flash during scene transitions (menu → game, level restart, → menu).
const el = () => document.getElementById('loading')

export function showLoading() { el()?.classList.add('on') }
export function hideLoading() { el()?.classList.remove('on') }
