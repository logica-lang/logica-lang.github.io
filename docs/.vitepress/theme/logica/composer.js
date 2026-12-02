/** Submit on ordinary Enter; leave composition and modified keys to the browser. */
export function handleComposerKeydown(event, submit) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
  event.preventDefault()
  submit()
}
