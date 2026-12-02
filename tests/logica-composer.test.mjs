import assert from 'node:assert/strict'
import test from 'node:test'
import { handleComposerKeydown } from '../docs/.vitepress/theme/logica/composer.js'

function dispatch(overrides = {}) {
  const actions = []
  const event = { key: 'Enter', isComposing: false, keyCode: 13,
    shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
    preventDefault: () => actions.push('prevent'), ...overrides }
  handleComposerKeydown(event, () => actions.push('send'))
  return actions
}

test('plain Enter prevents a newline and submits exactly once', () => {
  assert.deepEqual(dispatch(), ['prevent', 'send'])
})

test('IME confirmation does not prevent default or submit, including legacy keyCode 229', () => {
  assert.deepEqual(dispatch({ isComposing: true }), [])
  assert.deepEqual(dispatch({ keyCode: 229 }), [])
  assert.deepEqual(dispatch({ key: 'Process', keyCode: 229 }), [])
  // The next ordinary Enter after composition ends can submit normally.
  assert.deepEqual(dispatch(), ['prevent', 'send'])
})

test('Shift+Enter remains a newline and modifier keys or other keys are untouched', () => {
  for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
    assert.deepEqual(dispatch({ [modifier]: true }), [])
  }
  assert.deepEqual(dispatch({ key: 'a', keyCode: 65 }), [])
})
