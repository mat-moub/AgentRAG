// The copy buttons of the public pages (Views/Shared/_CopyCode.cshtml): the clipboard API first; where the browser
// refuses it, the older copy of the selected code. The button then shows a tick, and the status says what happened.
document.addEventListener('click', async event => {
  const button = event.target instanceof Element ? event.target.closest('[data-copy]') : null
  if (!button) return
  const block = button.closest('.copy-code')
  const status = block.querySelector('.copy-status')
  let copied = false
  try {
    await navigator.clipboard.writeText(button.dataset.copy)
    copied = true
  } catch {
    const range = document.createRange()
    range.selectNodeContents(block.querySelector('code'))
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    copied = document.execCommand('copy')
    if (copied) selection.removeAllRanges()
  }
  block.classList.toggle('copied', copied)
  block.classList.toggle('copy-failed', !copied)
  button.setAttribute('aria-label', copied ? button.dataset.copied : button.title)
  status.textContent = copied ? button.dataset.copied : button.dataset.failed
  clearTimeout(Number(block.dataset.timer))
  if (copied) block.dataset.timer = String(setTimeout(() => {
    block.classList.remove('copied')
    button.setAttribute('aria-label', button.title)
    status.textContent = ''
  }, 2000))
})
