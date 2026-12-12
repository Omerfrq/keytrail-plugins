// Helpers for a listing shot: place the floating card, the step marks and the pointer from where things really are,
// never from hard-coded numbers, so a font or a row height can't move them off what they point at.
//
//   const cell = box('.picked')
//   anchor('.card', cell, { dx: 40, dy: 10 })          // the card under what was clicked
//   pointer(cell.left + 120, cell.top + cell.height / 2 - 4)
//   step(1, cell.left - 12, cell.top - 14)             // top-left corner of what was clicked
//   step(2, box('.card').right - 14, box('.card').top - 12)
window.box = (sel) => (typeof sel === 'string' ? document.querySelector(sel) : sel).getBoundingClientRect()
window.anchor = (sel, r, { dx = 0, dy = 10, above = false } = {}) => {
  const el = document.querySelector(sel)
  el.style.left = r.left + dx + 'px'
  el.style.top = (above ? r.top - el.offsetHeight - dy : r.bottom + dy) + 'px'
  return el.getBoundingClientRect()
}
window.pointer = (x, y) => {
  const ns = 'http://www.w3.org/2000/svg'
  const s = document.createElementNS(ns, 'svg')
  s.setAttribute('class', 'pointer')
  s.setAttribute('viewBox', '0 0 22 26')
  s.innerHTML = '<path d="M3 2 L3 21 L8 16 L11.5 24 L14.5 22.5 L11 15 L18 15 Z" fill="#18181b" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>'
  Object.assign(s.style, { left: x + 'px', top: y + 'px' })
  document.body.append(s)
}
window.step = (n, x, y) => {
  const s = document.createElement('span')
  s.className = 'step'
  s.textContent = String(n)
  Object.assign(s.style, { left: x + 'px', top: y + 'px' })
  document.body.append(s)
}
// A tick for done steps (never a text glyph).
window.TICK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2f7d74" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
