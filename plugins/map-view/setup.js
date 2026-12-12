// Map view keeps Leaflet's 3D positioning on: without it Leaflet allows only whole zoom levels, so a table spread over
// the world fits either too small or cut off. (Map, the value view, turns it off; the blank maps that led to that were
// Playwright showing stale frames of a <webview>, not Chromium failing to paint without a graphics card.)
window.L_DISABLE_3D = false
