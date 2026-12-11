// Read by Leaflet as it loads: place layers with plain 2D positions, not 3D transforms. Without a graphics card (VMs,
// remote desktops) Chromium didn't repaint 3D-transformed map layers until something moved, so the map looked empty.
window.L_DISABLE_3D = true
