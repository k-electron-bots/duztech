// Test-harness switch: `?norender=1` skips the WebGL draw (scene render + viewmodel) while the whole
// sim / net / HUD loop keeps running. Lets a GPU-less headless browser (software GL, 1 CPU) play the
// deployed build at a usable frame rate for automated playtests. Off by default; players never see it.

/** True when the page URL asks to skip drawing (`?norender=1`, or a bare `?norender`). */
export function renderDisabled(search: string): boolean {
  const v = new URLSearchParams(search).get('norender')
  return v !== null && v !== '0' && v !== 'false'
}
